use super::*;
use chrono::{DateTime, FixedOffset, NaiveDate, NaiveTime, Utc};
use std::collections::{HashMap, HashSet};

pub(super) type Documents = BTreeMap<Shard, Document>;

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Shard {
    Tasks,
    Life,
    Journal(String),
    Spaces,
    Reviews,
    Time(String),
    Transactions(String),
    Links,
    Settings,
}

impl Shard {
    fn fields(&self) -> &'static [(&'static str, &'static str)] {
        match self {
            Self::Life => &[
                ("goals", "goal"),
                ("projects", "project"),
                ("habits", "habit"),
            ],
            Self::Journal(_) => &[("records", "journal")],
            Self::Spaces => &[("records", "space")],
            Self::Reviews => &[("reports", "report"), ("feedback", "feedback")],
            Self::Tasks => &[("records", "task")],
            Self::Time(_) => &[("plans", "plan"), ("sessions", "session")],
            Self::Transactions(_) => &[("records", "transaction")],
            Self::Links => &[("records", "link")],
            Self::Settings => &[("records", "settings")],
        }
    }

    fn new_doc(&self, date: &str) -> Document {
        let (title, schema, path) = match self {
            Self::Life => (
                "目标与习惯",
                "life",
                "20-日志/LifeOS/日常/目标与习惯.md".to_owned(),
            ),
            Self::Journal(day) => (
                "日记",
                "journal",
                format!("20-日志/LifeOS/日记/{}/{}/{day}.md", &day[..4], &day[5..7]),
            ),
            Self::Spaces => (
                "工作区",
                "spaces",
                "20-日志/LifeOS/工作区/工作区.md".to_owned(),
            ),
            Self::Reviews => (
                "复盘与反馈",
                "reviews",
                "20-日志/LifeOS/复盘/复盘与反馈.md".to_owned(),
            ),
            Self::Tasks => (
                "当前任务",
                "tasks",
                "20-日志/LifeOS/任务/当前任务.md".to_owned(),
            ),
            Self::Time(month) => (
                "时间",
                "time",
                format!("20-日志/LifeOS/时间/{}/{month}.md", &month[..4]),
            ),
            Self::Transactions(month) => (
                "账目",
                "transactions",
                format!("20-日志/LifeOS/账目/{}/{month}.md", &month[..4]),
            ),
            Self::Links => (
                "日历关联",
                "calendar-links",
                "20-日志/LifeOS/时间/日历关联.md".to_owned(),
            ),
            Self::Settings => (
                "用户配置",
                "settings",
                "00-系统/LifeOS/配置/用户配置.md".to_owned(),
            ),
        };
        let mut meta = json!({"title": title, "schema": format!("lifeos.{schema}/v1"),
            "created": date, "updated": date, "tags": ["LifeOS",title]});
        if let Self::Time(month) | Self::Transactions(month) = self {
            meta["month"] = json!(month);
            meta["title"] = json!(format!("{month} {title}"));
        }
        if let Self::Journal(day) = self {
            meta["date"] = json!(&day[..10]);
            meta["title"] = json!(format!("{day} 日记"));
        }
        let body = format!("\n# {}\n\n", meta["title"].as_str().unwrap_or(title));
        Document {
            path: path.into(),
            meta,
            body,
        }
    }

    fn from_meta(meta: &Value) -> Result<Option<Self>> {
        let schema = meta["schema"].as_str().unwrap_or_default();
        let month = || -> Result<String> {
            let m = text(meta, "month")?;
            day(&format!("{m}-01"))?;
            Ok(m.to_owned())
        };
        Ok(Some(match schema {
            "lifeos.life/v1" => Self::Life,
            "lifeos.journal/v1" => {
                let d = text(meta, "date")?;
                day(d)?;
                Self::Journal(journal_key(d, &meta["records"][0])?)
            }
            "lifeos.spaces/v1" => Self::Spaces,
            "lifeos.reviews/v1" => Self::Reviews,
            "lifeos.tasks/v1" => Self::Tasks,
            "lifeos.time/v1" => Self::Time(month()?),
            "lifeos.transactions/v1" => Self::Transactions(month()?),
            "lifeos.calendar-links/v1" => Self::Links,
            "lifeos.settings/v1" => Self::Settings,
            _ if [
                "tasks",
                "time",
                "transactions",
                "calendar-links",
                "life",
                "journal",
                "spaces",
                "reviews",
                "settings",
            ]
            .iter()
            .any(|s| schema.starts_with(&format!("lifeos.{s}/"))) =>
            {
                return Err(format!("暂不支持 {schema}，请检查文件版本"))
            }
            _ => return Ok(None),
        }))
    }
}

fn text<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v[key]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("字段 {key} 不能为空"))
}

fn day(date: &str) -> Result<NaiveDate> {
    if date.len() != 10 || !date.is_ascii() {
        return Err("日期格式应为 YYYY-MM-DD".into());
    }
    NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .ok()
        .filter(|d| d.to_string() == date)
        .ok_or_else(|| "日期无效".to_owned())
}

fn timestamp(v: &Value, field: &str) -> Result<DateTime<FixedOffset>> {
    DateTime::parse_from_rfc3339(text(v, field)?)
        .map_err(|_| format!("字段 {field} 需要带时区的时间"))
}

fn zone() -> FixedOffset {
    FixedOffset::east_opt(8 * 3600).unwrap()
}

fn month(v: &Value, field: &str) -> Result<String> {
    let date = timestamp(v, field)?
        .with_timezone(&zone())
        .date_naive()
        .to_string();
    day(&date)?;
    Ok(date[..7].to_owned())
}

// Every path is derived from an exhaustive kind match and a parsed date.
// V1 day files keep their exact path. Standalone notes use a stable,
// filesystem-safe suffix so two entries can share the same civil day.
fn journal_key(date: &str, row: &Value) -> Result<String> {
    if row["note_file"] == true {
        Ok(format!("{date}-{}", hash(text(row, "id")?)))
    } else {
        Ok(date.to_owned())
    }
}
fn locate(v: &Value) -> Result<Shard> {
    let id = text(v, "id")?;
    if id.len() > 2048 || id.chars().any(char::is_control) {
        return Err("记录 ID 无效".into());
    }
    let kind = text(v, "kind")?;
    if !v["deleted_at"].is_null() {
        timestamp(v, "deleted_at")?;
    }
    if matches!(kind, "task" | "plan" | "session") {
        text(v, "title")?;
    }
    match kind {
        "goal" | "project" | "habit" => {
            text(v, "title")?;
            let arrays: &[&str] = match kind {
                "goal" => &["stages", "events"],
                "project" => &["milestones"],
                _ => &["weekdays", "pauses"],
            };
            if arrays.iter().any(|k| !v[*k].is_array())
                || (kind == "habit" && !v["logs"].is_object())
            {
                return Err("日常记录结构不完整".into());
            }
            Ok(Shard::Life)
        }
        "space" => {
            text(v, "title")?;
            if !v["modules"].is_array()
                || !v["enabled"].is_boolean()
                || !(v["entries"].is_null() || v["entries"].is_array())
            {
                return Err("工作区设置不完整".into());
            }
            Ok(Shard::Spaces)
        }
        "journal" | "report" | "feedback" => {
            let d = text(v, "date")?;
            day(d)?;
            if !v["body"].is_string() {
                return Err("缺少正文".into());
            }
            if kind == "journal" {
                if !v["tags"].is_array() {
                    return Err("缺少日记标签".into());
                }
                Ok(Shard::Journal(journal_key(d, v)?))
            } else {
                text(v, "title")?;
                Ok(Shard::Reviews)
            }
        }
        "task" => {
            if !v["planned_date"].is_null() {
                day(text(v, "planned_date")?)?;
            }
            Ok(Shard::Tasks)
        }
        "link" => {
            text(v, "event_id")?;
            Ok(Shard::Links)
        }
        "settings" => {
            for key in [
                "accounts",
                "expenseCategories",
                "incomeCategories",
                "areas",
                "calendarIds",
            ] {
                if !v[key]
                    .as_array()
                    .is_some_and(|items| items.iter().all(Value::is_string))
                {
                    return Err(format!("配置 {key} 应为字符串列表"));
                }
            }
            if !v["calendarAreas"]
                .as_object()
                .is_some_and(|m| m.values().all(Value::is_string))
            {
                return Err("日历领域配置不正确".into());
            }
            let reminder = v["reminder"].as_str().ok_or("缺少提醒配置")?;
            if !reminder.is_empty()
                && (reminder.len() != 5 || NaiveTime::parse_from_str(reminder, "%H:%M").is_err())
            {
                return Err("提醒时间应为 HH:mm".into());
            }
            if !matches!(v["billingEnd"].as_u64(), Some(1..=28))
                || !matches!(v["dueDay"].as_u64(), Some(1..=31))
            {
                return Err("账期结束日应为 1 至 28 日，还款日应为 1 至 31 日".into());
            }
            super::finance::validate(v)?;
            if !v["homeCards"].is_null()
                && !v["homeCards"]
                    .as_array()
                    .is_some_and(|a| a.iter().all(Value::is_string))
            {
                return Err("工作台布局配置无效".into());
            }
            Ok(Shard::Settings)
        }
        "plan" => {
            if timestamp(v, "end_at")? <= timestamp(v, "start_at")? {
                return Err("计划结束必须晚于开始时间".into());
            }
            Ok(Shard::Time(month(v, "start_at")?))
        }
        "session" => {
            let date = text(v, "date")?;
            let local_date = day(date)?;
            if !v["start_at"].is_null() {
                let start = timestamp(v, "start_at")?;
                if start.with_timezone(&zone()).date_naive() != local_date {
                    return Err("时间记录的日期应为开始时间所在的上海自然日".into());
                }
                if v["precision"] == "approximate" {
                    return Err("估算记录只能填写时长".into());
                }
                if v["end_at"].is_null() && v["capture_mode"] != "timer" {
                    return Err("只有计时中的记录可以不填写结束时间".into());
                }
                if !v["end_at"].is_null() && timestamp(v, "end_at")? <= start {
                    return Err("结束必须晚于开始时间".into());
                }
            } else if !v["end_at"].is_null()
                || v["precision"] != "approximate"
                || !matches!(
                    v["duration_minutes"].as_u64(),
                    Some(1..=9_007_199_254_740_991)
                )
            {
                return Err("估算记录请填写正整数分钟，并留空起止时间".into());
            }
            Ok(Shard::Time(date[..7].to_owned()))
        }
        "transaction" if v["sealed"].is_object() => {
            text(&v["sealed"], "data")?;
            text(&v["sealed"], "iv")?;
            if v["sealed"]["keys"].as_array().is_none_or(|a| a.is_empty())
                || v.get("amount_minor").is_some()
            {
                return Err("加密流水格式不正确".into());
            }
            Ok(Shard::Transactions(month(v, "occurred_at")?))
        }
        "transaction" => {
            if !matches!(text(v, "status")?, "posted" | "voided") {
                return Err("流水状态应为 posted 或 voided".into());
            }
            if text(v, "currency")? != "CNY" {
                return Err("基础版仅支持人民币流水".into());
            }
            if !matches!(v["amount_minor"].as_u64(), Some(1..=9_007_199_254_740_991)) {
                return Err("金额必须是安全范围内的正整数分".into());
            }
            match text(v, "type")? {
                "expense" | "income" => {
                    text(v, "category_id")?;
                }
                "transfer" => {
                    if text(v, "target_account_id")? == text(v, "account_id")? {
                        return Err("转出和转入账户不能相同".into());
                    }
                    if !v["category_id"].is_null() {
                        return Err("转账不应设置收支分类".into());
                    }
                }
                "refund" => {
                    text(v, "linked_transaction_id")?;
                    text(v, "category_id")?;
                }
                _ => return Err("未知账目类型".into()),
            }
            text(v, "account_id")?;
            Ok(Shard::Transactions(month(v, "occurred_at")?))
        }
        _ => Err("未知记录类型".into()),
    }
}

/// A refund may refer to an expense in another month. Check the whole snapshot
/// after per-row validation, regardless of file order or the source of a change.
fn validate_relations<'a>(rows: impl Iterator<Item = &'a Value>) -> Result<()> {
    let mut expenses = HashMap::new();
    let mut refunds = Vec::new();
    let mut event_ids = HashSet::new();
    let mut running = None;
    for row in rows.filter(|r| r["deleted_at"].is_null()) {
        let id = text(row, "id")?;
        match text(row, "kind")? {
            "link" if !event_ids.insert(text(row, "event_id")?) => {
                return Err(format!("同一日历事件只能保留一条有效关联，请核对 {id}"))
            }
            "session" if !row["start_at"].is_null() && row["end_at"].is_null() => {
                if let Some(other) = running.replace(id) {
                    return Err(format!(
                        "同一时间只能运行一个计时器，请核对 {other} 和 {id}"
                    ));
                }
            }
            "transaction" if row["status"] == "posted" => {
                if row["type"] == "expense" {
                    expenses.insert(
                        id,
                        (row, row["amount_minor"].as_u64().ok_or("支出金额无效")?),
                    );
                } else if row["type"] == "refund" {
                    refunds.push(row);
                }
            }
            _ => {}
        }
    }
    for refund in refunds {
        let id = text(refund, "id")?;
        let source = text(refund, "linked_transaction_id")?;
        let (expense, available) = expenses
            .get_mut(source)
            .ok_or_else(|| format!("退款 {id} 找不到有效的原消费 {source}"))?;
        if expense["account_id"] != refund["account_id"]
            || expense["category_id"] != refund["category_id"]
        {
            return Err(format!("退款 {id} 的账户和分类应与原消费一致"));
        }
        let local_date = |row: &Value| {
            timestamp(row, "occurred_at").map(|t| t.with_timezone(&zone()).date_naive())
        };
        if local_date(refund)? < local_date(expense)? {
            return Err(format!("退款 {id} 的日期早于原消费"));
        }
        *available = available
            .checked_sub(refund["amount_minor"].as_u64().ok_or("退款金额无效")?)
            .ok_or_else(|| format!("累计退款已超过原消费 {source} 的金额"))?;
    }
    Ok(())
}

#[derive(Clone)]
pub(super) struct Document {
    pub(super) path: PathBuf,
    meta: Value,
    body: String,
}

impl Document {
    pub(super) fn rows(&self, shard: &Shard) -> impl Iterator<Item = &Value> {
        shard
            .fields()
            .iter()
            .flat_map(|(field, _)| self.meta[*field].as_array().into_iter().flatten())
    }

    fn parse(path: &Path, text: &str) -> Result<Option<(Shard, Self)>> {
        let text = text.strip_prefix('\u{feff}').unwrap_or(text);
        let Some(content) = text
            .strip_prefix("---\n")
            .or_else(|| text.strip_prefix("---\r\n"))
        else {
            return Ok(None);
        };
        let mut rest = content.split_inclusive('\n');
        let mut offset = 0;
        let mut header = None;
        for line in &mut rest {
            if line.trim_end() == "---" {
                header = Some(&content[..offset]);
                offset += line.len();
                break;
            }
            offset += line.len();
        }
        if !header.unwrap_or(content).contains("lifeos.") {
            return Ok(None);
        }
        let yaml = header.ok_or("缺少 YAML 结束标记 ---")?;
        // Parse through YAML Value to reject duplicate keys instead of silently
        // replacing earlier records. Markdown below the delimiter stays opaque.
        let yaml: serde_yaml::Value = serde_yaml::from_str(yaml).map_err(err)?;
        let mut meta = serde_json::to_value(yaml).map_err(err)?;
        let Some(shard) = Shard::from_meta(&meta)? else {
            return Ok(None);
        };
        for &(field, kind) in shard.fields() {
            let rows = meta[field]
                .as_array_mut()
                .ok_or_else(|| format!("{field} 需要是数组"))?;
            for record in rows {
                if !record.is_object() {
                    return Err("记录应是对象".into());
                }
                if record["kind"].is_null() {
                    record["kind"] = json!(kind);
                }
                if record["kind"] != kind {
                    return Err(format!("{field} 只接受 {kind}"));
                }
            }
        }
        if matches!(shard, Shard::Journal(_)) {
            let entries = meta["records"].as_array_mut().unwrap();
            if entries.len() != 1 {
                return Err("同一日期只保留一篇日记".into());
            }
            entries[0]["body"] = json!(&content[offset..]);
        }
        Ok(Some((
            shard,
            Self {
                path: path.into(),
                meta,
                body: content[offset..].to_owned(),
            },
        )))
    }

    fn serialize(&self) -> Result<String> {
        if self.meta["schema"] == "lifeos.journal/v1" {
            let mut meta = self.meta.clone();
            let record = meta["records"][0].as_object_mut().ok_or("日记不能为空")?;
            let body = record.remove("body").ok_or("日记缺少正文")?;
            let yaml = serde_yaml::to_string(&meta).map_err(err)?;
            return Ok(format!(
                "---\n{yaml}---\n{}",
                body.as_str().ok_or("日记格式无效")?
            ));
        }
        let yaml = serde_yaml::to_string(&self.meta).map_err(err)?;
        Ok(format!("---\n{yaml}---\n{}", self.body))
    }
}

pub(super) fn records(docs: &Documents) -> Vec<Value> {
    docs.iter()
        .flat_map(|(shard, doc)| doc.rows(shard))
        .cloned()
        .collect()
}

pub(super) fn parse(files: &Files) -> Result<Documents> {
    let mut docs = Documents::new();
    let mut ids = HashMap::new();
    let mut settings = 0;
    let entries: Vec<_> = files.iter().collect();
    let headers = map_files(&entries, |(path, file)| Document::parse(path, &file.text))?;
    for ((path, _), header) in entries.into_iter().zip(headers) {
        let here = |e| format!("{}：{e}", path.display());
        let Some((shard, doc)) = header.map_err(here)? else {
            continue;
        };
        for row in doc.rows(&shard) {
            let id = text(row, "id").map_err(here)?;
            if let Some(previous) = ids.insert(id.to_owned(), path) {
                return Err(here(format!("记录 ID {id} 与 {} 重复", previous.display())));
            }
            if locate(row).map_err(here)? != shard {
                return Err(here(format!("记录 {id} 与所属月份不一致，请移至对应月份")));
            }
            if row["kind"] == "settings" {
                settings += 1;
                if settings > 1 {
                    return Err(here("只允许一条用户配置".into()));
                }
            }
        }
        if let Some(previous) = docs.insert(shard, doc) {
            return Err(here(format!(
                "与 {} 使用相同的文件分片",
                previous.path.display()
            )));
        }
    }
    validate_relations(docs.iter().flat_map(|(shard, doc)| doc.rows(shard)))?;
    Ok(docs)
}

pub(super) struct Changes {
    pub writes: BTreeMap<PathBuf, String>,
    // Indices into the validated input, in the same order as a rebuild.
    pub order: Vec<usize>,
}

pub(super) fn update(docs: &mut Documents, records: &[Value], files: &Files) -> Result<Changes> {
    let rows: Vec<_> = records.iter().collect();
    prepare(docs, &rows)?.apply(docs, files)
}

/// Build the same draft as the renderer's Map merge. Borrow the validated
/// source rows instead of deep-copying every year of history for one edit.
pub(super) fn edit(
    docs: &mut Documents,
    edits: &[Value],
    files: &Files,
) -> Result<(Changes, Vec<Value>)> {
    let mut rows: Vec<_> = docs
        .iter()
        .flat_map(|(shard, doc)| doc.rows(shard))
        .collect();
    let mut positions = HashMap::with_capacity(rows.len() + edits.len());
    for (i, row) in rows.iter().enumerate() {
        positions.insert(text(row, "id")?, i);
    }
    let mut edited = vec![false; rows.len()];
    for edit in edits {
        let id = text(edit, "id")?;
        if let Some(&i) = positions.get(id) {
            rows[i] = edit;
            edited[i] = true;
        } else {
            positions.insert(id, rows.len());
            rows.push(edit);
            edited.push(true);
        }
    }
    let changes = prepare(docs, &rows)?;
    let receipt = rows
        .into_iter()
        .zip(edited)
        .map(|(row, edited)| {
            if edited {
                row.clone()
            } else {
                row["id"].clone()
            }
        })
        .collect();
    Ok((changes.apply(docs, files)?, receipt))
}

// Full and partial saves share validation, including cross-shard constraints.
// Only changed arrays need to outlive their borrow of the source documents.
struct Pending {
    patches: Vec<(Shard, Vec<(&'static str, Value)>)>,
    order: Vec<usize>,
}

fn prepare(docs: &Documents, records: &[&Value]) -> Result<Pending> {
    let mut by_id = HashMap::with_capacity(records.len());
    // Keep positions rather than cloning rows. Validate the full snapshot
    // before updating only the changed lists in the parsed documents.
    let mut grouped: BTreeMap<Shard, HashMap<&str, Vec<usize>>> = BTreeMap::new();
    for (index, row) in records.iter().enumerate() {
        let shard = locate(row)?;
        let id = text(row, "id")?;
        let kind = text(row, "kind")?;
        if by_id.insert(id, kind).is_some() {
            return Err(format!("重复记录 ID：{id}"));
        }
        let rows = grouped.entry(shard).or_default().entry(kind).or_default();
        if kind == "journal" && !rows.is_empty() {
            return Err("同一日期只保留一篇日记".into());
        }
        if kind == "settings" && !rows.is_empty() {
            return Err("只允许一条用户配置".into());
        }
        rows.push(index);
    }
    validate_relations(records.iter().copied())?;
    for (shard, doc) in docs.iter() {
        for v in doc.rows(shard) {
            if matches!(shard, Shard::Journal(_))
                && !grouped
                    .get(shard)
                    .and_then(|m| m.get("journal"))
                    .is_some_and(|rows| records[rows[0]]["id"] == v["id"])
            {
                return Err("不允许更改日记所属日期".into());
            }
            if by_id.get(text(v, "id")?).copied() != v["kind"].as_str() {
                return Err("禁止移除原记录或改写其类型，请使用软删除或作废".into());
            }
        }

        // A moved row may leave its original month empty.
        grouped.entry(shard.clone()).or_default();
    }

    let mut patches = Vec::new();
    let mut order = Vec::with_capacity(records.len());
    for (shard, mut incoming) in grouped {
        let current = docs.get(&shard);
        let mut fields = Vec::new();
        for &(field, kind) in shard.fields() {
            let next = incoming.remove(kind).unwrap_or_default();
            let incoming_rows = next.iter().map(|&i| records[i]);
            let unchanged = current
                .and_then(|doc| doc.meta[field].as_array())
                .is_some_and(|existing| {
                    existing.len() == next.len()
                        && existing
                            .iter()
                            .zip(incoming_rows.clone())
                            .all(|(a, b)| std::ptr::eq(a, b) || a == b)
                });
            if !unchanged {
                fields.push((field, Value::Array(incoming_rows.cloned().collect())));
            }
            order.extend(next);
        }
        if !fields.is_empty() {
            patches.push((shard, fields));
        }
    }
    if order.len() != records.len() {
        return Err("有记录未能分配至对应文档，已停止保存".into());
    }
    Ok(Pending { patches, order })
}

impl Pending {
    fn apply(self, docs: &mut Documents, files: &Files) -> Result<Changes> {
        use std::collections::btree_map::Entry;
        let date = Utc::now().with_timezone(&zone()).date_naive().to_string();
        let mut writes = BTreeMap::new();
        for (shard, fields) in self.patches {
            let doc = match docs.entry(shard) {
                Entry::Occupied(entry) => entry.into_mut(),
                Entry::Vacant(entry) => {
                    let fresh = entry.key().new_doc(&date);
                    if files.contains_key(&fresh.path) {
                        return Err(format!(
                            "{} 已有其他文档，无法安全写入。请先在 Obsidian 中核对。",
                            fresh.path.display()
                        ));
                    }
                    entry.insert(fresh)
                }
            };
            for (field, rows) in fields {
                doc.meta[field] = rows;
            }
            doc.meta["updated"] = json!(date);
            writes.insert(doc.path.clone(), doc.serialize()?);
        }
        Ok(Changes {
            writes,
            order: self.order,
        })
    }
}
