use super::Document;
use std::collections::{BTreeMap, BTreeSet};

fn choose<T: Eq + Clone>(base: &T, local: &T, remote: &T) -> Option<T> {
    if local == remote || remote == base {
        Some(local.clone())
    } else if local == base {
        Some(remote.clone())
    } else {
        None
    }
}

// Keep order from the changed side, and independent additions from both sides.
fn labels(base: &str, local: &str, remote: &str) -> Option<String> {
    let parse = |s| serde_json::from_str::<Vec<String>>(s).ok();
    let (base, local, remote) = (parse(base)?, parse(local)?, parse(remote)?);
    let mut result = Vec::new();
    for name in remote.iter().chain(&local) {
        if (!base.contains(name) || local.contains(name) && remote.contains(name)) && !result.contains(name) {
            result.push(name.clone());
        }
    }
    serde_json::to_string_pretty(&result).ok()
}

pub fn split(text: &str) -> Option<(&str, &str)> {
    text.strip_prefix("---\n")?.split_once("\n---\n")
}

fn body(base: &str, local: &str, remote: &str) -> Option<String> {
    if let Some(single) = choose(&base, &local, &remote) {
        return Some(single.to_owned());
    }
    if [base, local, remote]
        .iter()
        .any(|s| s.len() > 512 * 1024 || s.lines().count() > 2048)
    {
        return None;
    }
    diffy::merge(base, local, remote).ok()
}

fn fields(header: &str) -> Option<BTreeMap<&str, &str>> {
    let mut map = BTreeMap::new();
    for line in header.lines() {
        let (key, value) = line.split_once(": ")?;
        if key.trim() != key || map.insert(key, value).is_some() {
            return None;
        }
    }
    Some(map)
}

fn markdown(base: &str, local: &str, remote: &str) -> Option<String> {
    let Some((b, bt)) = split(base) else {
        if split(local).is_some() || split(remote).is_some() {
            return None;
        }
        return body(base, local, remote);
    };
    let (l, lt) = split(local)?;
    let (r, rt) = split(remote)?;
    let (before, left, right) = (fields(b)?, fields(l)?, fields(r)?);
    let mut seen = BTreeSet::new();
    let mut text = String::from("---\n");
    for line in r.lines().chain(l.lines()) {
        let key = line.split_once(':')?.0;
        if !seen.insert(key) {
            continue;
        }
        let (a, x, y) = (before.get(key), left.get(key), right.get(key));
        if let Some(v) = choose(&a, &x, &y) {
            if let Some(value) = v {
                text.push_str(&format!("{key}: {value}\n"));
            }
        } else if key == "updatedAt" || key == "updated_at" {
            let latest = x?.parse::<u64>().ok()?.max(y?.parse().ok()?);
            text.push_str(&format!("{key}: {latest}\n"));
        } else {
            return None;
        }
    }
    text.push_str("---\n");
    text.push_str(&body(bt, lt, rt)?);
    Some(text)
}

pub fn merge(base: Option<&Document>, local: &Document, remote: &Document) -> Option<Document> {
    if local.is_labels() {
        let text = labels(base.map_or("[]", |d| &d.text), &local.text, &remote.text)?;
        return Some(Document {
            text,
            ..remote.clone()
        });
    }
    let base = base?;
    let path = choose(&base.path, &local.path, &remote.path)?;
    let text = markdown(&base.text, &local.text, &remote.text)?;
    let mut assets = BTreeMap::new();
    for name in local.assets.keys().chain(remote.assets.keys()) {
        if let Some(hash) = choose(
            &base.assets.get(name),
            &local.assets.get(name),
            &remote.assets.get(name),
        )? {
            assets.insert(name.clone(), hash.clone());
        }
    }
    Some(Document { path, text, assets })
}
