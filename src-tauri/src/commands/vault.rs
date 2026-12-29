use std::cmp::Reverse;
use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::models::{Note, NoteWorkspace, SaveNotePayload};
use sync_store::Store;

pub(crate) mod catalog;
mod markdown;
pub(crate) mod replica;
pub(crate) mod sync_store;

pub(crate) use markdown::{parse_note_markdown, split_frontmatter};
use markdown::serialize_note_markdown;

pub(crate) type VaultResult<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

// Network requests never hold this lock. Recheck the original file under it.
static WRITES: Mutex<()> = Mutex::new(());

fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let tmp = path.with_file_name(format!(".crow-{}.tmp", Uuid::new_v4()));
    let mut file = fs::File::create_new(&tmp)?;
    let result = (|| {
        if let Ok(meta) = path.metadata() {
            file.set_permissions(meta.permissions())?;
        }
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

#[cfg(any(test, all(target_os = "ios", target_abi = "sim")))]
pub(crate) mod ios_demo;
#[cfg(any(test, target_os = "ios"))]
mod ios_assets;

const META_DIR: &str = ".crow-note";
pub(crate) const LABELS_PATH: &str = ".crow-note/labels.json";
pub(crate) const ASSETS_DIR: &str = ".crow-note/assets";
const MARKDOWN_EXTS: &[&str] = &["md", "markdown", "mdown", "mkd", "mdx"];

pub(crate) fn digest(bytes: impl AsRef<[u8]>) -> String {
    use std::fmt::Write;
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        write!(hex, "{byte:02x}").unwrap();
    }
    hex
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn modified_millis(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_else(now_millis)
}

pub(crate) fn is_markdown_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| MARKDOWN_EXTS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn sanitize_slug(raw: &str) -> String {
    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().chars() {
        if ch.is_alphanumeric() || ('\u{4e00}'..='\u{9fff}').contains(&ch) {
            slug.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
        if slug.chars().count() >= 36 {
            break;
        }
    }
    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "note".to_string()
    } else {
        trimmed
    }
}

fn new_note_stem(title: &str, content: &str) -> String {
    if !title.trim().is_empty() {
        return sanitize_slug(title);
    }
    let mut line = content.lines().next().unwrap_or_default();
    if !line.contains("![") {
        return sanitize_slug(line);
    }
    // A picture's alt text belongs in a human-readable name. Its encoded
    // asset path and optional title would crowd out the rest of the line.
    let mut caption = String::new();
    while let Some((text, image)) = line.split_once("![") {
        caption.push_str(text);
        caption.push(' ');
        line = image;
        let Some((alt, rest)) = image.split_once("](") else { break };
        if alt.contains("![") {
            continue;
        }
        let Some((_, after)) = markdown::inline_destination(rest) else { continue };
        caption.push_str(alt);
        caption.push(' ');
        line = after;
    }
    caption.push_str(line);
    sanitize_slug(&caption)
}

fn read_labels_file(vault_dir: &Path) -> Vec<String> {
    let path = vault_dir.join(LABELS_PATH);
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<Vec<String>>(&raw) {
            return parsed;
        }
    }
    Vec::new()
}

fn write_labels_file(vault_dir: &Path, labels: &[String]) -> Result<(), String> {
    let meta_dir = vault_dir.join(META_DIR);
    fs::create_dir_all(&meta_dir)
        .map_err(|e| format!("无法创建配置目录 {}: {e}", meta_dir.display()))?;
    let path = vault_dir.join(LABELS_PATH);
    let json = serde_json::to_string_pretty(labels)
        .map_err(|e| format!("序列化标签失败: {e}"))?;
    atomic_write(&path, json.as_bytes()).map_err(|e| format!("保存标签配置失败: {e}"))
}

const MAX_NOTE_DEPTH: usize = 6;

fn listed_name(name: &str) -> bool {
    !name.starts_with('.') && !matches!(name, "node_modules" | "target")
}

// Direct reads, incremental indexing and sync must agree with directory scans.
fn listed_markdown(relative: &Path) -> bool {
    relative.is_relative()
        && is_markdown_file(relative)
        && relative.components().count() <= MAX_NOTE_DEPTH + 1
        && relative.iter().all(|part| part.to_str().is_some_and(listed_name))
}

fn collect_markdown_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) -> io::Result<()> {
    if depth > MAX_NOTE_DEPTH {
        return Ok(());
    }
    // Keep loading readable siblings for the editor. Sync and cleanup require
    // a complete listing and propagate the error instead.
    let mut status = Ok(());
    for entry in fs::read_dir(dir)? {
        let (path, file_type) = match entry.and_then(|e| Ok((e.path(), e.file_type()?))) {
            Ok(item) => item,
            Err(e) => {
                status = Err(e);
                continue;
            }
        };
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !listed_name(name) {
            continue;
        }
        if file_type.is_dir() {
            status = status.and(collect_markdown_files(&path, depth + 1, out));
        } else if file_type.is_file() && is_markdown_file(&path) {
            out.push(path);
        }
    }
    status
}

fn read_workspace(vault_path: String) -> Result<NoteWorkspace, String> {
    let vault = Path::new(&vault_path);
    let mut files = Vec::new();
    let mut failure = collect_markdown_files(vault, 0, &mut files).err();
    let mut notes = Vec::with_capacity(files.len());
    for path in files {
        match fs::read_to_string(&path) {
            Ok(raw) => notes.push(parse_note_markdown(&path, &raw)),
            Err(error) => failure = Some(error),
        }
    }
    check_read(&vault_path, notes.len(), failure)?;
    Ok(NoteWorkspace { notes, labels: read_labels_file(vault), vault_path })
}

// A failed directory listing must never publish a spurious empty workspace.
fn check_read(path: &str, count: usize, failure: Option<io::Error>) -> Result<(), String> {
    if let (0, Some(error)) = (count, failure) {
        return Err(match error.kind() {
            io::ErrorKind::PermissionDenied => "无法读取笔记库，请检查文件夹访问权限或重新选择笔记库。".into(),
            io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => format!("笔记库目录不存在: {path}"),
            _ => format!("读取笔记库失败: {error}"),
        });
    }
    Ok(())
}

fn rank(pinned: bool, order: Option<i64>, updated_at: u64) -> (bool, i128, Reverse<u64>) {
    let order = order.map(i128::from).unwrap_or(-i128::from(updated_at));
    (!pinned, order, Reverse(updated_at))
}

fn note_order(note: &Note) -> (bool, i128, Reverse<u64>) {
    rank(note.pinned, note.order, note.updated_at)
}

// Merge inferred labels only after writing the explicit labels.json order.
fn include_labels<'a>(labels: &mut Vec<String>, inferred: impl Iterator<Item = &'a String>) {
    let mut seen: BTreeSet<_> = labels.iter().cloned().collect();
    for label in inferred {
        let label = label.trim();
        if !label.is_empty() && seen.insert(label.to_owned()) {
            labels.push(label.to_owned());
        }
    }
}

fn ordered_workspace(mut workspace: NoteWorkspace) -> NoteWorkspace {
    workspace.notes.sort_by_key(note_order);
    include_labels(&mut workspace.labels, workspace.notes.iter().flat_map(|note| &note.labels));
    workspace
}

fn ensure_default_vault(base_dir: &Path) -> Result<PathBuf, String> {
    let vault_dir = base_dir.join("Crow Note");
    fs::create_dir_all(&vault_dir)
        .map_err(|e| format!("无法创建默认笔记目录 {}: {e}", vault_dir.display()))?;
    Ok(vault_dir)
}

#[tauri::command]
pub fn get_default_vault(app: AppHandle) -> Result<String, String> {
    let base_dir = app
        .path()
        .document_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("无法定位默认笔记目录: {e}"))?;

    let vault_dir = ensure_default_vault(&base_dir)?;
    Ok(vault_dir.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn load_workspace(vault_path: String) -> Result<NoteWorkspace, String> {
    read_workspace(vault_path).map(ordered_workspace)
}

fn cleanup_unused_assets(vault_dir: &Path, candidate_paths: &[String]) {
    if candidate_paths.is_empty() {
        return;
    }
    let assets_dir = vault_dir.join(ASSETS_DIR);
    if vault_dir.join(META_DIR).is_symlink() || assets_dir.is_symlink() {
        return;
    }
    let Ok(canon_assets_dir) = fs::canonicalize(&assets_dir) else {
        return;
    };

    let mut files = Vec::new();
    if collect_markdown_files(vault_dir, 0, &mut files).is_err() {
        return;
    }
    let mut referenced = BTreeSet::new();
    for file in files {
        let Ok(raw) = fs::read_to_string(&file) else { return };
        let note = parse_note_markdown(&file, &raw);
        let Ok(links) = replica::protected_assets(&note.content) else { return };
        let images = note.images.iter().map(|image| vault_dir.join(image));
        for path in images.chain(links.iter().map(|name| assets_dir.join(name))) {
            if let Ok(canon) = path.canonicalize() {
                referenced.insert(canon);
            }
        }
    }

    for candidate in candidate_paths {
        if Path::new(candidate).is_symlink() {
            continue;
        }
        let Ok(canon_candidate) = fs::canonicalize(candidate) else {
            continue;
        };
        if canon_candidate.starts_with(&canon_assets_dir)
            && canon_candidate.is_file()
            && !referenced.contains(&canon_candidate)
        {
            let _ = fs::remove_file(&canon_candidate);
        }
    }
}

fn is_vault_note(vault: &Path, path: &Path) -> io::Result<bool> {
    Ok(!path.is_symlink() && is_markdown_file(path)
        && path.canonicalize()?.starts_with(vault) && path.is_file())
}

fn read_original(vault: &Path, path: &Path, revision: Option<&str>) -> Result<Note, String> {
    let missing = "原笔记已移走或无法读取，请刷新";
    if !is_vault_note(vault, path).map_err(|_| missing)? {
        return Err("目标不在当前笔记库中".into());
    }
    let raw = fs::read_to_string(path).map_err(|_| missing)?;
    let note = parse_note_markdown(path, &raw);
    if revision.is_some() && revision != note.revision.as_deref() {
        return Err("笔记已在其他位置修改，请刷新后核对原文".into());
    }
    Ok(note)
}

fn available_path(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let mut candidate = dir.join(format!("{stem}.{ext}"));
    let mut index = 2;
    while candidate.exists() || candidate.is_symlink() {
        candidate = dir.join(format!("{stem}-{index}.{ext}"));
        index += 1;
    }
    candidate
}

fn write_note(note: &mut Note) -> io::Result<()> {
    let text = serialize_note_markdown(note);
    atomic_write(Path::new(&note.path), text.as_bytes())?;
    note.revision = Some(digest(text));
    Ok(())
}

pub(crate) fn save_note(vault_path: String, payload: SaveNotePayload) -> Result<Note, String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let vault_dir = PathBuf::from(&vault_path);
    if !vault_dir.is_dir() {
        return Err(format!("笔记库目录不存在: {vault_path}"));
    }

    let (target_path, previous_images) = match payload.path.as_deref().filter(|p| !p.is_empty()) {
        Some(existing) => {
            let path = PathBuf::from(existing);
            let root = vault_dir.canonicalize().map_err(|e| e.to_string())?;
            let previous = read_original(&root, &path, payload.revision.as_deref())?;
            (path, previous.images)
        }
        None => {
            let stem = new_note_stem(&payload.title, &payload.content);
            (available_path(&vault_dir, &stem, "md"), Vec::new())
        }
    };

    let now = now_millis();
    let file_name = target_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("note.md")
        .to_string();
    let id = payload
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    let mut note = Note {
        id,
        revision: None,
        path: target_path.to_string_lossy().into_owned(),
        file_name,
        title: payload.title,
        content: payload.content,
        color: if payload.color.is_empty() {
            "default".to_string()
        } else {
            payload.color
        },
        pinned: payload.pinned,
        archived: payload.archived,
        trashed: payload.trashed,
        is_checklist: payload.is_checklist,
        labels: payload.labels,
        reminder: payload.reminder,
        images: payload.images,
        order: payload.order,
        created_at: payload.created_at.unwrap_or(now),
        updated_at: now,
    };

    write_note(&mut note).map_err(|e| format!("写入笔记失败 {}: {e}", target_path.display()))?;

    // Clearing the gallery is also how the editor adopts inline Markdown.
    // A removed picture may still be in its undo history. Only an explicit
    // removal from a remaining legacy gallery is safe to clean up on save.
    if !note.images.is_empty() {
        let removed_images: Vec<String> = previous_images
            .into_iter()
            .filter(|img| !note.images.contains(img))
            .collect();
        cleanup_unused_assets(&vault_dir, &removed_images);
    }

    Ok(note)
}

#[derive(serde::Deserialize)]
pub struct VersionedPath {
    path: PathBuf,
    revision: String,
}

fn delete_confirmed(root: &Path, targets: Vec<VersionedPath>, store: Option<&Store>) -> Result<(), String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let vault = root.canonicalize().map_err(|e| e.to_string())?;
    let mut images = Vec::new();
    for target in targets {
        let path = target.path;
        let note = read_original(&vault, &path, Some(&target.revision))
            .map_err(|_| "回收站内容已变化，请刷新后再确认")?;
        if !note.trashed {
            return Err("回收站内容已变化，请刷新后再确认".into());
        }
        let remove = || fs::remove_file(&path);
        if let Some(store) = store {
            store.record_deletion(&digest(&note.id), remove).map_err(|e| e.to_string())?;
        } else {
            remove().map_err(|e| format!("永久删除失败: {e}"))?;
        }
        images.extend(note.images);
        images.extend(replica::inline_pictures(root, &path, &note.content));
    }
    cleanup_unused_assets(root, &images);
    Ok(())
}

#[tauri::command]
pub fn delete_note_forever(app: AppHandle, vault_path: String, path: PathBuf, revision: String) -> Result<(), String> {
    empty_trash(app, vault_path, vec![VersionedPath { path, revision }])
}

#[tauri::command]
pub fn empty_trash(app: AppHandle, vault_path: String, targets: Vec<VersionedPath>) -> Result<(), String> {
    let root = Path::new(&vault_path);
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = Store::existing(&data, root).map_err(|e| e.to_string())?;
    delete_confirmed(root, targets, store.as_ref())
}

#[tauri::command]
pub fn save_labels(vault_path: String, labels: Vec<String>) -> Result<Vec<String>, String> {
    let vault_dir = PathBuf::from(&vault_path);
    if !vault_dir.is_dir() {
        return Err(format!("笔记库目录不存在: {vault_path}"));
    }
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let mut cleaned = Vec::new();
    let mut seen = BTreeSet::new();
    for label in labels {
        let trimmed = label.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
            cleaned.push(trimmed.to_string());
        }
    }
    write_labels_file(&vault_dir, &cleaned)?;
    Ok(cleaned)
}

fn replace_label(labels: &mut Vec<String>, old: &str, replacement: Option<&str>) {
    let Some(name) = replacement else {
        labels.retain(|label| label != old);
        return;
    };
    let mut seen = BTreeSet::new();
    labels.retain_mut(|label| {
        if label == old {
            name.clone_into(label);
        }
        seen.insert(label.clone())
    });
}

fn change_label(vault_path: String, old: &str, replacement: Option<&str>) -> Result<NoteWorkspace, String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let mut workspace = read_workspace(vault_path)?;
    let action = if replacement.is_some() { "更新" } else { "移除" };
    // Preserve the write order without changing how ties are resolved on reload.
    let mut affected: Vec<_> = workspace.notes.iter_mut()
        .filter(|note| note.labels.iter().any(|label| label == old))
        .collect();
    affected.sort_by_key(|note| note_order(note));
    for note in affected {
        replace_label(&mut note.labels, old, replacement);
        note.updated_at = now_millis();
        write_note(note).map_err(|e| format!("{action}笔记标签失败: {e}"))?;
    }
    // Labels inferred only from notes do not yet have a slot in labels.json.
    if let Some(name) = replacement {
        workspace.labels.push(name.to_owned());
    }
    replace_label(&mut workspace.labels, old, replacement);
    write_labels_file(Path::new(&workspace.vault_path), &workspace.labels)?;
    Ok(ordered_workspace(workspace))
}

#[tauri::command]
pub fn rename_label(
    vault_path: String,
    old_name: String,
    new_name: String,
) -> Result<NoteWorkspace, String> {
    let name = new_name.trim();
    if name.is_empty() {
        return Err("标签名称不能为空".into());
    }
    change_label(vault_path, &old_name, Some(name))
}

#[tauri::command]
pub fn delete_label(vault_path: String, name: String) -> Result<NoteWorkspace, String> {
    change_label(vault_path, &name, None)
}

#[tauri::command]
pub fn save_note_image(
    vault_path: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let vault_dir = PathBuf::from(&vault_path);
    let assets_dir = vault_dir.join(ASSETS_DIR);
    fs::create_dir_all(&assets_dir)
        .map_err(|e| format!("无法创建图片资源目录 {}: {e}", assets_dir.display()))?;

    let ext = Path::new(&file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png");
    let stem = sanitize_slug(
        Path::new(&file_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("image"),
    );
    let target = available_path(&assets_dir, &format!("{stem}-{}", now_millis()), ext);
    atomic_write(&target, &bytes).map_err(|e| format!("保存图片失败: {e}"))?;
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_and_reopens_an_empty_crow_note_vault() {
        let base = std::env::temp_dir().join(format!("crow-note-new-{}", now_millis()));
        fs::create_dir(&base).unwrap();
        let vault = ensure_default_vault(&base).unwrap();
        assert_eq!(vault, base.join("Crow Note"));
        assert!(fs::read_dir(&vault).unwrap().next().is_none());
        assert_eq!(ensure_default_vault(&base).unwrap(), vault);
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_denied_vault_is_not_empty_and_readable_siblings_still_load() {
        use std::os::unix::fs::PermissionsExt;
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let blocked = root.join("Crow Note");
        fs::create_dir_all(&blocked).unwrap();
        fs::write(blocked.join("sample.md"), "sample").unwrap();
        fs::write(root.join("visible.md"), "visible").unwrap();
        fs::set_permissions(&blocked, fs::Permissions::from_mode(0o000)).unwrap();
        let denied = fs::read_dir(&blocked).is_err();
        let path = blocked.to_string_lossy().into_owned();
        let direct = load_workspace(path.clone());
        let parent = load_workspace(root.to_string_lossy().into_owned());
        fs::set_permissions(&blocked, fs::Permissions::from_mode(0o700)).unwrap();
        let reopened = load_workspace(path);
        fs::remove_dir_all(root).unwrap();

        // A privileged test runner may be allowed to read mode 000.
        if denied {
            assert!(matches!(direct, Err(message) if message.contains("权限")));
            let notes = parent.unwrap().notes;
            assert_eq!(notes.len(), 1);
            assert_eq!(notes[0].content, "visible");
        }
        assert_eq!(reopened.unwrap().notes[0].content, "sample");
    }

    #[test]
    fn keeps_custom_vault_separate_and_uses_its_own_metadata() {
        let base = std::env::temp_dir().join(format!("crow-note-custom-{}", now_millis()));
        fs::create_dir(&base).unwrap();
        let custom = base.join("Work");
        fs::create_dir(&custom).unwrap();
        let path = custom.to_string_lossy().into_owned();
        let image = save_note_image(path.clone(), "example.png".into(), b"image".to_vec()).unwrap();
        assert!(Path::new(&image).starts_with(custom.join(".crow-note/assets")));
        save_labels(path.clone(), vec!["工作".into()]).unwrap();
        assert!(custom.join(".crow-note/labels.json").is_file());
        let note = format!("---\nimages: [\"{image}\"]\n---\nHello");
        fs::write(custom.join("example.md"), &note).unwrap();
        let default = ensure_default_vault(&base).unwrap();
        assert_eq!(default, base.join("Crow Note"));
        assert!(fs::read_dir(&default).unwrap().next().is_none());
        let ws = load_workspace(path).unwrap();
        assert_eq!(ws.notes.len(), 1);
        assert_eq!(ws.notes[0].images, vec![image]);
        assert_eq!(ws.labels, vec!["工作"]);
        assert_eq!(fs::read_to_string(custom.join("example.md")).unwrap(), note);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn edits_only_matching_labels_and_returns_the_reloaded_workspace() {
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        let vault = root.to_string_lossy().into_owned();
        let untouched = "未知文件头\r\n\r\n## 保留换行\r\n";
        let active = "---\nlabels: [新, 中, 旧]\nupdatedAt: 1\n---\n在用";
        let trash = "---\nlabels: [旧, 中, 新]\ntrashed: true\nupdatedAt: 2\n---\n回收站";
        fs::write(root.join("other.md"), untouched).unwrap();
        fs::write(root.join("a.md"), active).unwrap();
        fs::write(root.join("b.md"), trash).unwrap();
        save_labels(vault.clone(), vec!["旧".into(), "中".into(), "新".into()]).unwrap();
        assert!(rename_label(vault.clone(), "旧".into(), "  ".into()).is_err());
        assert_eq!(fs::read_to_string(root.join("a.md")).unwrap(), active);
        let check = |workspace: NoteWorkspace, labels: &[&str]| {
            assert_eq!(workspace.labels, labels);
            let actual = load_workspace(vault.clone()).unwrap();
            assert_eq!(serde_json::to_value(&workspace).unwrap(), serde_json::to_value(actual).unwrap());
            assert_eq!(workspace.notes.len(), 3);
            for note in workspace.notes.iter().filter(|n| n.id != "other") {
                assert_eq!(note.labels, labels);
                assert_eq!(note.trashed, note.id == "b");
                assert!(note.updated_at > 2);
            }
            assert_eq!(fs::read_to_string(root.join("other.md")).unwrap(), untouched);
        };
        check(rename_label(vault.clone(), "旧".into(), " 新 ".into()).unwrap(), &["新", "中"]);
        check(delete_label(vault.clone(), "新".into()).unwrap(), &["中"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_deletes_confirmed_unchanged_trash_and_preserves_linked_images() {
        let root = std::env::temp_dir().join(format!("crow-trash-{}", Uuid::new_v4()));
        let assets = root.join(".crow-note/assets");
        fs::create_dir_all(&assets).unwrap();
        let image = assets.join("图.png");
        fs::write(&image, b"shared").unwrap();
        let path = root.join("old.md");
        let other = root.join("other.md");
        let raw = format!("---\ntrashed: true\nimages: [\"{}\"]\n---\nold", image.display());
        let delete = |text: &str| {
            let target = VersionedPath { path: path.clone(), revision: digest(text) };
            delete_confirmed(&root, vec![target], None)
        };
        fs::write(&path, "not trashed").unwrap();
        assert!(delete("not trashed").is_err());
        fs::write(&path, &raw).unwrap();
        assert!(delete("stale").is_err());
        assert!(path.exists());
        fs::write(&other, "---\ntrashed: true\n---\n[图](.crow-note/assets/%E5%9B%BE.png)").unwrap();
        delete(&raw).unwrap();
        assert!(!path.exists() && other.exists() && image.exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn confirmed_trash_cleans_inline_pictures_but_keeps_shared_and_unrelated_files() {
        let root = std::env::temp_dir().join(format!("crow-inline-{}", Uuid::new_v4()));
        let assets = root.join(ASSETS_DIR);
        let nested = root.join("nested");
        fs::create_dir_all(&assets).unwrap();
        fs::create_dir_all(&nested).unwrap();
        for name in ["湖 (2).png", "shared.png", "ref.png", "link.png", "sample.png", "file.pdf"] {
            fs::write(assets.join(name), b"test").unwrap();
        }
        let other = "---\narchived: true\n---\n![图](.crow-note/assets/shared.png \"说明\")\n\n[查看](.crow-note/assets/link.png)";
        fs::write(root.join("other.md"), other).unwrap();
        fs::write(root.join("reference.md"), "![图][来源]\n\n[来源]: .crow-note/assets/ref.png \"共享\"").unwrap();
        let path = nested.join("delete.md");
        let raw = concat!(
            "---\ntrashed: true\n---\n前![图](../.crow-note/assets/%E6%B9%96%20%282%29.png \"月色\")后\n",
            "![共享](../.crow-note/assets/shared.png)\n![链接](../.crow-note/assets/link.png)\n",
            "![引用](../.crow-note/assets/ref.png)\n",
            "[下载](../.crow-note/assets/file.pdf)\n",
            "~~~md\n![示例](../.crow-note/assets/sample.png)\n~~~\n",
        );
        fs::write(&path, raw).unwrap();
        let target = VersionedPath { path, revision: digest(raw) };
        delete_confirmed(&root, vec![target], None).unwrap();
        assert!(!assets.join("湖 (2).png").exists());
        for name in ["shared.png", "ref.png", "link.png", "sample.png", "file.pdf"] {
            assert!(assets.join(name).exists(), "{name}");
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn confirmed_deletion_uses_the_persisted_id_only_while_connected() {
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        let path = root.join("local.md");
        let raw = "---\nid: abc\ntrashed: true\n---\nold";
        fs::write(&path, raw).unwrap();
        // Pin the stored key for "abc" and the exact wire bytes independently of the encoder.
        let id = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        let document = &replica::scan(&root).unwrap()[id].doc;
        let body = serde_json::to_string(document).unwrap();
        assert_eq!(
            body,
            r#"{"path":"local.md","text":"---\nid: abc\ntrashed: true\n---\nold","assets":{}}"#
        );

        let db = sync_store::database(&root, &root).unwrap();
        assert!(Store::existing(&root, &root).unwrap().is_none());
        assert!(!db.exists());
        let mut store = Store::open(&db).unwrap();
        store.connect("https://test", "vault", true).unwrap();
        store.acknowledge(id, 1, Some(&body), false).unwrap();
        let target = |text: &str| VersionedPath { path: path.clone(), revision: digest(text) };
        assert!(delete_confirmed(&root, vec![target("stale")], Some(&store)).is_err());
        assert!(store.deletions().unwrap().is_empty() && path.exists());
        store.disconnect().unwrap();
        delete_confirmed(&root, vec![target(raw)], Some(&store)).unwrap();
        assert!(store.deletions().unwrap().is_empty() && !path.exists());
        store.connect("https://test", "vault", false).unwrap();
        fs::write(&path, raw).unwrap();
        delete_confirmed(&root, vec![target(raw)], Some(&store)).unwrap();
        drop(store);
        assert!(!path.exists());
        let reopened = Store::existing(&root, &root).unwrap().unwrap();
        assert_eq!(reopened.deletions().unwrap(), [id]);
        drop(reopened);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn round_trips_note_frontmatter() {
        let note = Note {
            id: "test-1".to_string(),
            revision: None,
            path: "/tmp/test-1.md".to_string(),
            file_name: "test-1.md".to_string(),
            title: "Hello \"Crow Note\"".to_string(),
            content: "- [ ] First item\n- [x] Done item".to_string(),
            color: "sage".to_string(),
            pinned: true,
            archived: false,
            trashed: false,
            is_checklist: true,
            labels: vec!["work".to_string(), "reading".to_string()],
            reminder: Some("2026-11-27 09:00".to_string()),
            images: vec![],
            order: Some(42),
            created_at: 1000,
            updated_at: 2000,
        };

        let raw = serialize_note_markdown(&note);
        let parsed = parse_note_markdown(Path::new("/tmp/test-1.md"), &raw);

        assert_eq!(parsed.id, "test-1");
        assert_eq!(parsed.title, "Hello \"Crow Note\"");
        assert_eq!(parsed.color, "sage");
        assert!(parsed.pinned);
        assert!(parsed.is_checklist);
        assert_eq!(parsed.labels, vec!["work", "reading"]);
        assert_eq!(parsed.reminder.as_deref(), Some("2026-11-27 09:00"));
        assert_eq!(parsed.order, Some(42));
        assert_eq!(parsed.content, "- [ ] First item\n- [x] Done item");
    }

    #[test]
    fn parses_plain_markdown_without_frontmatter() {
        let raw = "# Plain Title\n\nBody paragraph";
        let parsed = parse_note_markdown(Path::new("/tmp/plain.md"), raw);
        assert_eq!(parsed.title, "Plain Title");
        assert_eq!(parsed.content, "Body paragraph");
        assert_eq!(parsed.color, "default");
    }

    #[test]
    fn preserves_legacy_fields_and_hashes_the_original_bytes() {
        let path = Path::new("legacy.MDX");
        let raw = concat!(
            "---\r\nis_checklist: true\r\ncreated_at: 4\r\nupdated_at: 5\r\n",
            "labels: [\"a,b\", 'it''s', \"c\\\\d\", \"e\\\"f\", \"g\\nh\"]\r\n",
            "images: [\"a,b.png\"]\r\norder: 0\r\n---"
        );
        let note = parse_note_markdown(path, raw);
        assert_eq!(note.revision, Some(digest(raw)));
        assert_eq!(note.id, "legacy");
        assert!(note.is_checklist && note.content.is_empty());
        assert_eq!((note.created_at, note.updated_at, note.order), (4, 5, Some(0)));
        assert_eq!(note.labels, ["a,b", "it's", "c\\d", "e\"f", "g\nh"]);
        let saved = serialize_note_markdown(&note);
        let copy = parse_note_markdown(path, &saved);
        assert_eq!(copy.labels, note.labels);
        assert_eq!(copy.images, ["a,b.png"]);
        let body = format!("{raw}\r\n第一行\r\n---\r\n正文\r\n\r\n");
        assert_eq!(parse_note_markdown(path, &body).content, "第一行\n---\n正文");
        let plain = "---\r\n不是文件头\r\n---其他\r\n";
        assert_eq!(parse_note_markdown(path, plain).content, plain);
    }

    #[test]
    fn creates_distinct_files_and_updates_only_the_original_vault_note() {
        let base = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let vault = ensure_default_vault(&base).unwrap();
        let save = |payload| save_note(vault.to_string_lossy().into_owned(), payload);
        let initial = parse_note_markdown(Path::new("new.md"), "# 标题 !\n\n正文");
        let mut payload: SaveNotePayload = serde_json::from_value(serde_json::to_value(initial).unwrap()).unwrap();
        payload.path = None;
        payload.id = None;
        payload.revision = None;
        let first = save(payload.clone()).unwrap();
        payload.path = Some(String::new());
        let second = save(payload.clone()).unwrap();
        assert_eq!(first.file_name, "标题.md");
        assert_eq!(second.file_name, "标题-2.md");
        assert_ne!(first.id, second.id);
        let mut edit: SaveNotePayload = serde_json::from_value(serde_json::to_value(&first).unwrap()).unwrap();
        edit.title = "改名".into();
        let saved = save(edit.clone()).unwrap();
        assert_eq!(saved.path, first.path);
        assert_eq!(saved.id, first.id);
        assert_eq!(saved.created_at, first.created_at);
        assert_eq!(saved.revision, Some(digest(fs::read(&first.path).unwrap())));
        assert!(save(edit).is_err());

        let mut untitled = payload.clone();
        untitled.title.clear();
        for (content, expected) in [
            ("前文![湖面 (2)](.crow-note/assets/%E6%B9%96-2.png)后文", "前文-湖面-2-后文.md"),
            ("![岸边](images/photo(2).png \"傍晚\") 和 ![山](<images/a b.png>)", "岸边-和-山.md"),
            (r#"![合照](.crow-note/assets/photo.png "展览 (二) \"北门\"")结束"#, "合照-结束.md"),
            ("![](.crow-note/assets/123.png)\n\n第二行", "note.md"),
            ("![湖面](.crow-note/assets/other.png)", "湖面.md"),
            ("![湖面](.crow-note/assets/another.png)", "湖面-2.md"),
        ] {
            untitled.content = content.into();
            let saved = save(untitled.clone()).unwrap();
            assert_eq!(saved.file_name, expected);
            assert_eq!(saved.content, content);
            assert!(saved.title.is_empty());
        }

        let missing = vault.join("removed");
        payload.path = Some(missing.join("note.md").to_string_lossy().into_owned());
        assert!(save(payload.clone()).is_err());
        assert!(!missing.exists());
        let outside = base.join("other.md");
        fs::write(&outside, "other").unwrap();
        payload.path = Some(outside.to_string_lossy().into_owned());
        assert!(save(payload).is_err());
        assert_eq!(fs::read_to_string(outside).unwrap(), "other");
        #[cfg(unix)]
        {
            let alias = vault.join("alias.md");
            std::os::unix::fs::symlink(&first.path, &alias).unwrap();
            let mut update: SaveNotePayload = serde_json::from_value(serde_json::to_value(saved).unwrap()).unwrap();
            update.path = Some(alias.to_string_lossy().into_owned());
            assert!(save(update).is_err());
            assert!(alias.is_symlink());
        }
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn concurrent_imports_never_replace_a_same_named_attachment() {
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        let gate = std::sync::Barrier::new(12);
        let paths = std::thread::scope(|scope| {
            let workers: Vec<_> = (0..12).map(|i| {
                let gate = &gate;
                let vault = root.to_string_lossy().into_owned();
                scope.spawn(move || {
                    gate.wait();
                    save_note_image(vault, "image.png".into(), vec![i]).unwrap()
                })
            }).collect();
            workers.into_iter().map(|w| w.join().unwrap()).collect::<Vec<_>>()
        });
        let bytes: Vec<_> = paths.iter().map(|path| fs::read(path).unwrap()[0]).collect();
        fs::remove_dir_all(root).unwrap();
        assert_eq!(bytes, (0..12).collect::<Vec<_>>());
    }

    #[test]
    fn cleans_up_orphan_assets_without_deleting_shared_or_external_files() {
        let root = std::env::temp_dir().join(format!("crow-note-asset-test-{}", now_millis()));
        let vault_dir = root.join("vault");
        let external_file = root.join("external.png");
        fs::create_dir_all(&vault_dir).unwrap();
        fs::write(&external_file, b"external").unwrap();

        let vault_str = vault_dir.to_string_lossy().into_owned();
        let asset_only = save_note_image(vault_str.clone(), "only.png".to_string(), b"only".to_vec()).unwrap();
        let asset_shared = save_note_image(vault_str.clone(), "shared.png".to_string(), b"shared".to_vec()).unwrap();
        let asset_trash = save_note_image(vault_str.clone(), "trash.png".to_string(), b"trash".to_vec()).unwrap();

        let make_payload = |id: &str, path: Option<String>, trashed: bool, images: Vec<String>| SaveNotePayload {
            id: Some(id.to_string()),
            revision: None,
            path,
            title: id.to_string(),
            content: String::new(),
            color: "default".to_string(),
            pinned: false,
            archived: false,
            trashed,
            is_checklist: false,
            labels: vec![],
            reminder: None,
            images,
            order: None,
            created_at: None,
        };

        let note1 = save_note(
            vault_str.clone(),
            make_payload(
                "n1",
                None,
                false,
                vec![
                    asset_only.clone(),
                    asset_shared.clone(),
                    external_file.to_string_lossy().into_owned(),
                ],
            ),
        )
        .unwrap();
        let note2 = save_note(
            vault_str.clone(),
            make_payload("n2", None, false, vec![asset_shared.clone()]),
        )
        .unwrap();
        let note3 = save_note(
            vault_str.clone(),
            make_payload("n3", None, true, vec![asset_trash.clone()]),
        )
        .unwrap();

        // Deleting the only projected image may be the first body edit. The
        // next save may be Undo, which writes the same file as a Markdown URL.
        let legacy = save_note_image(vault_str.clone(), "legacy.png".into(), vec![7]).unwrap();
        let before = save_note(vault_str.clone(), make_payload("old", None, false, vec![legacy.clone()])).unwrap();
        let path = before.path;
        save_note(vault_str.clone(), make_payload("old", Some(path.clone()), false, vec![])).unwrap();
        assert!(Path::new(&legacy).exists());
        let mut undo = make_payload("old", Some(path.clone()), false, vec![]);
        undo.content = format!("![]({})", Path::new(&legacy).strip_prefix(&vault_dir).unwrap().display());
        let after = save_note(vault_str.clone(), undo).unwrap();
        assert!(after.images.is_empty() && !fs::read_to_string(path).unwrap().contains("images:"));
        assert_eq!(fs::read(legacy).unwrap(), vec![7]);

        // A partial scan is never enough evidence to remove a file.
        let unreadable = vault_dir.join("broken.md");
        fs::write(&unreadable, [255]).unwrap();
        let orphan = save_note_image(vault_str.clone(), "orphan.png".into(), vec![1]).unwrap();
        cleanup_unused_assets(&vault_dir, std::slice::from_ref(&orphan));
        assert!(Path::new(&orphan).exists());
        fs::remove_file(unreadable).unwrap();
        cleanup_unused_assets(&vault_dir, std::slice::from_ref(&orphan));
        assert!(!Path::new(&orphan).exists());

        // Removing asset_only & external_file from note1 deletes only asset_only
        save_note(
            vault_str.clone(),
            make_payload("n1", Some(note1.path.clone()), false, vec![asset_shared.clone()]),
        )
        .unwrap();
        assert!(!Path::new(&asset_only).exists());
        assert!(Path::new(&asset_shared).exists());
        assert!(external_file.exists());

        let remove = |path: &str| {
            let path = PathBuf::from(path);
            let mut note = parse_note_markdown(&path, &fs::read_to_string(&path).unwrap());
            note.trashed = true;
            let text = serialize_note_markdown(&note);
            fs::write(&path, &text).unwrap();
            delete_confirmed(&vault_dir, vec![VersionedPath { path, revision: digest(text) }], None).unwrap();
        };
        // Deleting note1 forever keeps asset_shared because note2 still references it
        remove(&note1.path);
        assert!(Path::new(&asset_shared).exists());

        // Deleting note2 forever cleans up asset_shared
        remove(&note2.path);
        assert!(!Path::new(&asset_shared).exists());

        // Emptying trash cleans up asset_trash
        remove(&note3.path);
        assert!(!Path::new(&asset_trash).exists());

        let _ = fs::remove_dir_all(&root);
    }
}
