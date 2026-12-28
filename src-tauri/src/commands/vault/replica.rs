//! The sync engine deals only in portable documents. All paths crossing
//! the network are relative, and only managed attachments can leave the vault.
use super::{
    atomic_write, collect_markdown_files, digest, is_markdown_file,
    markdown::{inline_destination, yaml_list},
    parse_note_markdown, split_frontmatter, ASSETS_DIR, LABELS_PATH, WRITES,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Document {
    pub path: String,
    pub text: String,
    pub assets: BTreeMap<String, String>,
}

impl Document {
    pub(crate) fn is_labels(&self) -> bool {
        self.path == LABELS_PATH
    }
}

pub struct Local {
    pub doc: Document,
    revision: String,
}

pub(crate) fn is_hash(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit())
}

fn asset_name(path: &str) -> Option<&str> {
    path.strip_prefix(ASSETS_DIR)?.strip_prefix('/')
}

fn safe_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\', ':', '\0'])
}

// Never follow a remote path through a local symlink, including a symlinked
// .crow-note or assets directory.
fn checked_path(root: &Path, relative: &str) -> Result<PathBuf> {
    let mut path = root.to_owned();
    for part in relative.split('/') {
        path.push(part);
        if path.is_symlink() {
            return Err(format!("同步路径包含符号链接：{relative}").into());
        }
    }
    Ok(path)
}

fn note_path(root: &Path, relative: &str) -> Result<PathBuf> {
    if relative != LABELS_PATH
        && (!is_markdown_file(Path::new(relative))
            || relative.split('/').count() > 7
            || relative
                .split('/')
                .any(|s| !safe_name(s) || matches!(s, "node_modules" | "target")))
    {
        return Err(format!("无效的同步路径：{relative}").into());
    }
    checked_path(root, relative)
}

pub fn asset_path(root: &Path, name: &str) -> Result<PathBuf> {
    if !safe_name(name) {
        return Err("附件路径无效".into());
    }
    checked_path(root, &format!("{ASSETS_DIR}/{name}"))
}

pub fn asset(root: &Path, name: &str) -> Result<Vec<u8>> {
    let path = asset_path(root, name)?;
    if path.metadata()?.len() > 16 << 20 {
        return Err(format!("附件超过 16 MiB：{name}").into());
    }
    Ok(fs::read(path)?)
}

fn images(text: &str, paths: &[String]) -> Result<String> {
    if paths.is_empty() {
        return Ok(text.to_owned());
    }
    let (header, _) = split_frontmatter(text).ok_or("无法解析附件信息")?;
    let value = format!("images: {}", yaml_list(paths));
    let mut updated = String::with_capacity(header.len());
    for line in header.split_inclusive('\n') {
        if line.split_once(':').is_some_and(|(key, _)| key.trim() == "images") {
            updated.push_str(&value);
            updated.push_str(&line[line.trim_end_matches(['\r', '\n']).len()..]);
        } else {
            updated.push_str(line);
        }
    }
    Ok(text.replacen(header, &updated, 1))
}

fn decoded_name(encoded: &str) -> Result<String> {
    if !safe_name(encoded) || encoded.contains(['#', '?', '\n', '\r']) {
        return Err("附件链接无效".into());
    }
    let decoded = tauri::Url::parse(&format!("file:///{encoded}"))?
        .to_file_path()
        .map_err(|_| "附件链接无效")?;
    let name = decoded.strip_prefix("/")?.to_str().ok_or("附件文件名无效")?;
    if !safe_name(name) {
        return Err("附件链接超出笔记库".into());
    }
    Ok(name.to_owned())
}

// The attachment picker emits relative Markdown URLs. Prose, absolute URLs
// and arbitrary files next to a note are not requests to upload a file.
fn linked_assets(content: &str) -> Result<BTreeSet<String>> {
    let mut names = BTreeSet::new();
    for rest in content.split("](").skip(1) {
        let Some((link, _)) = inline_destination(rest) else {
            continue;
        };
        let relative = link.trim_start_matches("../").trim_start_matches("./");
        let Some(encoded) = asset_name(relative) else {
            continue;
        };
        names.insert(decoded_name(encoded)?);
    }
    Ok(names)
}

// For deletion err on the side of keeping a file, even if a Markdown
// definition is unused. This does not change old sync manifests.
pub(super) fn protected_assets(content: &str) -> Result<BTreeSet<String>> {
    let mut names = linked_assets(content)?;
    for definition in content.split("]:").skip(1) {
        let rest = definition.trim_start();
        let url = match rest.strip_prefix('<') {
            Some(angle) => angle.split_once('>').map(|(link, _)| link),
            None => rest.split_whitespace().next(),
        };
        if let Some(link) = url {
            if let Some(name) = asset_name(link.trim_start_matches("../").trim_start_matches("./")) {
                names.insert(decoded_name(name)?);
            }
        }
    }
    Ok(names)
}

// Only confirmed trash can nominate an inline picture for cleanup. Be more
// conservative than the reference scan: skip ambiguous examples and require
// the exact relative path emitted by the picker for this note's directory.
pub(super) fn inline_pictures(root: &Path, path: &Path, content: &str) -> Vec<String> {
    if content.contains("<!--") || content.contains("<pre") {
        return Vec::new();
    }
    let Some(dir) = path.parent().and_then(|p| p.strip_prefix(root).ok()) else {
        return Vec::new();
    };
    let prefix = "../".repeat(dir.components().count());
    let mut pictures = Vec::new();
    let mut fence: Option<&str> = None;
    for line in content.lines() {
        let start = line.trim_start_matches([' ', '\t', '>']);
        if let Some(marker) = fence {
            if start.starts_with(marker) && start[marker.len()..].trim().is_empty() {
                fence = None;
            }
            continue;
        }
        if start.starts_with("```") || start.starts_with("~~~") {
            let first = start.as_bytes()[0];
            let len = start.bytes().take_while(|b| *b == first).count();
            fence = Some(&start[..len]);
            continue;
        }
        if line.starts_with("    ") || line.contains(['\t', '`', '\\', '<']) {
            continue;
        }
        for image in line.split("![").skip(1) {
            let Some((alt, rest)) = image.split_once("](") else { continue };
            if alt.contains(['[', ']']) {
                continue;
            }
            let Some(name) = inline_destination(rest)
                .and_then(|(url, _)| url.strip_prefix(&prefix))
                .and_then(asset_name)
            else {
                continue;
            };
            if let Ok(file) = decoded_name(name).and_then(|name| asset_path(root, &name)) {
                pictures.push(file.to_string_lossy().into_owned());
            }
        }
    }
    pictures
}

fn references(content: &str, images: &[String]) -> Result<BTreeSet<String>> {
    let mut names = linked_assets(content)?;
    for image in images {
        let name = asset_name(image)
            .filter(|s| safe_name(s))
            .ok_or("图片路径无效")?;
        names.insert(name.to_owned());
    }
    Ok(names)
}

pub fn scan(root: &Path) -> Result<BTreeMap<String, Local>> {
    let mut paths = Vec::new();
    collect_markdown_files(root, 0, &mut paths)?;
    let mut entries = BTreeMap::new();
    let labels = note_path(root, LABELS_PATH)?;
    if labels.try_exists()? {
        paths.push(labels)
    }
    for file in paths {
        let path = file
            .strip_prefix(root)?
            .to_str()
            .ok_or("文件名不是 UTF-8")?
            .to_owned();
        let raw = fs::read_to_string(note_path(root, &path)?)?;
        let revision;
        let (key, text, assets) = if path == LABELS_PATH {
            revision = digest(&raw);
            serde_json::from_str::<Vec<String>>(&raw)?;
            ("labels".to_owned(), raw, BTreeMap::new())
        } else {
            let note = parse_note_markdown(&file, &raw);
            revision = note.revision.ok_or("笔记缺少原文指纹")?;
            let mut portable = Vec::new();
            for image in &note.images {
                let relative = Path::new(image).strip_prefix(root).unwrap_or(Path::new(image));
                let name = relative
                    .to_str()
                    .and_then(asset_name)
                    .filter(|s| safe_name(s))
                    .ok_or_else(|| format!("请先将库外附件导入笔记库：{path}"))?;
                portable.push(format!("{ASSETS_DIR}/{name}"));
            }
            let text = images(&raw, &portable)?;
            let mut assets = BTreeMap::new();
            for name in references(&note.content, &portable)? {
                let bytes = asset(root, &name).map_err(|e| format!("{path} 附件 {name} 读取失败：{e}"))?;
                assets.insert(name, digest(&bytes));
            }
            (digest(&note.id), text, assets)
        };
        let doc = Document { path, text, assets };
        if let Some(other) = entries.insert(key, Local { doc, revision }) {
            return Err(format!("笔记 ID 重复，请先核对 {} 和 {}", other.doc.path, file.display()).into());
        }
    }
    Ok(entries)
}

pub fn validate(root: &Path, id: &str, doc: &Document) -> Result<()> {
    if doc.is_labels() {
        note_path(root, &doc.path)?;
        if id != "labels" || !doc.assets.is_empty() {
            return Err("标签记录无效".into());
        }
        serde_json::from_str::<Vec<String>>(&doc.text)?;
    } else if validate_snapshot(root, doc)? != id {
        return Err("云端笔记身份或附件清单无效".into());
    }
    Ok(())
}

// History has no expected id. Live synchronization additionally compares the key.
pub fn validate_snapshot(root: &Path, doc: &Document) -> Result<String> {
    if doc.is_labels() {
        return Err("不能将标签恢复为笔记".into());
    }
    let path = note_path(root, &doc.path)?;
    let note = parse_note_markdown(&path, &doc.text);
    if references(&note.content, &note.images)? != doc.assets.keys().cloned().collect()
        || doc.assets.values().any(|hash| !is_hash(hash))
    {
        return Err("云端笔记身份或附件清单无效".into());
    }
    Ok(digest(note.id))
}

pub fn install_asset(root: &Path, name: &str, hash: &str, bytes: &[u8]) -> Result<()> {
    let _guard = WRITES.lock().unwrap();
    let path = asset_path(root, name)?;
    if path.try_exists()? {
        if digest(fs::read(&path)?) != hash {
            return Err(format!("同名附件内容不同：{name}").into());
        }
        return Ok(());
    }
    fs::create_dir_all(path.parent().unwrap())?;
    atomic_write(&path, bytes)?;
    Ok(())
}

fn local_text(root: &Path, doc: &Document) -> Result<String> {
    if doc.is_labels() {
        return Ok(doc.text.clone());
    }
    let mut paths = parse_note_markdown(Path::new(&doc.path), &doc.text).images;
    for path in &mut paths {
        let name = asset_name(path).ok_or("无效的图片路径")?;
        if !doc.assets.contains_key(name) {
            return Err("图片不在附件清单中".into());
        }
        *path = asset_path(root, name)?.to_string_lossy().into_owned();
    }
    images(&doc.text, &paths)
}

pub fn verify(root: &Path, local: &Local) -> Result<PathBuf> {
    let path = note_path(root, &local.doc.path)?;
    if digest(fs::read(&path)?) != local.revision {
        return Err(format!("同步期间文件发生变化：{}", local.doc.path).into());
    }
    Ok(path)
}

fn sibling(root: &Path, doc: &Document, label: &str, id: Uuid) -> Result<String> {
    let path = note_path(root, &doc.path)?;
    let stem = path.file_stem().unwrap().to_string_lossy();
    let name = format!("{stem}（{label} {}）.md", &id.to_string()[..8]);
    let target = path.with_file_name(&name);
    let raw = local_text(root, doc)?;
    let text = if let Some((head, body)) = split_frontmatter(&raw) {
        let rest = head
            .lines()
            .filter(|s| !s.trim_start().starts_with("id:") && !s.trim_start().starts_with("trashed:"))
            .collect::<Vec<_>>()
            .join("\n");
        format!("---\nid: \"{id}\"\ntrashed: false\n{rest}\n---\n{body}")
    } else {
        format!("---\nid: \"{id}\"\n---\n{raw}")
    };
    if target.try_exists()? {
        if target.is_symlink() || fs::read_to_string(&target)? != text {
            return Err("副本文件已被修改".into());
        }
    } else {
        fs::create_dir_all(target.parent().unwrap())?;
        atomic_write(&target, text.as_bytes())?;
    }
    Ok(name)
}

pub fn restore(root: &Path, doc: &Document) -> Result<String> {
    let _guard = WRITES.lock().unwrap();
    sibling(root, doc, "历史版本", Uuid::new_v4())
}

// A conflict copy must reach disk before the original is replaced. Its stable
// name lets us resume an interrupted operation without making a second copy.
pub fn apply(root: &Path, previous: Option<&Local>, next: Option<&Document>, conflict: bool) -> Result<()> {
    let _guard = WRITES.lock().unwrap();
    let old = previous.map(|l| verify(root, l)).transpose()?;
    if conflict {
        let local = previous.ok_or("缺少冲突原件")?;
        let hash = Sha256::digest(serde_json::to_vec(&local.doc)?);
        let id = uuid::Builder::from_custom_bytes(hash[..16].try_into()?).into_uuid();
        sibling(root, &local.doc, "冲突副本", id)?;
    }
    if let Some(doc) = next {
        let path = note_path(root, &doc.path)?;
        if old.as_ref() != Some(&path) && path.try_exists()? {
            return Err(format!("同名文件已存在，已停止覆盖：{}", doc.path).into());
        }
        let text = local_text(root, doc)?;
        fs::create_dir_all(path.parent().unwrap())?;
        if let Some(old) = &old {
            if old != &path {
                fs::rename(old, &path)?
            }
        }
        atomic_write(&path, text.as_bytes())?;
    } else if let Some(old) = old {
        let folder = checked_path(root, ".crow-note/removed")?;
        fs::create_dir_all(&folder)?;
        fs::rename(old, folder.join(format!("{}.md", Uuid::new_v4())))?;
    }
    Ok(())
}

pub fn stage(root: &Path, local: &Local, persist: impl FnOnce() -> Result<()>) -> Result<()> {
    let _guard = WRITES.lock().unwrap();
    verify(root, local)?;
    persist()
}

pub fn avoid_collision(root: &Path, doc: &mut Document, id: &str) -> Result<()> {
    let path = note_path(root, &doc.path)?;
    if !path.try_exists()? || doc.is_labels() {
        return Ok(());
    }
    let stem = path.file_stem().unwrap().to_string_lossy();
    let new_path = path.with_file_name(format!("{stem}-{}.md", &id[..8]));
    doc.path = new_path.strip_prefix(root)?.to_string_lossy().into_owned();
    validate(root, id, doc)
}
