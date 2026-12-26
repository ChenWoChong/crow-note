use std::cmp::Ordering;
use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::models::{Note, NoteWorkspace, SaveNotePayload};
use crate::sync::{digest, Store};

pub(crate) mod replica;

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
const LABELS_FILE: &str = "labels.json";
const ASSETS_DIR: &str = "assets";
const MARKDOWN_EXTS: &[&str] = &["md", "markdown", "mdown", "mkd", "mdx"];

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

fn yaml_escape(value: &str) -> String {
    let escaped = value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n");
    format!("\"{escaped}\"")
}

fn yaml_unescape(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() >= 2 {
        let inner = &trimmed[1..trimmed.len() - 1];
        let mut out = String::with_capacity(inner.len());
        let mut chars = inner.chars();
        while let Some(ch) = chars.next() {
            if ch == '\\' {
                match chars.next() {
                    Some('n') => out.push('\n'),
                    Some('"') => out.push('"'),
                    Some('\\') => out.push('\\'),
                    Some(other) => {
                        out.push('\\');
                        out.push(other);
                    }
                    None => out.push('\\'),
                }
            } else {
                out.push(ch);
            }
        }
        out
    } else if trimmed.starts_with('\'') && trimmed.ends_with('\'') && trimmed.len() >= 2 {
        trimmed[1..trimmed.len() - 1].replace("''", "'")
    } else {
        trimmed.to_string()
    }
}

fn parse_inline_list(raw: &str) -> Vec<String> {
    let trimmed = raw.trim();
    if !(trimmed.starts_with('[') && trimmed.ends_with(']')) {
        return Vec::new();
    }
    let inner = trimmed[1..trimmed.len() - 1].trim();
    if inner.is_empty() {
        return Vec::new();
    }

    let mut items = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut quote_char = '"';
    let mut escaped = false;

    for ch in inner.chars() {
        if escaped {
            current.push('\\');
            current.push(ch);
            escaped = false;
            continue;
        }
        if ch == '\\' && in_quotes {
            escaped = true;
            continue;
        }
        if (ch == '"' || ch == '\'') && (!in_quotes || ch == quote_char) {
            in_quotes = !in_quotes;
            quote_char = ch;
            current.push(ch);
            continue;
        }
        if ch == ',' && !in_quotes {
            let val = yaml_unescape(&current);
            if !val.is_empty() {
                items.push(val);
            }
            current.clear();
            continue;
        }
        current.push(ch);
    }

    let tail = yaml_unescape(&current);
    if !tail.is_empty() {
        items.push(tail);
    }

    items
}

pub fn serialize_note_markdown(note: &Note) -> String {
    let mut out = String::from("---\n");
    out.push_str(&format!("id: {}\n", yaml_escape(&note.id)));
    out.push_str(&format!("title: {}\n", yaml_escape(&note.title)));
    out.push_str(&format!("color: {}\n", yaml_escape(&note.color)));
    out.push_str(&format!("pinned: {}\n", note.pinned));
    out.push_str(&format!("archived: {}\n", note.archived));
    out.push_str(&format!("trashed: {}\n", note.trashed));
    out.push_str(&format!("isChecklist: {}\n", note.is_checklist));

    let labels_serialized: Vec<String> = note.labels.iter().map(|l| yaml_escape(l)).collect();
    out.push_str(&format!("labels: [{}]\n", labels_serialized.join(", ")));

    if let Some(reminder) = &note.reminder {
        if !reminder.trim().is_empty() {
            out.push_str(&format!("reminder: {}\n", yaml_escape(reminder)));
        }
    }

    if !note.images.is_empty() {
        let images_serialized: Vec<String> = note.images.iter().map(|i| yaml_escape(i)).collect();
        out.push_str(&format!("images: [{}]\n", images_serialized.join(", ")));
    }

    if let Some(order) = note.order {
        out.push_str(&format!("order: {order}\n"));
    }

    out.push_str(&format!("createdAt: {}\n", note.created_at));
    out.push_str(&format!("updatedAt: {}\n", note.updated_at));
    out.push_str("---\n");
    if !note.content.is_empty() {
        out.push_str(&note.content);
        if !note.content.ends_with('\n') {
            out.push('\n');
        }
    }
    out
}

pub fn parse_note_markdown(path: &Path, raw: &str) -> Note {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("note.md")
        .to_string();
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("note")
        .to_string();

    let fallback_time = modified_millis(path);
    let mut note = Note {
        id: stem.clone(),
        revision: Some(digest(raw)),
        path: path.to_string_lossy().into_owned(),
        file_name,
        title: String::new(),
        content: raw.to_string(),
        color: "default".to_string(),
        pinned: false,
        archived: false,
        trashed: false,
        is_checklist: false,
        labels: Vec::new(),
        reminder: None,
        images: Vec::new(),
        order: None,
        created_at: fallback_time,
        updated_at: fallback_time,
    };

    let normalized = raw.replace("\r\n", "\n");
    if let Some(after_start) = normalized.strip_prefix("---\n") {
        if let Some(end_idx) = after_start.find("\n---\n") {
            let frontmatter = &after_start[..end_idx];
            let body = &after_start[end_idx + 5..];
            parse_frontmatter_lines(frontmatter, &mut note);
            note.content = body.trim_end_matches('\n').to_string();
            return note;
        } else if let Some(frontmatter) = after_start.strip_suffix("\n---") {
            parse_frontmatter_lines(frontmatter, &mut note);
            note.content = String::new();
            return note;
        }
    }

    // Plain markdown without frontmatter: infer title from first heading if present
    let mut lines = normalized.lines();
    if let Some(first_line) = lines.next() {
        if let Some(heading) = first_line.strip_prefix("# ") {
            note.title = heading.trim().to_string();
            note.content = lines.collect::<Vec<_>>().join("\n").trim_start_matches('\n').to_string();
        }
    }
    note
}

fn parse_frontmatter_lines(frontmatter: &str, note: &mut Note) {
    for line in frontmatter.lines() {
        let Some((key, val)) = line.split_once(':') else {
            continue;
        };
        let key = key.trim();
        let val = val.trim();
        match key {
            "id" => {
                let parsed = yaml_unescape(val);
                if !parsed.is_empty() {
                    note.id = parsed;
                }
            }
            "title" => note.title = yaml_unescape(val),
            "color" => {
                let c = yaml_unescape(val);
                if !c.is_empty() {
                    note.color = c;
                }
            }
            "pinned" => note.pinned = val == "true",
            "archived" => note.archived = val == "true",
            "trashed" => note.trashed = val == "true",
            "isChecklist" | "is_checklist" => note.is_checklist = val == "true",
            "labels" => note.labels = parse_inline_list(val),
            "reminder" => {
                let r = yaml_unescape(val);
                note.reminder = if r.is_empty() { None } else { Some(r) };
            }
            "images" => {
                note.images = parse_inline_list(val);
                #[cfg(target_os = "ios")]
                ios_assets::resolve(Path::new(&note.path), &mut note.images);
            }
            "order" => {
                if let Ok(ord) = val.parse::<i64>() {
                    note.order = Some(ord);
                }
            }
            "createdAt" | "created_at" => {
                if let Ok(ts) = val.parse::<u64>() {
                    note.created_at = ts;
                }
            }
            "updatedAt" | "updated_at" => {
                if let Ok(ts) = val.parse::<u64>() {
                    note.updated_at = ts;
                }
            }
            _ => {}
        }
    }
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

fn read_labels_file(vault_dir: &Path) -> Vec<String> {
    let path = vault_dir.join(META_DIR).join(LABELS_FILE);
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
    let path = meta_dir.join(LABELS_FILE);
    let json = serde_json::to_string_pretty(labels)
        .map_err(|e| format!("序列化标签失败: {e}"))?;
    atomic_write(&path, json.as_bytes()).map_err(|e| format!("保存标签配置失败: {e}"))
}

fn collect_markdown_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) -> io::Result<()> {
    if depth > 6 {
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
        if name.starts_with('.') || name == "node_modules" || name == "target" {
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

fn load_all_notes(vault_dir: &Path) -> Vec<Note> {
    let mut files = Vec::new();
    let _ = collect_markdown_files(vault_dir, 0, &mut files);

    let mut notes = Vec::new();
    for path in files {
        if let Ok(raw) = fs::read_to_string(&path) {
            notes.push(parse_note_markdown(&path, &raw));
        }
    }

    notes.sort_by(|a, b| match (a.pinned, b.pinned) {
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        _ => {
            let ord_a = a.order.unwrap_or(-(a.updated_at as i64));
            let ord_b = b.order.unwrap_or(-(b.updated_at as i64));
            ord_a.cmp(&ord_b).then_with(|| b.updated_at.cmp(&a.updated_at))
        }
    });

    notes
}

fn merged_labels(vault_dir: &Path, notes: &[Note]) -> Vec<String> {
    let mut ordered = read_labels_file(vault_dir);
    let mut seen: BTreeSet<String> = ordered.iter().cloned().collect();

    for note in notes {
        for label in &note.labels {
            let trimmed = label.trim();
            if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                ordered.push(trimmed.to_string());
            }
        }
    }
    ordered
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
    let vault_dir = PathBuf::from(&vault_path);
    if !vault_dir.is_dir() {
        return Err(format!("笔记库目录不存在: {vault_path}"));
    }

    let notes = load_all_notes(&vault_dir);
    let labels = merged_labels(&vault_dir, &notes);

    Ok(NoteWorkspace {
        vault_path,
        labels,
        notes,
    })
}

fn cleanup_unused_assets(vault_dir: &Path, candidate_paths: &[String]) {
    if candidate_paths.is_empty() {
        return;
    }
    let assets_dir = vault_dir.join(META_DIR).join(ASSETS_DIR);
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
        let Ok(links) = replica::linked_assets(&note.content) else { return };
        let images = note.images.iter().map(|image| vault_dir.join(image));
        for path in images.chain(links.iter().map(|name| assets_dir.join(name))) {
            if let Ok(canon) = path.canonicalize() {
                referenced.insert(canon);
            }
        }
    }

    for candidate in candidate_paths {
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

#[tauri::command]
pub fn save_note(vault_path: String, payload: SaveNotePayload) -> Result<Note, String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let vault_dir = PathBuf::from(&vault_path);
    if !vault_dir.is_dir() {
        return Err(format!("笔记库目录不存在: {vault_path}"));
    }

    let now = now_millis();
    let target_path = if let Some(existing_path) = payload.path.as_ref().filter(|p| !p.is_empty()) {
        PathBuf::from(existing_path)
    } else {
        let base_slug = sanitize_slug(if payload.title.trim().is_empty() {
            payload.content.lines().next().unwrap_or("note")
        } else {
            &payload.title
        });
        let mut candidate = vault_dir.join(format!("{base_slug}.md"));
        let mut index = 2usize;
        while candidate.exists() {
            candidate = vault_dir.join(format!("{base_slug}-{index}.md"));
            index += 1;
        }
        candidate
    };

    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("无法创建目录 {}: {e}", parent.display()))?;
    }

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

    let previous_images = if payload.path.as_ref().is_some_and(|p| !p.is_empty()) {
        let raw = fs::read_to_string(&target_path).map_err(|_| "原笔记已移走或无法读取，请刷新")?;
        let previous = parse_note_markdown(&target_path, &raw);
        if payload.revision.is_some() && payload.revision != previous.revision {
            return Err("笔记已在其他位置修改，请刷新后核对原文".into());
        }
        previous.images
    } else {
        Vec::new()
    };

    let serialized = serialize_note_markdown(&note);
    note.revision = Some(digest(&serialized));
    atomic_write(&target_path, serialized.as_bytes())
        .map_err(|e| format!("写入笔记失败 {}: {e}", target_path.display()))?;

    let removed_images: Vec<String> = previous_images
        .into_iter()
        .filter(|img| !note.images.contains(img))
        .collect();
    if !removed_images.is_empty() {
        cleanup_unused_assets(&vault_dir, &removed_images);
    }

    Ok(note)
}

#[derive(serde::Deserialize)]
pub struct DeleteTarget {
    path: PathBuf,
    revision: String,
}

fn delete_confirmed(root: &Path, targets: Vec<DeleteTarget>, store: Option<&Store>) -> Result<(), String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let vault = root.canonicalize().map_err(|e| e.to_string())?;
    let mut images = Vec::new();
    for target in targets {
        let path = target.path;
        if path.is_symlink() || !is_markdown_file(&path)
            || !path.canonicalize().map_err(|e| e.to_string())?.starts_with(&vault)
        {
            return Err("删除目标不在当前笔记库中".into());
        }
        let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let note = parse_note_markdown(&path, &raw);
        if !note.trashed || note.revision.as_deref() != Some(&target.revision) {
            return Err("回收站内容已变化，请刷新后再确认".into());
        }
        let remove = || fs::remove_file(&path);
        if let Some(store) = store {
            store.record_deletion(&digest(&note.id), remove).map_err(|e| e.to_string())?;
        } else {
            remove().map_err(|e| format!("永久删除失败: {e}"))?;
        }
        images.extend(note.images);
    }
    cleanup_unused_assets(root, &images);
    Ok(())
}

#[tauri::command]
pub fn delete_note_forever(app: AppHandle, vault_path: String, path: PathBuf, revision: String) -> Result<(), String> {
    empty_trash(app, vault_path, vec![DeleteTarget { path, revision }])
}

#[tauri::command]
pub fn empty_trash(app: AppHandle, vault_path: String, targets: Vec<DeleteTarget>) -> Result<(), String> {
    let root = Path::new(&vault_path);
    let store = crate::sync::existing_store(&app, root).map_err(|e| e.to_string())?;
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

#[tauri::command]
pub fn rename_label(
    vault_path: String,
    old_name: String,
    new_name: String,
) -> Result<NoteWorkspace, String> {
    let vault_dir = PathBuf::from(&vault_path);
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let trimmed_new = new_name.trim().to_string();
    if trimmed_new.is_empty() {
        return Err("标签名称不能为空".to_string());
    }

    let mut notes = load_all_notes(&vault_dir);
    for note in &mut notes {
        if note.labels.iter().any(|l| l == &old_name) {
            let mut next_labels = Vec::new();
            let mut seen = BTreeSet::new();
            for l in &note.labels {
                let mapped = if l == &old_name {
                    trimmed_new.clone()
                } else {
                    l.clone()
                };
                if seen.insert(mapped.clone()) {
                    next_labels.push(mapped);
                }
            }
            note.labels = next_labels;
            note.updated_at = now_millis();
            let serialized = serialize_note_markdown(note);
            atomic_write(Path::new(&note.path), serialized.as_bytes()).map_err(|e| format!("更新笔记标签失败: {e}"))?;
        }
    }

    let mut labels = read_labels_file(&vault_dir);
    let mut next_order = Vec::new();
    let mut seen = BTreeSet::new();
    for l in labels.drain(..) {
        let mapped = if l == old_name {
            trimmed_new.clone()
        } else {
            l
        };
        if seen.insert(mapped.clone()) {
            next_order.push(mapped);
        }
    }
    if seen.insert(trimmed_new.clone()) {
        next_order.push(trimmed_new);
    }
    write_labels_file(&vault_dir, &next_order)?;

    load_workspace(vault_path)
}

#[tauri::command]
pub fn delete_label(vault_path: String, name: String) -> Result<NoteWorkspace, String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    let vault_dir = PathBuf::from(&vault_path);
    let mut notes = load_all_notes(&vault_dir);
    for note in &mut notes {
        let prev_len = note.labels.len();
        note.labels.retain(|l| l != &name);
        if note.labels.len() != prev_len {
            note.updated_at = now_millis();
            let serialized = serialize_note_markdown(note);
            atomic_write(Path::new(&note.path), serialized.as_bytes()).map_err(|e| format!("移除笔记标签失败: {e}"))?;
        }
    }

    let mut labels = read_labels_file(&vault_dir);
    labels.retain(|l| l != &name);
    write_labels_file(&vault_dir, &labels)?;

    load_workspace(vault_path)
}

#[tauri::command]
pub fn save_note_image(
    vault_path: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let vault_dir = PathBuf::from(&vault_path);
    let assets_dir = vault_dir.join(META_DIR).join(ASSETS_DIR);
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
    let target = assets_dir.join(format!("{stem}-{}.{ext}", now_millis()));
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
            let target = DeleteTarget { path: path.clone(), revision: digest(text) };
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
            delete_confirmed(&vault_dir, vec![DeleteTarget { path, revision: digest(text) }], None).unwrap();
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
