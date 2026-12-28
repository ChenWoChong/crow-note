use super::{digest, modified_millis};
use crate::models::Note;
use std::path::Path;

// Read the URL and the text after a Markdown link's closing parenthesis.
// The sync scanner and the file-name preview must agree about where it ends.
pub(super) fn inline_destination(rest: &str) -> Option<(&str, &str)> {
    let rest = rest.trim_start();
    let (url, suffix) = if let Some(angle) = rest.strip_prefix('<') {
        angle.split_once('>')?
    } else {
        let mut depth = 0;
        let end = rest.find(|ch: char| {
            match ch {
                '(' => depth += 1,
                ')' if depth == 0 => return true,
                ')' => depth -= 1,
                _ => return ch.is_whitespace(),
            }
            false
        })?;
        rest.split_at(end)
    };
    let suffix = suffix.trim_start();
    if let Some(after) = suffix.strip_prefix(')') {
        return Some((url, after));
    }
    // A title can contain ')' and escaped quotes.
    let closing = match suffix.as_bytes().first()? {
        b'(' => ')',
        b'"' => '"',
        b'\'' => '\'',
        _ => return None,
    };
    let mut escaped = false;
    for (i, ch) in suffix.char_indices().skip(1) {
        if !escaped && ch == closing {
            return Some((url, suffix[i + 1..].trim_start().strip_prefix(')')?));
        }
        escaped = !escaped && ch == '\\';
    }
    None
}

// Return slices of the original bytes. The editor alone trims body newlines.
pub(crate) fn split_frontmatter(text: &str) -> Option<(&str, &str)> {
    let rest = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))?;
    rest.match_indices("\n---").find_map(|(index, marker)| {
        let tail = &rest[index + marker.len()..];
        let body = if tail.is_empty() {
            tail
        } else {
            tail.strip_prefix('\n')
                .or_else(|| tail.strip_prefix("\r\n"))?
        };
        Some((rest[..index].trim_end_matches('\r'), body))
    })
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
    let Some(inner) = raw
        .trim()
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
    else {
        return Vec::new();
    };
    let mut quote = None;
    let mut escaped = false;
    inner
        .split(|ch| {
            if escaped {
                escaped = false;
            } else if ch == '\\' && quote.is_some() {
                escaped = true;
            } else if quote == Some(ch) {
                quote = None;
            } else if quote.is_none() {
                if ch == ',' {
                    return true;
                }
                if matches!(ch, '"' | '\'') {
                    quote = Some(ch);
                }
            }
            false
        })
        .map(yaml_unescape)
        .filter(|item| !item.is_empty())
        .collect()
}

pub(super) fn yaml_list(values: &[String]) -> String {
    let items = values
        .iter()
        .map(|value| yaml_escape(value))
        .collect::<Vec<_>>();
    format!("[{}]", items.join(", "))
}

pub(super) fn serialize_note_markdown(note: &Note) -> String {
    let mut out = String::from("---\n");
    out.push_str(&format!("id: {}\n", yaml_escape(&note.id)));
    out.push_str(&format!("title: {}\n", yaml_escape(&note.title)));
    out.push_str(&format!("color: {}\n", yaml_escape(&note.color)));
    out.push_str(&format!("pinned: {}\n", note.pinned));
    out.push_str(&format!("archived: {}\n", note.archived));
    out.push_str(&format!("trashed: {}\n", note.trashed));
    out.push_str(&format!("isChecklist: {}\n", note.is_checklist));

    out.push_str(&format!("labels: {}\n", yaml_list(&note.labels)));

    if let Some(reminder) = &note.reminder {
        if !reminder.trim().is_empty() {
            out.push_str(&format!("reminder: {}\n", yaml_escape(reminder)));
        }
    }

    if !note.images.is_empty() {
        out.push_str(&format!("images: {}\n", yaml_list(&note.images)));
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

pub(crate) fn parse_note_markdown(path: &Path, raw: &str) -> Note {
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
        id: stem,
        revision: Some(digest(raw)),
        path: path.to_string_lossy().into_owned(),
        file_name,
        title: String::new(),
        content: String::new(),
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

    if let Some((header, body)) = split_frontmatter(raw) {
        parse_frontmatter_lines(header, &mut note);
        note.content = body.replace("\r\n", "\n");
        note.content
            .truncate(note.content.trim_end_matches('\n').len());
        #[cfg(target_os = "ios")]
        super::ios_assets::resolve(path, &mut note.images);
    } else {
        let mut lines = raw.lines();
        if let Some(heading) = lines.next().and_then(|line| line.strip_prefix("# ")) {
            note.title = heading.trim().to_string();
            note.content = lines
                .collect::<Vec<_>>()
                .join("\n")
                .trim_start_matches('\n')
                .to_owned();
        } else {
            note.content = raw.to_owned();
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
            "images" => note.images = parse_inline_list(val),
            "order" => note.order = val.parse().ok().or(note.order),
            "createdAt" | "created_at" => note.created_at = val.parse().unwrap_or(note.created_at),
            "updatedAt" | "updated_at" => note.updated_at = val.parse().unwrap_or(note.updated_at),
            _ => {}
        }
    }
}
