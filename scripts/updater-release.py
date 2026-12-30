#!/usr/bin/env python3
"""Prepare the final macOS app after widget embedding, or publish it from a stable tag."""
import argparse
import base64
import datetime
import hashlib
import http.client
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess as sp
import tarfile
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
REPO = "benttia/LifeOS"
SITE = f"https://github.com/{REPO}"
VERSION = json.loads(Path("package.json").read_text())["version"]
STABLE = r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)"
TAG = "v" + VERSION
STEM = f"LifeOS-{VERSION}-macOS-arm64"
DOWNLOAD = f"{SITE}/releases/download/{TAG}/"
OUT = ROOT / "release/github" / TAG
APP = Path("src-tauri/target/release/bundle/macos/LifeOS.app")
ARCHIVE = STEM + ".app.tar.gz"
FILES = [STEM + ".dmg", STEM + ".zip", ARCHIVE, ARCHIVE + ".sig", "latest.json"]
SUMS = "SHA256SUMS.txt"


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def git(*args):
    return sp.check_output(["git", *args], text=True).strip()


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def hashes(folder):
    return "".join(f"{sha(folder / name)}  {name}\n" for name in FILES)


def notes(file):
    if file:
        text = Path(file).read_text().strip()
    else:
        pattern = "%(if:equals=tag)%(objecttype)%(then)%(contents:subject)%0a%0a%(contents:body)%(end)"
        text = git("for-each-ref", "--format=" + pattern, f"refs/tags/{TAG}").strip()
    text = text or f"LifeOS {VERSION} 已发布。建议更新前备份本地资料库。"
    require(len(text.encode()) <= 12000 and not re.search(
        r"/Users/|github_pat_|gh[pousr]_|-----BEGIN .*PRIVATE KEY|TAURI_SIGNING_PRIVATE_KEY|\x00", text
    ), "Please review the release notes")
    return text


def validate_app(app, notarized=False):
    widget = app / "Contents/PlugIns/LifeToday.appex"
    for bundle, identifier, binary in [(app, "app.lifeos.journal", "lifeos"),
                                       (widget, "app.lifeos.journal.today", "LifeToday")]:
        plist = plistlib.loads((bundle / "Contents/Info.plist").read_bytes())
        require(plist["CFBundleIdentifier"] == identifier and
                plist["CFBundleShortVersionString"] == VERSION and
                plist["CFBundleExecutable"] == binary, "App or widget version mismatch")
        exe = bundle / "Contents/MacOS" / binary
        require(sp.check_output(["lipo", "-archs", exe], text=True).strip() == "arm64",
                "Expected a native Apple silicon app and widget")
        sp.run(["codesign", "--verify", "--deep", "--strict", bundle], check=True)
    if notarized:
        sp.run(["xcrun", "stapler", "validate", app], check=True)
    # Only executable, signature, icon and metadata files enter the distribution.
    allowed = {"Contents/Info.plist", "Contents/MacOS/lifeos", "Contents/Resources/icon.icns",
               "Contents/_CodeSignature/CodeResources", "Contents/CodeResources",
               "Contents/PlugIns/LifeToday.appex/Contents/Info.plist",
               "Contents/PlugIns/LifeToday.appex/Contents/MacOS/LifeToday",
               "Contents/PlugIns/LifeToday.appex/Contents/_CodeSignature/CodeResources"}
    for path in app.rglob("*"):
        require(not path.is_symlink() and (path.is_dir() or path.is_file()), "Unexpected bundle link")
        if path.is_file():
            require(path.relative_to(app).as_posix() in allowed, f"Unexpected bundle file {path.name}")


def sign(package, env):
    require(env.get("TAURI_SIGNING_PRIVATE_KEY"), "TAURI_SIGNING_PRIVATE_KEY is missing")
    signer = ROOT / "node_modules/.bin/tauri"
    result = sp.run([signer, "signer", "sign", "--app-version", VERSION, package],
                    env={**os.environ, **env}, stdin=sp.DEVNULL, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
    require(result.returncode == 0, "Could not sign update. Check signing key and password.")


def verify_signature(folder):
    # Pass the signer no GitHub token. This independent verification only sees public data.
    pub = json.loads(Path("src-tauri/tauri.conf.json").read_text())["plugins"]["updater"]["pubkey"]
    sig = (folder / (ARCHIVE + ".sig")).read_text().strip()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        (work / "key.pub").write_bytes(base64.b64decode(pub, validate=True))
        (work / "signature").write_bytes(base64.b64decode(sig, validate=True))
        sp.run(["cargo", "build", "--manifest-path", "src-tauri/Cargo.toml", "--release", "--locked",
                "--offline", "--target-dir", work, "-p", "minisign-verify"], check=True)
        sp.run(["rustc", "scripts/updater-release.rs", "--edition=2021", "--extern",
                f"minisign_verify={work}/release/libminisign_verify.rlib", "-o", work / "verify"], check=True)
        sp.run([work / "verify", work / "key.pub", work / "signature", folder / ARCHIVE, VERSION], check=True)
    return sig


def prepare(args, signing):
    require(re.fullmatch(STABLE, VERSION), "Only stable versions can be distributed")
    message = notes(args.notes_file)
    app = ROOT / "release" / (STEM + "-notarized") / "LifeOS.app" if args.notarized else APP
    validate_app(app, args.notarized)
    OUT.mkdir(parents=True, exist_ok=True)
    require(not any((OUT / f).exists() for f in FILES + [SUMS]), "Candidate already exists")
    with tempfile.TemporaryDirectory(dir=OUT.parent) as tmp:
        folder = Path(tmp)
        kit = folder / STEM
        kit.mkdir()
        target = kit / "LifeOS.app"
        sp.run(["ditto", app, target], check=True)
        meta = dict(product="LifeOS", version=VERSION, arch="arm64",
                    distribution="notarized" if args.notarized else "local")
        (kit / "版本说明.json").write_text(json.dumps(meta) + "\n")
        archive = folder / (STEM + ".zip")
        sp.run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", kit, archive], check=True)
        sp.run(["sh", "scripts/github-dmg.sh", archive], check=True)
        # Tauri extracts a tarball whose only top-level component must be the .app.
        package = folder / ARCHIVE
        with tarfile.open(package, "w:gz") as tf:
            tf.add(target, arcname="LifeOS.app")
        unpacked = folder / "check"
        with tarfile.open(package) as tf:
            require(all(m.isfile() or m.isdir() for m in tf), "Unexpected archive entry")
            tf.extractall(unpacked, filter="data")
        validate_app(unpacked / "LifeOS.app", args.notarized)
        sp.run(["diff", "-qr", target, unpacked / "LifeOS.app"], check=True)
        sign(package, signing)
        signature = verify_signature(folder)
        size = package.stat().st_size
        release = {
            "version": VERSION, "notes": message,
            "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "size": size,
            "platforms": {"darwin-aarch64": {"signature": signature, "url": DOWNLOAD + ARCHIVE, "size": size}},
        }
        (folder / "latest.json").write_text(json.dumps(release, ensure_ascii=False, indent=2) + "\n")
        (folder / SUMS).write_text(hashes(folder))
        for name in FILES + [SUMS]:
            (folder / name).rename(OUT / name)
    print("Verified macOS app, widget, DMG, ZIP, updater and signed version", TAG, OUT, flush=True)


# Never follow API redirects with credentials. Only the publish step receives a token.
def api(token, route, method="GET", fields=None, asset=None, missing=False):
    host = "uploads.github.com" if asset else "api.github.com"
    req = http.client.HTTPSConnection(host, timeout=180)
    headers = {"Authorization": "Bearer " + token, "User-Agent": "LifeOS-release",
               "Accept": "application/vnd.github+json"}
    body = None
    if fields is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(fields).encode()
    if asset:
        headers["Content-Type"] = "application/octet-stream"
        body = asset.read_bytes()
    try:
        req.request(method, "/repos/" + REPO + route, body, headers)
        res = req.getresponse()
        data = res.read()
        if missing and res.status == 404:
            return None
        require(200 <= res.status < 300, f"GitHub {method} {route} failed with HTTP {res.status}")
        return json.loads(data) if data else None
    finally:
        req.close()


def validate_ref():
    require(re.fullmatch(STABLE, VERSION) and os.getenv("GITHUB_REPOSITORY") == REPO and
            os.getenv("GITHUB_REF") == f"refs/tags/{TAG}", "Unexpected repository or tag")
    commit = git("rev-parse", "HEAD")
    require(commit == git("rev-parse", os.environ["GITHUB_SHA"] + "^{commit}") ==
            git("rev-parse", f"refs/tags/{TAG}^{{commit}}") == git("rev-parse", "origin/main"),
            "Release must point to main")
    remote = git("ls-remote", SITE + ".git", "refs/heads/main", f"refs/tags/{TAG}", f"refs/tags/{TAG}^{{}}")
    refs = {ref: sha for sha, ref in (line.split() for line in remote.splitlines())}
    require(refs.get("refs/heads/main") == commit and
            refs.get(f"refs/tags/{TAG}") == git("rev-parse", f"refs/tags/{TAG}"),
            "Remote tag or main changed")
    return commit


def guard_release(token):
    current = api(token, "/releases/latest", missing=True)
    if current:
        version = current["tag_name"].removeprefix("v")
        require(re.fullmatch(STABLE, version) and
                tuple(map(int, version.split("."))) < tuple(map(int, VERSION.split("."))),
                "Refusing to replace a newer or equal latest release")


def release_body(info, commit, notarized):
    signing = "本版已通过 Apple 公证。" if notarized else (
        "本版使用本地临时签名，未经 Apple 公证。首次打开时，macOS 可能提示无法验证开发者。"
        "请核对来源与校验值，并保留系统安全设置。")
    return f"""适用于 **Apple 芯片 Mac**，需要 macOS 12.0 或更高版本。

**[下载安装包（DMG）]({DOWNLOAD}{STEM}.dmg)** · [备用 ZIP]({DOWNLOAD}{STEM}.zip) · [SHA-256 校验值]({DOWNLOAD}{SUMS})

首次安装或从 2.0.3 及更早版本升级，请先备份资料库，退出旧版后打开 DMG，将 LifeOS 拖入「应用程序」。2.1.0 起可在「全局设置 → 关于 LifeOS」中检查后续更新。

{signing}

{info['notes']}

<!-- LifeOS updater {commit} -->"""


def uploaded(asset, path):
    return (asset.get("state") == "uploaded" and asset.get("size") == path.stat().st_size and
            asset.get("digest") == "sha256:" + sha(path))


def publish(args, token):
    require(token, "Missing GH_TOKEN")
    commit = validate_ref()
    existing_release = api(token, "/releases/tags/" + TAG, missing=True)
    if existing_release and not existing_release["draft"]:
        print("Release already published, leaving it unchanged")
        return
    guard_release(token)
    require((OUT / SUMS).read_text() == hashes(OUT), "Modified release files")
    info = json.loads((OUT / "latest.json").read_text())
    platform = info["platforms"]["darwin-aarch64"]
    require(info["version"] == VERSION and platform["url"] == DOWNLOAD + ARCHIVE and
            info["size"] == platform["size"] == (OUT / ARCHIVE).stat().st_size and
            platform["signature"] == verify_signature(OUT), "Invalid updater manifest")
    if args.notarized:
        validate_app(ROOT / "release" / (STEM + "-notarized") / "LifeOS.app", True)
    fields = dict(tag_name=TAG, target_commitish=commit, name="LifeOS " + VERSION,
                  body=release_body(info, commit, args.notarized), prerelease=False)
    releases = [r for r in api(token, "/releases?per_page=100") if r["tag_name"] == TAG]
    require(len(releases) <= 1, "Ambiguous release")
    draft = releases[0] if releases else api(token, "/releases", "POST", dict(fields, draft=True))
    route = "/releases/" + str(draft["id"])
    paths = {name: OUT / name for name in FILES + [SUMS]}

    def candidate():
        state = api(token, route)
        require(state["draft"] and state["tag_name"] == TAG and
                f"<!-- LifeOS updater {commit} -->" in state["body"], "Not this workflow's draft")
        mapping = {a["name"]: a for a in state["assets"]}
        require(set(mapping) <= set(paths), "Unknown attachments in draft")
        return mapping

    existing = candidate()
    for name, path in paths.items():
        asset = existing.get(name)
        if asset and uploaded(asset, path):
            continue
        # A previous runner may have stopped mid-transfer. Only replace its
        # incomplete draft attachment after rechecking the owner and state.
        if asset:
            require(candidate()[name]["id"] == asset["id"], "Draft changed")
            api(token, "/releases/assets/" + str(asset["id"]), "DELETE")
        asset = api(token, route + "/assets?name=" + name, "POST", asset=path)
        require(uploaded(asset, path), "Failed digest check for " + name)
    check = candidate()
    require(set(check) == set(paths) and all(uploaded(check[n], p) for n, p in paths.items()),
            "Draft missing verified files")
    validate_ref()
    guard_release(token)
    result = api(token, route, "PATCH", dict(fields, draft=False, make_latest="true"))
    require(not result["draft"] and not result["prerelease"], "Not published as stable")
    for _ in range(8):
        if api(token, "/releases/latest")["id"] == result["id"]:
            break
        time.sleep(3)
    else:
        raise SystemExit("Check latest release")
    with tempfile.TemporaryDirectory() as d:
        for n, p in paths.items():
            dest = Path(d) / n
            sp.run(["curl", "-q", "-fsSL", "--proto", "=https", "--proto-redir", "=https", "--retry", "3",
                    "--retry-all-errors", "--connect-timeout", "15", "--max-time", "150",
                    "-o", dest, DOWNLOAD + n], check=True)
            require(sha(dest) == sha(p), "Published asset checksum mismatch: " + n)
        for _ in range(8):
            latest = Path(d) / "current.json"
            check = sp.run(["curl", "-q", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
                            "--max-time", "20", "-o", latest, SITE + "/releases/latest/download/latest.json"])
            if check.returncode == 0 and sha(latest) == sha(OUT / "latest.json"):
                break
            time.sleep(4)
        else:
            raise SystemExit("Check the public latest.json endpoint")
    print("Verified public release", result["html_url"])


def main():
    signing = {name: os.environ.pop(name, "") for name in
               ("TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD")}
    token = os.environ.pop("GH_TOKEN", "")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "publish"])
    parser.add_argument("--notes-file", type=Path)
    parser.add_argument("--notarized", action="store_true",
                        help="Use the result of scripts/release-macos.sh notarize")
    args = parser.parse_args()
    if args.action == "prepare":
        prepare(args, signing)
    else:
        publish(args, token)


if __name__ == "__main__":
    main()
