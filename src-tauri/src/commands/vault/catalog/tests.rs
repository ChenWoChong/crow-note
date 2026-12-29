use super::*;
use std::time::Instant;
use uuid::Uuid;

struct Library {
    base: PathBuf,
    vault: String,
    file: PathBuf,
}

impl Library {
    fn new() -> Self {
        let base = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let root = base.join("notes");
        fs::create_dir_all(&root).unwrap();
        let file = database(&base, &root).unwrap();
        Self {
            base,
            vault: root.to_str().unwrap().into(),
            file,
        }
    }

    fn write(&self, path: &str, content: impl AsRef<[u8]>) -> PathBuf {
        let path = Path::new(&self.vault).join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, content).unwrap();
        path
    }

    fn load(&self, check: bool) -> NoteCatalog {
        indexed(&self.file, &self.vault, check).unwrap()
    }

    fn matches(&self, term: &str) -> HashSet<String> {
        search(&self.file, &self.vault, term).unwrap()
    }
}

impl Drop for Library {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.base).unwrap();
    }
}

#[test]
fn catalog_projects_metadata_in_workspace_order_and_keeps_markup_out_of_the_header() {
    let lib = Library::new();
    lib.write(".crow-note/labels.json", r#"["手动","试验"]"#);
    lib.write(
        "a.md",
        "---\nid: left\nlabels: [\"试验\",\"示例\"]\n---\n- [x] A",
    );
    let body = "🍎".repeat(400) + "查找文末_keyword% ![图](images/a.png)";
    let source = format!("---\nid: right\ntitle: ABC\npinned: true\nlabels: [\"字\"]\n---\n{body}");
    lib.write("sub/a.md", &source);
    lib.write("target/skip.md", "never indexed");
    lib.write("ignore.jpg", "not Markdown");
    let expected = load_workspace(lib.vault.clone()).unwrap();
    let first = lib.load(false);
    assert!(!first.cached);
    assert_eq!(first.notes.len(), 2);
    for entry in [first, lib.load(false), lib.load(true)] {
        assert_eq!(entry.labels, expected.labels);
        for (row, note) in entry.notes.iter().zip(&expected.notes) {
            let mut json = serde_json::to_value(row).unwrap();
            assert!(json.get("content").is_none());
            assert_eq!(row.content_length, note.content.encode_utf16().count());
            json["content"] = note.content.clone().into();
            let object = json.as_object_mut().unwrap();
            for key in ["excerpt", "contentLength", "candidates"] {
                object.remove(key);
            }
            assert_eq!(json, serde_json::to_value(note).unwrap());
        }
        assert_eq!(entry.notes[0].excerpt, "🍎".repeat(160));
        assert_eq!(entry.notes[0].candidates, ["images"]);
        assert_eq!(entry.notes[1].candidates, ["lists"]);
    }
    let revision = digest(&source);
    for term in ["bC", "🍎", "末", "_KeyWord%", "字", "![图]"] {
        assert_eq!(lib.matches(term), HashSet::from([revision.clone()]));
    }
    assert_eq!(lib.matches("试验").len(), 1);
    assert!(lib.matches("never indexed").is_empty());
    assert!(lib.matches("文末_keywora").is_empty());
}

#[test]
fn changed_same_length_file_cannot_be_opened_by_a_stale_card() {
    let lib = Library::new();
    let path = lib.write("first.md", "ABCD");
    let root = fs::canonicalize(&lib.vault).unwrap();
    let rev = lib.load(false).notes.remove(0).revision;
    assert_eq!(
        read_original(&root, &path, Some(&rev)).unwrap().content,
        "ABCD"
    );
    super::super::atomic_write(&path, b"DEFG").unwrap();
    let cached = lib.load(false);
    assert!(cached.cached);
    assert_eq!(cached.notes[0].revision, rev);
    assert!(read_original(&root, &path, Some(&rev)).is_err());
    let updated = lib.load(true).notes.remove(0);
    assert_ne!(updated.revision, rev);
    assert_eq!(updated.excerpt, "DEFG");
    assert!(lib.matches("abc").is_empty());

    lib.write("first.md", "after save");
    let entries = refresh(&lib.base, &lib.vault, vec![path.clone()]).unwrap();
    assert_eq!(entries[0].excerpt, "after save");
    assert_eq!(lib.load(false).notes[0].excerpt, "after save");
    assert_eq!(lib.matches("after save").len(), 1);
    fs::remove_file(path).unwrap();
    assert!(lib.load(true).notes.is_empty());
    assert!(lib.matches("after save").is_empty());
}

#[test]
fn direct_and_incremental_reads_use_the_same_directory_boundary_as_sync() {
    let lib = Library::new();
    let good = lib.write("a/b/c/d/e/f/test.MD", "inside");
    let mut paths = vec![good.clone()];
    for bad in [
        "a/b/c/d/e/f/g/too-deep.md",
        "target/hidden.md",
        "node_modules/hidden.md",
        ".drafts/file.md",
        "not.md.txt",
    ] {
        paths.push(lib.write(bad, "inside"));
    }
    let catalog = lib.load(false);
    assert_eq!(catalog.notes.len(), 1);
    assert_eq!(catalog.notes[0].path, good.to_str().unwrap());
    let targets = paths
        .iter()
        .map(|path| VersionedPath {
            path: path.clone(),
            revision: digest("inside"),
        })
        .collect();
    let results = tauri::async_runtime::block_on(read_notes(lib.vault.clone(), targets)).unwrap();
    assert_eq!(results.len(), paths.len());
    for (path, result) in paths.into_iter().zip(results) {
        let accepted = path == good;
        assert_eq!(matches!(result, ReadResult::Document { .. }), accepted);
        assert_eq!(
            refresh(&lib.base, &lib.vault, vec![path.clone()]).is_ok(),
            accepted
        );
        assert_eq!(
            super::super::replica::scan_paths(Path::new(&lib.vault), vec![path]).is_ok(),
            accepted
        );
    }
}

#[test]
fn failed_reads_retain_known_entries_but_do_not_replace_a_workspace_with_an_empty_one() {
    let lib = Library::new();
    let original = lib.write("a.md", "readable");
    lib.write("b.md", "sibling");
    assert_eq!(lib.load(false).notes.len(), 2);
    lib.write("a.md", [255, 254]);
    let checked = lib.load(true);
    assert_eq!(checked.notes.len(), 2);
    assert!(checked
        .notes
        .iter()
        .any(|entry| entry.excerpt == "readable"));
    assert!(read_original(&fs::canonicalize(&lib.vault).unwrap(), &original, None).is_err());
    lib.write("b.md", [255]);
    assert!(indexed(&lib.file, &lib.vault, true).is_err());
    assert_eq!(lib.load(false).notes.len(), 2);
}

#[test]
fn corrupt_index_is_rebuilt_without_touching_sync_or_recovery() {
    let lib = Library::new();
    let path = lib.write("entry.md", "unchanged");
    let other = lib.base.join("sync.sqlite");
    fs::write(&other, "state").unwrap();
    assert_eq!(lib.load(false).notes.len(), 1);
    fs::write(&lib.file, b"broken").unwrap();
    assert!(!lib.load(false).cached);
    assert_eq!(lib.matches("unchanged").len(), 1);
    let db = Connection::open(&lib.file).unwrap();
    db.execute("UPDATE catalog SET metadata='invalid'", [])
        .unwrap();
    drop(db);
    assert_eq!(lib.load(false).notes[0].excerpt, "unchanged");
    assert_eq!(fs::read_to_string(other).unwrap(), "state");
    assert_eq!(fs::read_to_string(path).unwrap(), "unchanged");
    assert!(database(
        Path::new(&lib.vault).canonicalize().unwrap().as_path(),
        Path::new(&lib.vault)
    )
    .is_err());
}

#[test]
fn active_search_recovers_from_eviction_and_incomplete_cache() {
    let lib = Library::new();
    let path = lib.write("article.md", "正文末尾");
    lib.write("other.md", "other");
    let all = lib.load(false);
    assert_eq!(all.notes.len(), 2);
    fs::remove_file(&lib.file).unwrap();
    assert!(refresh(&lib.base, &lib.vault, vec![path.clone()]).is_err());
    assert!(!lib.file.exists());
    assert_eq!(lib.matches("末尾"), HashSet::from([digest("正文末尾")]));
    assert_eq!(lib.load(false).notes.len(), 2);
    Connection::open(&lib.file)
        .unwrap()
        .execute("DELETE FROM search WHERE path=?1", [path.to_str().unwrap()])
        .unwrap();
    assert_eq!(lib.matches("正文").len(), 1);
    Connection::open(&lib.file)
        .unwrap()
        .execute("DROP TABLE search", [])
        .unwrap();
    assert!(!lib.load(false).cached);
    assert_eq!(lib.matches("other").len(), 1);
    assert_eq!(fs::read_to_string(path).unwrap(), "正文末尾");
}

#[cfg(unix)]
#[test]
fn cached_paths_match_the_selected_vault_even_through_an_alias() {
    let lib = Library::new();
    let original = lib.write("a.md", "原文");
    let alias = lib.base.join("alias");
    std::os::unix::fs::symlink(&lib.vault, &alias).unwrap();
    let source = lib.load(false);
    let file = database(&lib.base, &alias).unwrap();
    for cached in [false, true] {
        let view = indexed(&file, alias.to_str().unwrap(), false).unwrap();
        assert_eq!(view.cached, cached);
        assert_eq!(view.notes.len(), 1);
        let entry = &view.notes[0];
        assert_eq!(Path::new(&entry.path), alias.join("a.md"));
        let note = read_listed(
            &alias,
            &alias.canonicalize().unwrap(),
            Path::new(&entry.path),
            Some(&entry.revision),
        )
        .unwrap();
        assert_eq!(note.content, "原文");
        assert_eq!(entry.revision, source.notes[0].revision);
    }
    let previous = lib.load(false);
    assert!(previous.cached);
    assert_eq!(Path::new(&previous.notes[0].path), original);
}

#[cfg(unix)]
#[test]
fn direct_reads_reject_outside_files_and_symlinked_markdown() {
    let lib = Library::new();
    let other = lib.base.join("other.md");
    fs::write(&other, "outside").unwrap();
    let root = fs::canonicalize(&lib.vault).unwrap();
    let link = root.join("link.md");
    std::os::unix::fs::symlink(&other, &link).unwrap();
    assert!(read_original(&root, &other, Some(&digest("outside"))).is_err());
    assert!(read_original(&root, &link, Some(&digest("outside"))).is_err());
    assert!(lib.load(false).notes.is_empty());
}

// CROW_BENCH_NOTES=10000 cargo test --release catalog_scales -- --nocapture
#[test]
fn catalog_scales_with_metadata_instead_of_body_bytes() {
    let lib = Library::new();
    let count = std::env::var("CROW_BENCH_NOTES").map_or(100, |n| n.parse::<usize>().unwrap());
    let mut bytes = 0;
    for i in 0..count {
        let size = match i % 100 {
            0 => 36000,
            1..=9 => 10000,
            _ => 1000,
        };
        let mut text = format!("# 第 {i} 篇\n{}\n", "笔".repeat(size - 12));
        if i % 5 == 0 {
            text.push_str("https://example.org/唯一");
        }
        bytes += text.len();
        lib.write(&format!("n{i}.md"), text);
    }
    let started = Instant::now();
    let first = lib.load(false);
    let cold = started.elapsed();
    let started = Instant::now();
    let warm = lib.load(false);
    let wire = serde_json::to_vec(&warm).unwrap();
    let elapsed = started.elapsed();
    assert!(warm.cached);
    assert_eq!(first.notes.len(), count);
    assert_eq!(warm.notes.len(), count);
    assert!(wire.len() * 3 < bytes);
    let started = Instant::now();
    assert_eq!(lib.matches("唯一").len(), count.div_ceil(5));
    let query = started.elapsed();
    let started = Instant::now();
    assert_eq!(lib.load(true).notes.len(), count);
    eprintln!("notes={count}, disk={bytes}, catalog={}, cold={cold:?}, warm+json={elapsed:?}, search={query:?}, reconcile={:?}", wire.len(), started.elapsed());

    // Use production commands, including the blocking pool, revision check,
    // atomic file replacement and response serialization. No webview or cloud.
    for name in ["n0.md", "n10.md"] {
        let Some(row) = warm.notes.iter().find(|entry| entry.file_name == name) else {
            continue;
        };
        let path = PathBuf::from(&row.path);
        let mut revision = row.revision.clone();
        let mut reads = Vec::new();
        let mut writes = Vec::new();
        for i in 0..20 {
            let target = VersionedPath {
                path: path.clone(),
                revision,
            };
            let started = Instant::now();
            let result =
                tauri::async_runtime::block_on(read_notes(lib.vault.clone(), vec![target]))
                    .unwrap();
            let wire = serde_json::to_vec(&result).unwrap();
            reads.push(started.elapsed());
            let ReadResult::Document { note } = &result[0] else {
                panic!("failed to read the last saved revision")
            };
            assert!(wire.len() >= note.content.len());
            assert_eq!(note.content.matches("已修改").count(), i);
            let mut edit: SaveNotePayload =
                serde_json::from_value(serde_json::to_value(note).unwrap()).unwrap();
            edit.content.push_str("已修改");
            let started = Instant::now();
            let saved = tauri::async_runtime::block_on(save_note(lib.vault.clone(), edit)).unwrap();
            let receipt = serde_json::to_vec(&saved).unwrap();
            writes.push(started.elapsed());
            assert!(receipt.len() >= saved.content.len());
            assert_eq!(saved.path, row.path);
            revision = saved.revision.unwrap();
        }
        reads.sort_unstable();
        writes.sort_unstable();
        eprintln!(
            "{name} n=20 read+json p95={:?} save+json p95={:?}",
            reads[18], writes[18]
        );
        let updated = refresh(&lib.base, &lib.vault, vec![path]).unwrap();
        assert_eq!(updated[0].revision, revision);
        assert!(lib.matches("已修改").contains(&revision));
    }
}

#[test]
fn partial_refresh_is_atomic_and_never_turns_a_missing_index_into_a_partial_library() {
    let lib = Library::new();
    let a = lib.write("a.md", "old");
    let b = lib.write("docs/b.md", "unchanged");
    assert!(refresh(&lib.base, &lib.vault, vec![a.clone()]).is_err());
    assert!(!lib.file.exists());
    assert_eq!(lib.load(false).notes.len(), 2);
    lib.write("a.md", "new text");
    for bad in [
        "missing.md",
        "../outside.md",
        "target/a.md",
        ".private/file.md",
        "docs/notes.txt",
    ] {
        let path = if bad == "missing.md" {
            Path::new(&lib.vault).join(bad)
        } else {
            lib.write(bad, "excluded")
        };
        assert!(refresh(&lib.base, &lib.vault, vec![a.clone(), path]).is_err());
        assert_eq!(lib.matches("old").len(), 1);
        assert!(lib.matches("new text").is_empty());
    }
    let entries = refresh(&lib.base, &lib.vault, vec![a, b]).unwrap();
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].excerpt, "new text");
    assert_eq!(lib.matches("new text").len(), 1);
    assert_eq!(lib.load(false).notes.len(), 2);
}
