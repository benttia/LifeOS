//! A disposable, per-vault SQLite cache. Never write user files from this
//! index. Every save re-reads the Markdown and checks all source fingerprints.
use super::*;
use rusqlite::{params, Connection, OpenFlags};
use tempfile::NamedTempFile;

const INDEX: &str = "index.sqlite3";

pub(super) fn load(cache: &Path, revision: &str) -> Result<Vec<Value>> {
    let db = Connection::open_with_flags(cache.join(INDEX), OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(err)?;
    let checksum: String = db
        .query_row(
            "SELECT checksum FROM snapshot WHERE revision=?1",
            [revision],
            |r| r.get(0),
        )
        .map_err(err)?;
    let mut stmt = db
        .prepare("SELECT payload FROM records ORDER BY seq")
        .map_err(err)?;
    let mut result = vec![];
    let mut sha = Sha256::new();
    let mut rows = stmt.query([]).map_err(err)?;
    while let Some(record) = rows.next().map_err(err)? {
        let payload = record.get_ref(0).map_err(err)?.as_str().map_err(err)?;
        sha.update(payload);
        result.push(serde_json::from_str(payload).map_err(err)?);
    }
    if format!("{:x}", sha.finalize()) != checksum {
        return Err("索引校验失败".into());
    }
    Ok(result)
}

// Build only in a private temporary database. Dropping this handle rolls back
// the open transaction and removes the file, including on a Markdown conflict.
pub(super) struct Prepared {
    db: Connection,
    temp: NamedTempFile,
    checksum: String,
}

pub(super) fn prepare(cache: &Path, docs: &markdown::Documents) -> Result<Prepared> {
    let temp = NamedTempFile::new_in(cache).map_err(err)?;
    let db = Connection::open(temp.path()).map_err(err)?;
    // Reserve each source path in the private transaction before inserting
    // dependent rows. Only committed Markdown can supply hashes and timestamps.
    db.execute_batch(
        "BEGIN;
        CREATE TABLE snapshot (revision TEXT PRIMARY KEY, checksum TEXT NOT NULL);
        CREATE TABLE sources (path TEXT PRIMARY KEY, hash TEXT NOT NULL, modified_ns TEXT NOT NULL);
        CREATE TABLE records (
            seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, kind TEXT NOT NULL,
            path TEXT NOT NULL REFERENCES sources(path),
            payload TEXT NOT NULL
        );",
    )
    .map_err(err)?;
    let mut sha = Sha256::new();
    {
        let mut insert = db
            .prepare("INSERT INTO records (id,kind,path,payload) VALUES (?,?,?,?)")
            .map_err(err)?;
        let mut reserve = db
            .prepare("INSERT INTO sources VALUES (?, '', '')")
            .map_err(err)?;
        for (shard, doc) in docs {
            let path = doc.path.to_str().ok_or("文件名不是 UTF-8")?;
            reserve.execute([path]).map_err(err)?;
            for record in doc.rows(shard) {
                let payload = serde_json::to_string(record).map_err(err)?;
                sha.update(&payload);
                insert
                    .execute(params![
                        record["id"].as_str(),
                        record["kind"].as_str(),
                        path,
                        payload
                    ])
                    .map_err(err)?;
            }
        }
    }
    db.execute_batch("CREATE INDEX by_kind ON records(kind);")
        .map_err(err)?;
    Ok(Prepared {
        db,
        temp,
        checksum: format!("{:x}", sha.finalize()),
    })
}

impl Prepared {
    pub(super) fn publish(
        self,
        cache: &Path,
        revision: &str,
        files: &Files,
        docs: &markdown::Documents,
    ) -> Result<()> {
        {
            let mut update = self
                .db
                .prepare("UPDATE sources SET hash=?2, modified_ns=?3 WHERE path=?1")
                .map_err(err)?;
            for doc in docs.values() {
                let src = files.get(&doc.path).ok_or("索引找不到文件")?;
                let path = doc.path.to_str().ok_or("文件名不是 UTF-8")?;
                if update
                    .execute(params![path, src.hash, src.modified.to_string()])
                    .map_err(err)?
                    != 1
                {
                    return Err("索引找不到源文件".into());
                }
            }
        }
        self.db
            .execute(
                "INSERT INTO snapshot VALUES (?,?)",
                params![revision, self.checksum],
            )
            .map_err(err)?;
        self.db.execute_batch("COMMIT").map_err(err)?;
        self.db.close().map_err(|(_, e)| err(e))?;
        self.temp.persist(cache.join(INDEX)).map_err(err)?;
        Ok(())
    }
}
