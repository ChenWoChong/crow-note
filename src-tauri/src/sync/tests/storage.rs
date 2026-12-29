use super::*;
use crate::sync::{
    objects::{ObjectStore, Objects},
    relay::Relay,
    storage::{Bucket, Credentials, Target},
};
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

// A store with no HTTP client, provider selector, signing or file listing.
#[derive(Clone, Default)]
struct Memory(Arc<Mutex<BTreeMap<String, Vec<u8>>>>);

impl ObjectStore for Memory {
    fn get(&self, key: &str, limit: u64) -> Result<Option<Vec<u8>>> {
        let data = self.0.lock().unwrap();
        let item = data.get(key);
        if item.is_some_and(|v| v.len() as u64 > limit) {
            return Err("too large".into());
        }
        Ok(item.cloned())
    }
    fn exists(&self, key: &str) -> Result<bool> {
        Ok(self.0.lock().unwrap().contains_key(key))
    }
    fn create(&self, key: &str, bytes: &[u8]) -> Result<bool> {
        use std::collections::btree_map::Entry;
        if let Entry::Vacant(slot) = self.0.lock().unwrap().entry(key.into()) {
            slot.insert(bytes.into());
            return Ok(true);
        }
        Ok(false)
    }
    fn remove(&self, key: &str) -> Result<()> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

#[test]
fn independent_store_uses_the_same_versions_and_atomic_publication() -> Result<()> {
    let memory = Memory::default();
    let adapter = || Box::new(memory.clone());
    let mut mac = Objects::open(adapter(), None, 0)?;
    let workspace = mac.changes(0)?.workspace;
    let mut phone = Objects::open(adapter(), Some(&workspace), 0)?;
    let id = digest("note");
    let body = r#"{"path":"note.md","text":"first","assets":{}}"#;
    let second = body.replace("first", "second");
    let first = mac.commit(&id, 0, Some(body))?;
    assert!(phone.changes(0)?.changes.is_empty());
    assert_eq!(Objects::wait(&memory, &workspace, 0)?, remote::Signal::Idle);
    phone.commit(&id, 0, Some(&second))?;
    assert_eq!(mac.finish()?, Some(first.seq));
    assert_eq!(
        Objects::wait(&memory, &workspace, 0)?,
        remote::Signal::Changed
    );
    assert_eq!(
        Objects::wait(&memory, &workspace, first.seq)?,
        remote::Signal::Idle
    );
    assert!(Objects::wait(&memory, "../other", first.seq).is_err());
    assert!(phone.finish().is_err());
    let mut phone = Objects::open(adapter(), Some(&workspace), 0)?;
    assert_eq!(phone.document(first.seq, &digest(body))?.text, "first");
    let next = phone.commit(&id, first.seq, Some(&second))?;
    phone.finish()?;
    let mut mac = Objects::open(adapter(), Some(&workspace), first.seq)?;
    assert_eq!(mac.history(None)?[0].seq, first.seq);
    assert_eq!(mac.changes(first.seq)?.changes[0].seq, next.seq);
    mac.commit(&id, next.seq, None)?;
    mac.finish()?;
    let phone = Objects::open(adapter(), Some(&workspace), next.seq)?;
    assert!(phone.history(None)?.is_empty());
    assert!(phone.changes(next.seq)?.changes[0].hash.is_none());
    Ok(())
}

#[test]
fn large_vault_pages_and_documents_follow_the_same_snapshot() -> Result<()> {
    let data = Memory::default();
    let mut writer = Objects::open(Box::new(data.clone()), None, 0)?;
    let workspace = writer.changes(0)?.workspace;
    let count = 4096;
    let body = |i: usize| format!(r#"{{"path":"{i}.md","text":"v{i}","assets":{{}}}}"#);
    let mut expected = vec![];
    for i in 0..count {
        expected.push(writer.commit(&digest(i.to_string()), 0, Some(&body(i)))?);
    }
    writer.finish()?;
    let mut reader = Objects::open(Box::new(data), Some(&workspace), 0)?;
    let start = std::time::Instant::now();
    let mut cursor = 0;
    let mut seen = 0;
    loop {
        let page = reader.changes(cursor)?.changes;
        if page.is_empty() {
            break;
        }
        assert_eq!(page.len(), (count - seen).min(100));
        for item in page {
            assert_eq!(item.id, expected[seen].id);
            assert_eq!(item.seq, expected[seen].seq);
            assert_eq!(
                reader.document(item.seq, &item.hash.unwrap())?.text,
                format!("v{seen}")
            );
            cursor = item.seq;
            seen += 1;
        }
    }
    assert_eq!(seen, count);
    eprintln!(
        "paged and checked {count} documents in {:?}",
        start.elapsed()
    );
    let first = &expected[0];
    let last = &expected[count - 1];
    let edited = reader.commit(&first.id, first.seq, Some(&body(count)))?;
    let removed = reader.commit(&last.id, last.seq, None)?;
    reader.finish()?;
    let page = reader.changes(cursor)?.changes;
    assert_eq!(page.len(), 2);
    assert_eq!(page[0].seq, edited.seq);
    assert_eq!(page[1].seq, removed.seq);
    assert!(page[1].hash.is_none());
    assert_ne!(reader.changes(0)?.changes[0].id, first.id);
    assert_eq!(
        reader
            .document(first.seq, first.hash.as_ref().unwrap())?
            .text,
        "v0"
    );
    assert!(reader
        .document(edited.seq, first.hash.as_ref().unwrap())
        .is_err());
    assert!(reader
        .document(last.seq, last.hash.as_ref().unwrap())
        .is_err());
    Ok(())
}

#[test]
fn own_notifications_advance_in_order_without_reading_the_vault() -> Result<()> {
    let root = Sandbox::new();
    let mut service = Objects::open(Box::new(Memory::default()), None, 0)?;
    let mut store = Store::open(&root.0.join("local.db"))?;
    store.connect("service", &service.changes(0)?.workspace, true)?;
    let id = digest("n");
    let body = r#"{"path":"n.md","text":"first","assets":{}}"#;
    let first = service.commit(&id, 0, Some(body))?;
    service.finish()?;
    // As with a Worker PUT, the individual write is confirmed, but the global
    // cursor must wait until the complete feed has been read.
    store.acknowledge(&id, first.seq, Some(body), false)?;
    fs::write(root.0.join("unreadable.md"), [255])?;
    let check = |remote: &mut dyn Backend| {
        Engine {
            root: &root.0,
            store: &store,
            remote,
        }
        .run(Scan::Poll)
    };
    assert_eq!(check(&mut service)?.pulled, 0);
    assert_eq!(store.cursor()?, first.seq);
    let other = service.commit(&digest("other"), 0, Some(body))?;
    let mine = service.commit(&id, first.seq, Some(body))?;
    service.finish()?;
    store.acknowledge(&id, mine.seq, Some(body), false)?;
    assert!(check(&mut service).is_err());
    assert!(store.cursor()? < other.seq);
    Ok(())
}

#[test]
fn relay_sees_only_opaque_markers_and_cannot_publish_or_fake_a_commit() -> Result<()> {
    let fixture = Fixture::start()?;
    let relay = Relay::verified(&fixture.address, "signal-test")?;
    for (prefix, token) in [
        ("", "wrong"),
        ("/redirect", "signal-test"),
        ("/broken", "signal-test"),
    ] {
        let error = Relay::verified(&format!("{}{prefix}", fixture.address), token)
            .err()
            .unwrap();
        assert!(!error.to_string().contains(token));
    }
    let direct = |relay: Relay| -> Result<_> {
        let target = serde_json::from_value(serde_json::json!({
            "provider":"webdav", "url":format!("{}/webdav/notify",fixture.address)
        }))?;
        let keys = Credentials {
            access: "fixture-id".into(),
            secret: "fixture-secret".into(),
            session: String::new(),
            relay: Some(relay),
        };
        Bucket::new(target, keys)
    };
    let mut mac = Objects::open(Box::new(direct(relay.clone())?), None, 0)?;
    let space = mac.changes(0)?.workspace;
    let phone = direct(relay.clone())?;
    let key = format!("crow-v1-{space}-commit-1");
    assert_eq!(Objects::wait(&phone, &space, 0)?, remote::Signal::Timeout);
    let body = r#"{"path":"n.md","text":"first","assets":{}}"#;
    mac.commit(&digest("n"), 0, Some(body))?;
    assert_eq!(relay.wait(&key)?, remote::Signal::Timeout);
    mac.finish()?;
    assert_eq!(Objects::wait(&phone, &space, 0)?, remote::Signal::Changed);
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
    while relay.wait(&key)? != remote::Signal::Changed {
        assert!(
            std::time::Instant::now() < deadline,
            "no notification after publication"
        );
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let next = format!("crow-v1-{space}-commit-2");
    relay.send(&next)?;
    let head = mac.changes(0)?.changes[0].seq;
    assert_eq!(Objects::wait(&phone, &space, head)?, remote::Signal::Idle);
    let mut unavailable = relay;
    unavailable.url.push_str("/broken");
    let other = direct(unavailable)?;
    assert_eq!(
        Objects::wait(&other, &space, head)?,
        remote::Signal::Fallback
    );
    assert_eq!(Objects::wait(&other, &space, 0)?, remote::Signal::Changed);
    Ok(())
}

#[test]
fn only_the_active_automatic_profile_can_start_a_listener() -> Result<()> {
    let root = Sandbox::new();
    let mut store = Store::open(&root.0.join("live.db"))?;
    assert_eq!(store.automatic("one")?, None);
    store.select("one", "space", true, false)?;
    store.advance(9)?;
    assert_eq!(store.automatic("one")?, Some(("space".into(), 9)));
    store.set_manual(true)?;
    assert_eq!(store.automatic("one")?, None);
    store.set_manual(false)?;
    store.select("two", "other", true, false)?;
    assert_eq!(store.automatic("one")?, None);
    assert_eq!(store.automatic("two")?, Some(("other".into(), 0)));
    store.disconnect()?;
    assert_eq!(store.automatic("two")?, None);
    Ok(())
}

#[test]
fn version_service_can_omit_notifications_without_breaking_sync() -> Result<()> {
    let id = remote::listener("one");
    assert!(is_hash(&id));
    assert_eq!(id, remote::listener("one"));
    assert_ne!(id, remote::listener("two"));
    let fixture = Fixture::start()?;
    let server = |name: &str| {
        Remote::new(
            &format!("{}/{name}", fixture.address),
            "test",
            "space".into(),
        )
    };
    assert_eq!(server("legacy")?.wait(5)?, remote::Signal::Unsupported);
    assert_eq!(server("live")?.wait(5)?, remote::Signal::Timeout);
    assert_eq!(server("live")?.wait(3)?, remote::Signal::Changed);
    assert!(server("live")?.wait(6).is_err());
    assert!(server("other-space")?.wait(5).is_err());
    assert!(server("denied")?.wait(5).is_err());
    Ok(())
}

#[test]
fn version_service_short_pages_are_drained_and_invalid_pages_do_not_advance() -> Result<()> {
    let fixture = Fixture::start()?;
    for name in [
        "short",
        "full",
        "duplicate",
        "stuck",
        "unordered",
        "oversized",
        "invalid",
    ] {
        let root = Sandbox::new();
        let mut store = Store::open(&root.0.join("feed.db"))?;
        let url = format!("{}/{name}", fixture.address);
        store.connect(&url, "space", true)?;
        let mut remote = Remote::new(&url, "test", "space".into())?;
        let mut engine = Engine {
            root: &root.0,
            store: &store,
            remote: &mut remote,
        };
        if matches!(name, "short" | "full") {
            let expected = if name == "short" { 3 } else { 101 };
            engine.run(Scan::Poll)?;
            assert_eq!(store.cursor()?, expected);
            // The next round includes the cursor again to detect regressions.
            engine.run(Scan::Poll)?;
            assert_eq!(store.cursor()?, expected);
        } else {
            assert!(engine.run(Scan::Poll).is_err(), "{name}");
            assert_eq!(store.cursor()?, 0, "{name}");
            assert_eq!(store.entry(&digest("1"))?.seq, 0, "{name}");
        }
    }
    Ok(())
}

struct Fixture {
    service: Child,
    address: String,
}

impl Fixture {
    fn start() -> Result<Self> {
        let mut service = Command::new("node")
            .arg(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../scripts/cloud-fixture.mjs"
            ))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let mut address = String::new();
        BufReader::new(service.stdout.take().unwrap()).read_line(&mut address)?;
        assert!(address.starts_with("http://127.0.0.1:"));
        Ok(Self {
            service,
            address: address.trim().into(),
        })
    }

    fn bucket(
        &self,
        provider: &str,
        region: &str,
        scenario: &str,
        secret: &str,
    ) -> Result<Box<dyn ObjectStore>> {
        let target: Target = serde_json::from_value(serde_json::json!({
            "provider":provider,"region":region,"bucket":"notes",
            "url":format!("{}/{provider}/{scenario}",self.address)
        }))?;
        let secret = if provider == "azure" {
            format!("sp=rcwd&sig={secret}")
        } else {
            secret.into()
        };
        let session = if matches!(provider, "aws" | "oss" | "s3" | "r2") {
            "temporary"
        } else {
            ""
        };
        Ok(Box::new(Bucket::new(
            target,
            Credentials {
                access: "fixture-id".into(),
                secret,
                session: session.into(),
                relay: None,
            },
        )?))
    }

    fn dav(&self, scenario: &str) -> Result<Box<dyn ObjectStore>> {
        self.bucket("webdav", "", scenario, "fixture-secret")
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        drop(self.service.stdin.take());
        let _ = self.service.wait();
    }
}

#[cfg(target_vendor = "apple")]
#[test]
fn storage_requests_match_independent_v4_signatures() -> Result<()> {
    use reqwest::Method;
    for (provider, region, signature) in [
        (
            "s3",
            "us-east-1",
            "89bc3d080b92bd318a4be627ec642777a57cbbe9455555299b5d59618ae924ba",
        ),
        (
            "oss",
            "cn-hangzhou",
            "56e053481c0fc2b9614528a5f571d08bf5330c3a945d79bbed8779907bc44174",
        ),
    ] {
        let target: Target = serde_json::from_value(serde_json::json!({
            "provider":provider,"region":region,"url":"https://notes.example.com/crow","bucket":"notes"
        }))?;
        let keys: Credentials = serde_json::from_value(serde_json::json!({
            "access":"fixture-id","secret":"fixture-secret"
        }))?;
        let request =
            Bucket::new(target, keys)?.request(Method::PUT, "a", Some(b"abc"), 1743156648)?;
        assert!(request.headers()["authorization"]
            .to_str()?
            .ends_with(signature));
        assert!(request.headers()["authorization"].is_sensitive());
    }
    Ok(())
}

#[test]
fn switching_retains_each_destinations_cursor_and_pending_deletions() -> Result<()> {
    let temp = Sandbox::new();
    let path = temp.0.join("sync.sqlite");
    // The previous Mac version stored exactly one connection and one set of entries.
    rusqlite::Connection::open(&path)?.execute_batch("
        CREATE TABLE profile(slot INTEGER PRIMARY KEY, url TEXT, workspace TEXT, cursor INTEGER, active INTEGER);
        CREATE TABLE entries(id TEXT PRIMARY KEY, seq INTEGER DEFAULT 0, base TEXT, pending TEXT, removed INTEGER DEFAULT 0);
        INSERT INTO profile VALUES(1,'https://original','one',7,1);
        INSERT INTO entries VALUES('x',6,NULL,'still-pending',0);")?;
    let mut db = Store::open(&path)?;
    assert_eq!(db.cursor()?, 7);
    let body = r#"{"path":"a.md","text":"hi","assets":{}}"#;
    db.acknowledge("y", 7, Some(body), false)?;
    db.record_deletion("y", || Ok(()))?;
    db.connect("https://other", "two", true)?;
    assert_eq!(db.entry("x")?.pending, None);
    assert!(db.deletions()?.is_empty());
    db.advance(11)?;
    db.connect("https://original", "one", false)?;
    assert_eq!(db.cursor()?, 7);
    assert_eq!(db.entry("x")?.pending.as_deref(), Some("still-pending"));
    assert_eq!(db.deletions()?, ["y"]);
    db.connect("https://other", "two", false)?;
    assert_eq!(db.cursor()?, 11);
    assert!(db.deletions()?.is_empty());
    Ok(())
}

#[cfg(target_vendor = "apple")]
#[test]
fn mac_and_iphone_share_conditional_storage_without_a_live_cloud() -> Result<()> {
    let fixture = Fixture::start()?;
    for (provider, region) in [
        ("aws", "us-west-2"),
        ("oss", "cn-hangzhou"),
        ("r2", "auto"),
        ("gcs", "auto"),
        ("cos", "ap-guangzhou"),
        ("obs", "cn-north-4"),
        ("s3", "us-east-1"),
        ("webdav", ""),
        ("azure", ""),
    ] {
        let bucket =
            |scenario: &str, secret: &str| fixture.bucket(provider, region, scenario, secret);
        for scenario in ["unsafe", "redirect", "readonly"] {
            assert!(bucket(scenario, "fixture-secret")?.probe().is_err());
        }
        let bad = bucket("vault", "redacted-test-key")?
            .probe()
            .unwrap_err()
            .to_string();
        assert!(!bad.contains("redacted-test-key"));
        let open = |workspace: Option<&str>, cursor| {
            Objects::open(bucket("vault", "fixture-secret")?, workspace, cursor)
        };
        let space = open(None, 0)?.changes(0)?.workspace;
        assert!(open(Some("wrong-library"), 0).is_err());
        let probe = bucket("vault", "fixture-secret")?;
        assert_eq!(
            Objects::wait(probe.as_ref(), &space, 0)?,
            remote::Signal::Idle
        );
        let tmp = Sandbox::new();
        let connect = |device: &str| -> Result<_> {
            let dir = tmp.0.join(device);
            fs::create_dir_all(&dir)?;
            let mut store = Store::open(&tmp.0.join(format!("{device}.db")))?;
            store.connect("fixture", &space, true)?;
            Ok((dir, store))
        };
        let (mac, a) = connect("Mac")?;
        let (phone, b) = connect("iPhone")?;
        let run = |root: &Path, store: &Store| -> Result<_> {
            Engine {
                root,
                store,
                remote: &mut open(Some(&space), store.cursor()?)?,
            }
            .run(Scan::Full)
        };
        let image = save_note_image(
            mac.to_string_lossy().into(),
            "相片.png".into(),
            b"asset".to_vec(),
        )?;
        let text = |root: &Path, at, body| {
            note("n", at, body).replace(
                "pinned:",
                &format!(
                    "images: [\"{}\"]\npinned:",
                    image.replace(mac.to_str().unwrap(), root.to_str().unwrap())
                ),
            )
        };
        let (p, q) = (mac.join("游记.md"), phone.join("游记.md"));
        fs::write(&p, text(&mac, 1, "甲\n\n乙"))?;
        fs::write(mac.join(LABELS_PATH), "[\"观鸟\"]")?;
        let mut stale = open(Some(&space), 0)?;
        assert_eq!(run(&mac, &a)?.pushed, 2);
        assert_eq!(
            Objects::wait(probe.as_ref(), &space, b.cursor()?)?,
            remote::Signal::Changed
        );
        assert_eq!(
            Objects::wait(probe.as_ref(), &space, a.cursor()?)?,
            remote::Signal::Idle
        );
        // Both devices read an empty bucket. The second writer must re-read the winner.
        let (other, independent) = connect("concurrent")?;
        fs::write(
            other.join("other.md"),
            note("other", 1, "concurrent writer"),
        )?;
        assert!(Engine {
            root: &other,
            store: &independent,
            remote: &mut stale
        }
        .run(Scan::Full)
        .is_err());
        assert!(independent.entry(&digest("other"))?.pending.is_some());
        assert_eq!(a.cursor()?, 1_000_002);
        assert!(Objects::load(
            bucket("vault", "fixture-secret")?,
            Some(&space),
            a.cursor()?,
            true
        )?
        .is_none());
        assert!(Objects::load(
            bucket("vault", "fixture-secret")?,
            Some(&space),
            a.cursor()? - 1,
            true
        )?
        .is_some());
        assert_eq!(run(&phone, &b)?.pulled, 2);
        assert_eq!(fs::read_to_string(&q)?, text(&phone, 1, "甲\n\n乙"));
        assert_eq!(
            fs::read(image.replace(mac.to_str().unwrap(), phone.to_str().unwrap()))?,
            b"asset"
        );
        assert_eq!(fs::read_to_string(phone.join(LABELS_PATH))?, "[\"观鸟\"]");
        fs::write(&p, text(&mac, 2, "Mac\n\n乙"))?;
        fs::write(&q, text(&phone, 3, "甲\n\niPhone"))?;
        run(&mac, &a)?;
        assert_eq!(run(&phone, &b)?.copies, 0);
        run(&mac, &a)?;
        assert_eq!(fs::read_to_string(&p)?, text(&mac, 3, "Mac\n\niPhone"));
        let mut remote = open(Some(&space), 0)?;
        let history = remote.history(None)?;
        let first = history.last().unwrap();
        let name = Engine {
            root: &mac,
            store: &a,
            remote: &mut remote,
        }
        .restore(first.seq, &first.hash)?;
        assert!(fs::read_to_string(mac.join(&name))?.contains("甲\n\n乙"));
        fs::remove_file(mac.join(name))?;
        fs::write(&p, text(&mac, 4, "左"))?;
        fs::write(&q, text(&phone, 5, "右"))?;
        run(&mac, &a)?;
        assert_eq!(run(&phone, &b)?.copies, 1);
        run(&mac, &a)?;
        a.record_deletion(&digest("n"), || fs::remove_file(&p))?;
        run(&mac, &a)?;
        run(&phone, &b)?;
        assert!(!q.exists());
        assert!(open(Some(&space), 0)?.history(None)?.is_empty());
        assert!(replica::scan(&phone)?
            .values()
            .any(|f| f.doc.text.contains("右")));
        assert_eq!(run(&mac, &a)?.pushed, 0);
        assert_eq!(run(&phone, &b)?.pulled, 0);
        eprintln!("PASS {provider} · desktop ↔ phone, CAS, labels, media, merge, history, conflict, delete");
    }
    Ok(())
}

#[test]
fn lost_reply_adopts_the_commit_without_losing_an_offline_edit() -> Result<()> {
    let fixture = Fixture::start()?;
    let tmp = Sandbox::new();
    let path = tmp.0.join("本地.md");
    fs::write(&path, note("one", 1, "first"))?;
    let space = Objects::open(fixture.dav("lost")?, None, 0)?
        .changes(0)?
        .workspace;
    let mut store = Store::open(&tmp.0.join("state.sqlite"))?;
    store.connect("lost", &space, true)?;
    let run = || -> Result<_> {
        let mut remote = Objects::open(fixture.dav("lost")?, Some(&space), store.cursor()?)?;
        Engine {
            root: &tmp.0,
            store: &store,
            remote: &mut remote,
        }
        .run(Scan::Full)
    };
    assert!(run().is_err());
    assert_eq!(store.cursor()?, 0);
    assert!(store.entry(&digest("one"))?.pending.is_some());
    fs::write(&path, note("one", 2, "second"))?;
    let report = run()?;
    assert_eq!((report.copies, report.pushed, report.pulled), (0, 1, 0));
    assert_eq!(fs::read_to_string(&path)?, note("one", 2, "second"));
    assert!(store.entry(&digest("one"))?.pending.is_none());
    assert_eq!(store.cursor()?, 2_000_001);
    let remote = Objects::open(fixture.dav("lost")?, Some(&space), 0)?;
    assert_eq!(remote.history(None)?.len(), 1);
    fixture
        .dav("lost")?
        .remove(&format!("crow-v1-{space}-commit-2"))?;
    assert!(run().is_err());
    assert_eq!(fs::read_to_string(&path)?, note("one", 2, "second"));
    Ok(())
}

#[test]
fn damaged_blobs_and_indexes_do_not_replace_local_notes_or_advance_progress() -> Result<()> {
    let fixture = Fixture::start()?;
    for scenario in ["corrupt", "bad-index"] {
        let tmp = Sandbox::new();
        let path = tmp.0.join("分支.md");
        fs::write(&path, note("n", 1, "local"))?;
        let mut remote = Objects::open(fixture.dav(scenario)?, None, 0)?;
        let space = remote.changes(0)?.workspace;
        let body = serde_json::to_string(&Document {
            path: "分支.md".into(),
            text: note("n", 2, "remote"),
            assets: BTreeMap::new(),
        })?;
        remote.commit(&digest("n"), 0, Some(&body))?;
        remote.finish()?;
        let mut store = Store::open(&tmp.0.join("sync.db"))?;
        store.connect("dav", &space, false)?;
        let read = || -> Result<_> {
            let mut remote = Objects::open(fixture.dav(scenario)?, Some(&space), 0)?;
            Engine {
                root: &tmp.0,
                store: &store,
                remote: &mut remote,
            }
            .run(Scan::Full)
        };
        assert!(read().unwrap_err().to_string().contains("校验失败"));
        assert_eq!(store.cursor()?, 0);
        assert_eq!(replica::scan(&tmp.0)?.len(), 1);
        assert_eq!(fs::read_to_string(&path)?, note("n", 1, "local"));
    }
    Ok(())
}

#[test]
fn pagination_retention_and_permanent_delete_reclaim_only_unused_assets() -> Result<()> {
    let fixture = Fixture::start()?;
    let bucket = || fixture.dav("pages");
    let mut remote = Objects::open(bucket()?, None, 0)?;
    let space = remote.changes(0)?.workspace;
    let asset = digest("shared");
    remote.upload_asset(&asset, &|| Ok(b"shared".to_vec()))?;
    let commit = |remote: &mut Objects, n: u64, seq, version| -> Result<_> {
        let id = n.to_string();
        let doc = Document {
            path: format!("{id}.md"),
            text: note(&id, version, "text"),
            assets: if n < 2 {
                BTreeMap::from([("shared.txt".into(), asset.clone())])
            } else {
                BTreeMap::new()
            },
        };
        Ok(remote
            .commit(&digest(&id), seq, Some(&serde_json::to_string(&doc)?))?
            .seq)
    };
    let mut bases = vec![];
    for i in 0..107 {
        bases.push(commit(&mut remote, i, 0, 1)?);
    }
    remote.finish()?;
    let first = remote.changes(0)?.changes;
    assert_eq!(first.len(), 100);
    assert_eq!(remote.changes(first.last().unwrap().seq)?.changes.len(), 7);
    for version in 2..=23 {
        for n in [0, 1] {
            bases[n] = commit(&mut remote, n as u64, bases[n], version)?;
        }
        remote.finish()?;
    }
    let mut remote = Objects::open(bucket()?, Some(&space), 0)?;
    let history = remote.history(None)?;
    assert_eq!(history.len(), 30);
    let rest = remote.history(Some(history.last().unwrap().seq))?;
    assert_eq!(rest.len(), 8);
    assert!(rest.last().unwrap().seq > 3_000_000);
    for n in [0, 1] {
        remote.commit(&digest(n.to_string()), bases[n], None)?;
        remote.finish()?;
        let next = Objects::open(bucket()?, Some(&space), 0)?;
        if n == 0 {
            assert_eq!(next.asset(&asset)?, b"shared");
        } else {
            assert!(next.asset(&asset).is_err());
            assert!(next.history(None)?.is_empty());
        }
    }
    Ok(())
}

#[test]
#[cfg(target_vendor = "apple")]
fn versioning_enabled_after_connect_blocks_publication() -> Result<()> {
    let fixture = Fixture::start()?;
    for (provider, region) in [
        ("oss", "cn-hangzhou"),
        ("cos", "ap-guangzhou"),
        ("obs", "cn-north-4"),
    ] {
        let bucket = || fixture.bucket(provider, region, "versioned", "fixture-secret");
        let mut remote = Objects::open(bucket()?, None, 0)?;
        let space = remote.changes(0)?.workspace;
        remote.commit(
            &digest("n"),
            0,
            Some(r#"{"path":"n.md","text":"before","assets":{}}"#),
        )?;
        assert!(remote.finish().is_err());
        assert!(Objects::open(bucket()?, Some(&space), 0)?
            .changes(0)?
            .changes
            .is_empty());
    }
    Ok(())
}

#[test]
fn simultaneous_writers_publish_one_index_and_retry_without_data_loss() -> Result<()> {
    let fixture = Fixture::start()?;
    let bucket = || fixture.dav("race");
    let tmp = Sandbox::new();
    let space = Objects::open(bucket()?, None, 0)?.changes(0)?.workspace;
    let device = |id: &str| -> Result<_> {
        let root = tmp.0.join(id);
        fs::create_dir(&root)?;
        fs::write(root.join(format!("{id}.md")), note(id, 1, id))?;
        let mut db = Store::open(&tmp.0.join(format!("{id}.db")))?;
        db.connect("race", &space, true)?;
        Ok((root, db, Objects::open(bucket()?, Some(&space), 0)?))
    };
    let mac = device("Mac")?;
    let phone = device("iPhone")?;
    let barrier = std::sync::Barrier::new(2);
    let race = |(root, db, mut remote): (PathBuf, Store, Objects)| {
        barrier.wait();
        let result = Engine {
            root: &root,
            store: &db,
            remote: &mut remote,
        }
        .run(Scan::Full);
        (root, db, result)
    };
    let mut results = std::thread::scope(|s| {
        let a = s.spawn(|| race(mac));
        let b = s.spawn(|| race(phone));
        [a.join().unwrap(), b.join().unwrap()]
    });
    results.sort_by_key(|(_, _, r)| r.is_ok());
    assert!(results[0]
        .2
        .as_ref()
        .unwrap_err()
        .to_string()
        .contains("另一台设备"));
    assert_eq!(results[1].2.as_ref().unwrap().pushed, 1);
    for (root, db, _) in &results {
        let mut remote = Objects::open(bucket()?, Some(&space), db.cursor()?)?;
        let report = Engine {
            root,
            store: db,
            remote: &mut remote,
        }
        .run(Scan::Full)?;
        assert_eq!((report.pulled, report.copies), (1, 0));
        assert_eq!(replica::scan(root)?.len(), 2);
    }
    Ok(())
}

#[test]
fn only_public_destination_fields_round_trip_and_worker_keeps_its_account() -> Result<()> {
    for raw in [
        "http://cloud.example.org",
        "https://someone:password@host",
        "https://host?sig=abc",
        "https://host#token",
        "https://host/a/%2E%2e/b",
        "https://host/a/../b",
    ] {
        assert!(Target::from_key(raw).is_err());
    }
    assert_eq!(
        Target::from_key("https://worker.example/")?.key()?,
        "https://worker.example"
    );
    let target: Target = serde_json::from_value(serde_json::json!({
        "provider":"azure","url":"https://storage.blob.core.windows.net/notes/","region":"irrelevant"
    }))?;
    let key = target.normalized()?.key()?;
    assert!(!key.contains("irrelevant"));
    assert_eq!(Target::from_key(&key)?.key()?, key);
    assert!(serde_json::from_value::<Target>(serde_json::json!({
        "provider":"azure","url":"https://host","secret":"mistake"
    }))
    .is_err());
    Ok(())
}

#[test]
fn known_edits_sync_only_their_files_and_assets_but_unknown_changes_require_a_full_scan() -> Result<()> {
    let tmp = Sandbox::new();
    let root = tmp.0.join("mac");
    fs::create_dir_all(root.join(".crow-note/assets"))?;
    let a = root.join("a.md");
    let b = root.join("b.md");
    let asset = root.join(".crow-note/assets/example.png");
    fs::write(&asset, "picture")?;
    fs::write(&a, note("a", 1, "first"))?;
    fs::write(&b, note("b", 1, "second"))?;
    let memory = Memory::default();
    let bucket = || Box::new(memory.clone());
    let space = Objects::open(bucket(), None, 0)?.changes(0)?.workspace;
    let mut store = Store::open(&tmp.0.join("local.db"))?;
    store.connect("fixture", &space, false)?;
    let run = |scan| -> Result<_> {
        let mut remote = Objects::open(bucket(), Some(&space), store.cursor()?)?;
        Engine { root: &root, store: &store, remote: &mut remote }.run(scan)
    };
    assert_eq!(run(Scan::Changed(vec![a.clone()]))?.pushed, 2);
    run(Scan::Poll)?;
    // A malformed sibling makes a full Markdown scan fail.
    fs::write(&b, [255, 254])?;
    fs::write(&a, note("a", 2, "![图](.crow-note/assets/example.png)"))?;
    assert_eq!(run(Scan::Changed(vec![a.clone()]))?.pushed, 1);
    let doc = store.entry(&digest("a"))?.base.unwrap();
    assert_eq!(doc.assets["example.png"], digest("picture"));
    assert!(run(Scan::Full).is_err());
    let moved = root.join("renamed.md");
    fs::rename(&a, &moved)?;
    assert!(run(Scan::Changed(vec![moved.clone()])).is_err());
    assert!(run(Scan::Changed(vec![a.clone()])).is_err());
    fs::rename(&moved, &a)?;
    fs::write(&b, note("b", 1, "second"))?;
    fs::write(&moved, note("a", 3, "duplicate"))?;
    assert!(run(Scan::Changed(vec![moved.clone()])).is_err());
    fs::remove_file(&moved)?;
    store.record_deletion(&digest("b"), || Ok(()))?;
    // A pending deletion must still notice the original that exists on disk.
    assert_eq!(run(Scan::Changed(vec![a.clone()]))?.pushed, 0);
    fs::remove_file(&b)?;
    assert_eq!(run(Scan::Changed(vec![a]))?.pushed, 1);
    Ok(())
}
