use super::*;
use crate::commands::vault::{
    load_workspace, parse_note_markdown, save_note, save_note_image, LABELS_PATH,
};
use crate::models::SaveNotePayload;
use std::{collections::BTreeMap, fs, path::PathBuf};
use uuid::Uuid;

struct Sandbox(PathBuf);

impl Sandbox {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("crow-sync-{}", Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        Self(path)
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn note(id: &str, time: u64, body: &str) -> String {
    format!("---\nid: \"{id}\"\npinned: false\nupdatedAt: {time}\n---\n{body}\n")
}

#[test]
fn independent_edits_ignore_timestamp_collisions() {
    let doc = |time, body| Document {
        path: "test.md".into(),
        text: note("1", time, body),
        assets: BTreeMap::new(),
    };
    let base = doc(1, "one\n\ntwo");
    let l = doc(2, "A\n\ntwo");
    let mut r = doc(3, "one\n\nB");
    r.text = r.text.replace("false", "true");
    let merged = merge::merge(Some(&base), &l, &r).unwrap();
    assert_eq!(merged.text, note("1", 3, "A\n\nB").replace("false", "true"));
    assert!(merge::merge(Some(&base), &l, &doc(4, "different")).is_none());
    assert!(merge::merge(None, &l, &r).is_none());
}

#[test]
fn checks_disk_before_sync_or_editor_overwrites() -> Result<()> {
    let temp = Sandbox::new();
    let path = temp.0.join("旧.md");
    fs::write(&path, note("n", 1, "before"))?;
    let local = replica::scan(&temp.0)?;
    let original = parse_note_markdown(&path, &fs::read_to_string(&path)?);
    let payload: SaveNotePayload = serde_json::from_value(serde_json::to_value(original)?)?;
    fs::write(&path, "other editor")?;
    assert!(replica::apply(&temp.0, local.get(&digest("n")), None, false).is_err());
    assert!(save_note(temp.0.to_string_lossy().into(), payload).is_err());
    assert_eq!(fs::read_to_string(&path)?, "other editor");
    Ok(())
}

#[test]
fn rejects_unsafe_paths_ambiguous_ids_and_unreadable_data() -> Result<()> {
    let temp = Sandbox::new();
    for p in [
        "../outside.md",
        "/tmp/unsafe.md",
        ".crow-note/x.md",
        "target/x.md",
        "a/b/c/d/e/f/g/z.md",
    ] {
        let doc = Document {
            path: p.into(),
            text: note("x", 1, "a"),
            assets: BTreeMap::new(),
        };
        assert!(replica::validate(&temp.0, &digest("x"), &doc).is_err());
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(std::env::temp_dir(), temp.0.join(".crow-note"))?;
        assert!(replica::asset_path(&temp.0, "test.png").is_err());
        fs::remove_file(temp.0.join(".crow-note"))?;
    }
    fs::write(temp.0.join("1.md"), note("x", 1, "a"))?;
    fs::write(temp.0.join("2.md"), note("x", 1, "b"))?;
    assert!(replica::scan(&temp.0).is_err());
    fs::write(temp.0.join("2.md"), [255])?;
    assert_eq!(load_workspace(temp.0.to_string_lossy().into())?.notes.len(), 1);
    assert!(replica::scan(&temp.0).is_err());
    Ok(())
}

#[test]
fn only_syncs_managed_assets_and_rejects_external_images() -> Result<()> {
    let temp = Sandbox::new();
    let path = temp.0.join("a.md");
    fs::write(
        &path,
        "Example: .crow-note/assets/x, [external](https://example.org/.crow-note/assets/x)",
    )?;
    assert!(replica::scan(&temp.0)?[&digest("a")].doc.assets.is_empty());
    fs::write(&path, "---\nimages: [\"/etc/example\"]\n---\n")?;
    assert!(replica::scan(&temp.0).is_err());
    fs::write(&path, "[bad](.crow-note/assets/..%2Foutside.txt)")?;
    assert!(replica::scan(&temp.0).is_err());
    Ok(())
}

#[test]
fn markdown_images_sync_in_place_with_titles_and_encoded_names() -> Result<()> {
    let temp = Sandbox::new();
    let root = &temp.0;
    let assets = root.join(".crow-note/assets");
    fs::create_dir_all(&assets)?;
    fs::create_dir_all(root.join("nested"))?;
    fs::write(assets.join("湖 (1).png"), "picture")?;
    let path = root.join("nested/note.md");
    let raw = "上文\n\n![湖面](../.crow-note/assets/%E6%B9%96%20%281%29.png \"南岸 月色\")\n\n下文\n";
    fs::write(&path, raw)?;
    let entries = replica::scan(root)?;
    let local = &entries[&digest("note")];
    assert_eq!(local.doc.text, raw);
    assert_eq!(local.doc.assets["湖 (1).png"], digest("picture"));
    assert_eq!(replica::validate_snapshot(root, &local.doc)?, digest("note"));
    assert_eq!(replica::verify(root, local)?, path);
    Ok(())
}

#[test]
fn sync_and_history_recognize_a_header_ending_at_eof() -> Result<()> {
    let temp = Sandbox::new();
    let root = &temp.0;
    let assets = root.join(".crow-note/assets");
    fs::create_dir_all(&assets)?;
    let image = assets.join("a,b.png");
    fs::write(&image, "picture")?;
    let path = root.join("image.md");
    let raw = format!(
        "---\r\nid: img\r\nextra: keep\r\nimages: [\"{}\"]\r\ntrashed: true\r\n---",
        image.display()
    );
    fs::write(&path, &raw)?;
    let entries = replica::scan(root)?;
    let local = &entries[&digest("img")];
    assert_eq!(local.doc.text, raw.replace(image.to_str().unwrap(), ".crow-note/assets/a,b.png"));
    assert_eq!(local.doc.assets["a,b.png"], digest("picture"));
    assert_eq!(replica::verify(root, local)?, path);
    assert_eq!(replica::validate_snapshot(root, &local.doc)?, digest("img"));
    assert!(replica::validate(root, &digest("wrong"), &local.doc).is_err());
    let mut invalid = local.doc.clone();
    invalid.assets.clear();
    assert!(replica::validate_snapshot(root, &invalid).is_err());
    let file = root.join(replica::restore(root, &local.doc)?);
    let copy = fs::read_to_string(&file)?;
    assert!(copy.contains("extra: keep"));
    let restored = parse_note_markdown(&file, &copy);
    assert_ne!(restored.id, "img");
    assert!(!restored.trashed && restored.content.is_empty());
    assert_eq!(restored.images, [image.to_string_lossy()]);
    assert_eq!(fs::read_to_string(path)?, raw);
    Ok(())
}

#[test]
fn keeps_progress_per_vault_and_cloud_identity() -> Result<()> {
    let temp = Sandbox::new();
    let path = temp.0.join("test.db");
    let mut db = Store::open(&path)?;
    db.connect("https://test", "one", true)?;
    db.advance(12)?;
    db.acknowledge("expired", 12, Some("{}"), false)?;
    assert!(db
        .record_deletion("expired", || Err(std::io::ErrorKind::PermissionDenied.into()))
        .is_err());
    assert!(db.deletions()?.is_empty());
    db.stage("key", "hash")?;
    db.disconnect()?;
    assert!(db.profile()?.is_none());
    drop(db);
    let mut db = Store::open(&path)?;
    db.connect("https://test", "one", false)?;
    assert_eq!(db.cursor()?, 12);
    assert_eq!(db.entry("key")?.pending.as_deref(), Some("hash"));
    db.connect("https://test", "one", true)?;
    assert_eq!(db.cursor()?, 0);
    assert!(db.entry("key")?.pending.is_none());
    db.stage("key", "hash")?;
    db.advance(7)?;
    db.connect("https://test", "two", false)?;
    assert_eq!(db.cursor()?, 0);
    assert!(db.entry("key")?.pending.is_none());
    Ok(())
}

// This test writes to a dedicated, disposable Worker. Never target a personal vault.
#[test]
#[ignore = "needs CROW_TEST_URL and SYNC_TOKEN for an isolated Cloudflare Worker"]
fn two_devices() -> Result<()> {
    let url = std::env::var("CROW_TEST_URL")?;
    let token = std::env::var("SYNC_TOKEN")?;
    let mut remote = Remote::new(&url, &token, String::new())?;
    let page = remote.changes(0)?;
    assert!(
        page.changes.iter().all(|c| c.hash.is_none()),
        "use an empty test Worker"
    );
    remote.workspace = page.workspace;
    let sandbox = Sandbox::new();
    let connect = |dir: &str| -> Result<Store> {
        fs::create_dir(sandbox.0.join(dir))?;
        let mut db = Store::open(&sandbox.0.join(format!("{dir}.sqlite")))?;
        db.connect(&url, &remote.workspace, page.changes.is_empty())?;
        Ok(db)
    };
    let (db1, db2) = (connect("one")?, connect("two")?);
    let mut a = Engine {
        root: &sandbox.0.join("one"),
        store: &db1,
        remote: &mut remote.clone(),
    };
    let mut b = Engine {
        root: &sandbox.0.join("two"),
        store: &db2,
        remote: &mut remote.clone(),
    };
    let id = Uuid::new_v4().to_string();
    let key = digest(&id);
    let (p, q) = (a.root.join("会议.md"), b.root.join("会议.md"));
    let image = save_note_image(
        a.root.to_string_lossy().into(),
        "猫.png".into(),
        b"sample".to_vec(),
    )?;
    let attachment = save_note_image(
        a.root.to_string_lossy().into(),
        "附件.txt".into(),
        b"file contents".to_vec(),
    )?;
    let picture = save_note_image(
        a.root.to_string_lossy().into(),
        "湖.png".into(),
        b"inline".to_vec(),
    )?;
    let picture_url = picture.split_once("/assets/").unwrap().1.replace('湖', "%E6%B9%96");
    let link = attachment
        .split_once("/assets/")
        .unwrap()
        .1
        .replace("附件", "%E9%99%84%E4%BB%B6");
    let text = |time, s| {
        note(&id, time, &format!("{s}\n\n照片![湖](.crow-note/assets/{picture_url} \"湖面\")说明\n\n[附件](.crow-note/assets/{link})"))
            .replace("pinned:", &format!("images: [\"{image}\"]\npinned:"))
    };
    let b_text = |time, s| text(time, s).replace("/one/", "/two/");
    fs::write(&p, text(1, "甲\n\n乙"))?;
    fs::write(a.root.join(LABELS_PATH), "[\"中文标签\"]")?;
    assert_eq!(a.run(Scan::Full)?.pushed, 2);
    assert_eq!(remote.wait(db2.cursor()?)?, remote::Signal::Changed);
    assert_eq!(db2.cursor()?, 0);
    assert_eq!(b.run(Scan::Full)?.pulled, 2);
    assert_eq!(fs::read_to_string(&q)?, b_text(1, "甲\n\n乙"));
    let ws = load_workspace(b.root.to_string_lossy().into())?;
    assert_eq!(ws.labels, vec!["中文标签"]);
    assert_eq!(fs::read(&ws.notes[0].images[0])?, b"sample");
    assert_eq!(fs::read(picture.replace("/one/", "/two/"))?, b"inline");
    assert_eq!(fs::read(attachment.replace("/one/", "/two/"))?, b"file contents");
    assert_eq!(b.run(Scan::Poll)?.pushed, 0);
    eprintln!("PASS initial sync, portable images, labels and idle sync");

    fs::write(&p, text(2, "A\n\n乙"))?;
    fs::write(&q, b_text(3, "甲\n\nB").replace("false", "true"))?;
    a.run(Scan::Full)?;
    assert_eq!(b.run(Scan::Full)?.copies, 0);
    a.run(Scan::Full)?;
    assert_eq!(
        fs::read_to_string(&p)?,
        text(3, "A\n\nB").replace("false", "true")
    );
    let history = remote.history(None)?;
    let old = history.last().unwrap();
    let restored = a.restore(old.seq, &old.hash)?;
    let recovered = fs::read_to_string(a.root.join(&restored))?;
    assert!(recovered.contains("甲\n\n乙") && !recovered.contains(&id));
    fs::remove_file(a.root.join(restored))?;
    eprintln!("PASS three-way merge, pin and history restore");

    // Commit, omit the acknowledgment, then edit again before retry.
    fs::write(&p, text(4, "sent"))?;
    let body = serde_json::to_string(&replica::scan(a.root)?[&key].doc)?;
    db1.stage(&key, &digest(&body))?;
    remote.commit(&key, db1.entry(&key)?.seq, Some(&body))?;
    fs::write(&p, text(5, "newer local"))?;
    assert_eq!(a.run(Scan::Full)?.copies, 0);
    b.run(Scan::Full)?;
    assert!(fs::read_to_string(&q)?.contains("newer local"));
    fs::write(&p, text(6, "first"))?;
    fs::write(&q, b_text(7, "second"))?;
    a.run(Scan::Full)?;
    let result = b.run(Scan::Full)?;
    assert_eq!(result.copies, 1);
    a.run(Scan::Full)?;
    let entries = replica::scan(a.root)?;
    assert_eq!(entries.len(), 3);
    assert!(entries.values().any(|v| v.doc.text.contains("second")));
    assert!(fs::read_to_string(&q)?.contains("first"));
    eprintln!("PASS lost acknowledgment and conflicting edits");

    fs::write(&q, b_text(8, "kept offline"))?;
    db1.record_deletion(&key, || fs::remove_file(&p))?;
    a.run(Scan::Full)?;
    assert_eq!(b.run(Scan::Full)?.copies, 1);
    assert!(!q.exists());
    a.run(Scan::Full)?;
    assert!(!p.exists());
    assert!(replica::scan(a.root)?
        .values()
        .any(|v| v.doc.text.contains("kept offline")));
    assert_eq!(a.run(Scan::Full)?.pushed, 0);
    assert_eq!(b.run(Scan::Full)?.pushed, 0);
    eprintln!("PASS concurrent permanent deletion, preserved draft and convergence");
    Ok(())
}

mod storage;
