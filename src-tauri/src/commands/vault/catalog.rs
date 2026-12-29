//! Disposable desktop index. Markdown files are authoritative, including on
//! cache hits: every body read checks the current original and its revision.
use super::{
    check_read, collect_markdown_files, digest, include_labels, load_workspace,
    parse_note_markdown, rank, read_labels_file, read_original, VaultResult, VersionedPath,
};
use crate::models::{CatalogNote, Note, NoteCatalog, NoteWorkspace, SaveNotePayload};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
#[serde(untagged)]
pub enum Workspace {
    Indexed(NoteCatalog),
    Full(NoteWorkspace),
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum ReadResult {
    Document { note: Box<Note> },
    Failed { error: String },
}

fn database(cache: &Path, vault: &Path) -> VaultResult<PathBuf> {
    let root = vault.canonicalize()?;
    if !root.is_dir() {
        return Err("笔记库不是文件夹".into());
    }
    if cache.starts_with(&root) {
        return Err("缓存不能位于笔记库内".into());
    }
    // Rows contain absolute paths as selected. An alias can change targets,
    // and two aliases for one root cannot exchange their cached paths.
    let key = digest(
        [
            root.as_os_str().as_encoded_bytes(),
            b"\0",
            vault.as_os_str().as_encoded_bytes(),
        ]
        .concat(),
    );
    Ok(cache.join("catalog-v1").join(format!("{key}.sqlite")))
}

fn connect(file: &Path) -> VaultResult<Connection> {
    fs::create_dir_all(file.parent().ok_or("缓存目录无效")?)?;
    let db = Connection::open(file)?;
    db.execute_batch(
        "PRAGMA journal_mode=WAL;
         PRAGMA synchronous=NORMAL;
         CREATE TABLE IF NOT EXISTS catalog(
            path TEXT PRIMARY KEY, stamp TEXT NOT NULL, metadata TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS search(
            path TEXT PRIMARY KEY, revision TEXT NOT NULL, text TEXT NOT NULL);",
    )?;
    Ok(db)
}

fn stamp(meta: &fs::Metadata) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        format!(
            "{}:{}:{}:{}:{}:{}",
            meta.len(),
            meta.ino(),
            meta.mtime(),
            meta.mtime_nsec(),
            meta.ctime(),
            meta.ctime_nsec()
        )
    }
    #[cfg(not(unix))]
    {
        format!("{}:{:?}", meta.len(), meta.modified())
    }
}

fn summarize(note: Note) -> CatalogNote {
    let mut candidates = Vec::new();
    // These checks can admit false positives. The shared Markdown parser
    // decides whether each candidate contains real images or tasks.
    if note.is_checklist
        || ["[ ]", "[x]", "[X]"]
            .iter()
            .any(|s| note.content.contains(s))
    {
        candidates.push("lists".into());
    }
    if !note.images.is_empty() || note.content.contains("![") {
        candidates.push("images".into());
    }
    if note.title.contains("://") || note.content.contains("://") {
        candidates.push("urls".into());
    }
    CatalogNote {
        id: note.id,
        revision: note.revision.expect("parsed notes have a revision"),
        path: note.path,
        file_name: note.file_name,
        title: note.title,
        color: note.color,
        pinned: note.pinned,
        archived: note.archived,
        trashed: note.trashed,
        is_checklist: note.is_checklist,
        labels: note.labels,
        reminder: note.reminder,
        images: note.images,
        order: note.order,
        created_at: note.created_at,
        updated_at: note.updated_at,
        excerpt: note.content.chars().take(160).collect(),
        content_length: note.content.encode_utf16().count(),
        candidates,
    }
}

fn store(db: &Connection, stamp: &str, note: Note) -> VaultResult<CatalogNote> {
    let text = format!(
        "{}\n{}\n{}",
        note.title,
        note.content,
        note.labels.join(" ")
    )
    .to_lowercase();
    let entry = summarize(note);
    db.prepare_cached("INSERT INTO catalog VALUES (?1,?2,?3) ON CONFLICT(path) DO UPDATE SET stamp=excluded.stamp,metadata=excluded.metadata")?
        .execute(params![entry.path, stamp, serde_json::to_string(&entry)?])?;
    db.prepare_cached("INSERT OR REPLACE INTO search VALUES (?1,?2,?3)")?
        .execute(params![entry.path, entry.revision, text])?;
    Ok(entry)
}

fn indexed(file: &Path, vault: &str, check: bool) -> VaultResult<NoteCatalog> {
    let load = |check| catalog(&mut connect(file)?, vault, check);
    let error = match load(check) {
        Ok(value) => return Ok(value),
        Err(error) => error,
    };
    let corrupt = error.is::<serde_json::Error>()
        || error.downcast_ref::<rusqlite::Error>().is_some_and(|e| {
            matches!(
                e.sqlite_error_code(),
                Some(rusqlite::ErrorCode::DatabaseCorrupt | rusqlite::ErrorCode::NotADatabase)
            )
        });
    if !corrupt {
        return Err(error);
    }
    // Only rebuild this derived database. No access to the sync journal,
    // recovery store or the vault is needed to discard a corrupt cache.
    fs::remove_file(file)?;
    for ext in ["sqlite-shm", "sqlite-wal"] {
        let _ = fs::remove_file(file.with_extension(ext));
    }
    load(true)
}

// Both tables are updated in one transaction. A missing half of the cache
// must never turn a successful substring search into an empty result.
fn paired(db: &Connection) -> rusqlite::Result<bool> {
    db.query_row(
        "SELECT (SELECT count(*) FROM catalog) = (SELECT count(*) FROM search)",
        [],
        |row| row.get(0),
    )
}

fn catalog(db: &mut Connection, vault: &str, check: bool) -> VaultResult<NoteCatalog> {
    let root = Path::new(vault);
    // Search text lives in a separate table. An unchanged catalog needs no
    // body pages, even when a document contains a large embedded picture.
    let tx = db.transaction()?;
    if !paired(&tx)? {
        tx.execute_batch("DELETE FROM catalog; DELETE FROM search;")?;
    }
    let mut notes = Vec::new();
    let mut previous = HashMap::new();
    {
        let mut query = tx.prepare("SELECT stamp, metadata FROM catalog ORDER BY rowid")?;
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            let entry: CatalogNote = serde_json::from_str(row.get_ref(1)?.as_str()?)?;
            if check {
                previous.insert(entry.path.clone(), (row.get::<_, String>(0)?, entry));
            } else {
                notes.push(entry);
            }
        }
    }
    let cached = !notes.is_empty();
    if !cached {
        let mut files = Vec::new();
        let mut failure = collect_markdown_files(root, 0, &mut files).err();
        let complete = failure.is_none();
        let mut readable = 0;
        for path in files {
            let Some(key) = path.to_str() else { continue };
            let old = previous.remove(key);
            let read = || -> std::io::Result<_> {
                let meta = fs::symlink_metadata(&path)?;
                if !meta.is_file() {
                    return Err(std::io::Error::other("笔记路径已变化"));
                }
                let current = stamp(&meta);
                if old.as_ref().is_some_and(|(saved, _)| saved == &current) {
                    return Ok(None);
                }
                let raw = fs::read_to_string(&path)?;
                Ok(Some((current, parse_note_markdown(&path, &raw))))
            };
            match read() {
                Ok(Some((current, note))) => {
                    notes.push(store(&tx, &current, note)?);
                    readable += 1;
                    continue;
                }
                Ok(None) => readable += 1,
                Err(error) => failure = Some(error),
            }
            if let Some((_, entry)) = old {
                notes.push(entry);
            }
        }
        check_read(vault, readable, failure)?;
        // A failed listing cannot tell us which siblings disappeared. Cache
        // eviction is never a file deletion or a cloud tombstone.
        if complete {
            for path in previous.keys() {
                tx.prepare_cached("DELETE FROM catalog WHERE path=?1")?
                    .execute([path])?;
                tx.prepare_cached("DELETE FROM search WHERE path=?1")?
                    .execute([path])?;
            }
        } else {
            notes.extend(previous.into_values().map(|(_, entry)| entry));
        }
    }
    tx.commit()?;
    notes.sort_by_key(|n| rank(n.pinned, n.order, n.updated_at));
    let mut labels = read_labels_file(root);
    include_labels(&mut labels, notes.iter().flat_map(|note| &note.labels));
    Ok(NoteCatalog {
        vault_path: vault.into(),
        labels,
        notes,
        indexed: true,
        cached,
    })
}

fn search(file: &Path, vault: &str, keyword: &str) -> VaultResult<HashSet<String>> {
    // instr preserves arbitrary substrings (including a single Han character,
    // '%' and '_') without SQL wildcard escaping or tokenization.
    let query = || -> VaultResult<_> {
        let db = Connection::open_with_flags(file, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        if !paired(&db)? {
            return Err("本机搜索索引不完整".into());
        }
        let mut statement = db.prepare("SELECT revision FROM search WHERE instr(text,?1)>0")?;
        let rows = statement.query_map([keyword.trim().to_lowercase()], |row| row.get(0))?;
        Ok(rows.collect::<rusqlite::Result<HashSet<String>>>()?)
    };
    // The OS can evict the cache while the window still holds a catalog.
    query().or_else(|_| {
        indexed(file, vault, true)?;
        query()
    })
}

#[tauri::command]
pub async fn load_catalog(
    app: AppHandle,
    vault_path: String,
    check: bool,
) -> Result<Workspace, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let load = || -> VaultResult<_> {
            let file = database(&app.path().app_cache_dir()?, Path::new(&vault_path))?;
            indexed(&file, &vault_path, check)
        };
        match load() {
            Ok(result) => Ok(Workspace::Indexed(result)),
            Err(_) => load_workspace(vault_path).map(Workspace::Full),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn read_listed(
    vault: &Path,
    root: &Path,
    path: &Path,
    revision: Option<&str>,
) -> Result<Note, String> {
    let relative = path
        .strip_prefix(vault)
        .map_err(|_| "目标不在当前笔记库中")?;
    if !super::listed_markdown(relative)
        || path
            .canonicalize()
            .is_ok_and(|actual| actual != root.join(relative))
    {
        return Err("文件不在笔记目录范围内".into());
    }
    read_original(root, path, revision)
}

#[tauri::command]
pub async fn read_notes(
    vault_path: String,
    targets: Vec<VersionedPath>,
) -> Result<Vec<ReadResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let vault = Path::new(&vault_path);
        let root = vault.canonicalize().map_err(|e| e.to_string())?;
        Ok(targets
            .into_iter()
            .map(
                |target| match read_listed(vault, &root, &target.path, Some(&target.revision)) {
                    Ok(note) => ReadResult::Document {
                        note: Box::new(note),
                    },
                    Err(error) => ReadResult::Failed { error },
                },
            )
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn search_catalog(
    app: AppHandle,
    vault_path: String,
    keyword: String,
) -> Result<HashSet<String>, String> {
    tauri::async_runtime::spawn_blocking(move || -> VaultResult<_> {
        let file = database(&app.path().app_cache_dir()?, Path::new(&vault_path))?;
        search(&file, &vault_path, &keyword)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_note(vault_path: String, payload: SaveNotePayload) -> Result<Note, String> {
    // The receipt depends only on the file. Cache maintenance and cloud
    // transfer run independently after the write has been acknowledged.
    tauri::async_runtime::spawn_blocking(move || super::save_note(vault_path, payload))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn refresh_catalog(
    app: AppHandle,
    vault_path: String,
    paths: Vec<PathBuf>,
) -> Option<Vec<CatalogNote>> {
    tauri::async_runtime::spawn_blocking(move || {
        refresh(&app.path().app_cache_dir().ok()?, &vault_path, paths).ok()
    })
    .await
    .ok()
    .flatten()
}

fn refresh(cache: &Path, vault: &str, paths: Vec<PathBuf>) -> VaultResult<Vec<CatalogNote>> {
    let vault = Path::new(vault);
    let root = vault.canonicalize()?;
    let file = database(cache, vault)?;
    // Never create a partial database if the disposable index was evicted.
    let mut db = Connection::open_with_flags(file, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let mut entries = Vec::with_capacity(paths.len());
    for path in paths {
        let meta = fs::symlink_metadata(&path)?;
        let note = read_listed(vault, &root, &path, None)?;
        entries.push(store(&tx, &stamp(&meta), note)?);
    }
    tx.commit()?;
    Ok(entries)
}

#[cfg(test)]
mod tests;
