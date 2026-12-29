//! Reconcile immutable server versions with local Markdown. Only explicit
//! permanent deletions can produce a DELETE. Missing files are never deletes.
mod commands;
mod merge;
mod objects;
mod relay;
mod remote;
mod storage;

use crate::commands::vault::{
    digest,
    replica::{self, is_hash, Document, Local},
    sync_store::Store,
    VaultResult as Result,
};
pub use commands::*;
use remote::{Backend, Change, Remote};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

#[derive(Default, Debug, Serialize)]
pub struct Report {
    pushed: usize,
    pulled: usize,
    copies: usize,
}

enum Scan {
    Poll,
    Full,
    Changed(Vec<std::path::PathBuf>),
}

struct Engine<'a> {
    root: &'a Path,
    store: &'a Store,
    remote: &'a mut dyn Backend,
}

impl Engine<'_> {
    fn run(&mut self, scan: Scan) -> Result<Report> {
        let mut report = Report::default();
        let mut cursor = self.store.cursor()?;
        // Include the last cursor in the first page. If there is no head
        // at or beyond it, the service has lost previously confirmed data.
        let mut after = (cursor - 1).max(0);
        let mut files = None;
        // A push may have already acknowledged a higher sequence for one
        // item. Only a complete, ordered pull is allowed to advance the cursor.
        loop {
            let page = self.remote.changes(after)?.checked(after)?;
            if after < cursor && page.changes.is_empty() {
                return Err("云端进度已回退，请检查服务和本机文件后重新连接".into());
            }
            for change in page.changes {
                if change.seq == cursor {
                    continue;
                }
                self.pull(&change, &mut files, &mut report)?;
                cursor = change.seq;
                self.store.advance(cursor)?;
            }
            if !page.more {
                break;
            }
            after = cursor;
        }
        if files.is_none() && matches!(scan, Scan::Poll) {
            return Ok(report);
        }
        let deletions = self.store.deletions()?;
        let files = match (files, scan) {
            (Some(files), _) if report.pulled == 0 => files,
            (None, Scan::Changed(paths)) if cursor > 0 && deletions.is_empty() => {
                self.changed_files(paths)?
            }
            _ => replica::scan(self.root)?,
        };
        let mut writes = Vec::new();
        for id in deletions {
            if files.contains_key(&id) {
                continue;
            }
            let entry = self.store.entry(&id)?;
            let change = self.remote.commit(&id, entry.seq, None)?;
            writes.push((change, None));
        }

        let mut uploaded = BTreeSet::new();
        for (id, local) in &files {
            let entry = self.store.entry(id)?;
            if entry.base.as_ref() == Some(&local.doc) {
                continue;
            }
            if entry.seq > 0 && entry.base.is_none() {
                // A device restored a stale file from a backup after deletion.
                replica::apply(self.root, Some(local), None, true)?;
                report.copies += 1;
                report.pulled += 1;
                continue;
            }
            let body = serde_json::to_string(&local.doc)?;
            if body.len() > 1 << 20 {
                return Err(format!("{} 超出单篇 1 MiB 的同步限制", local.doc.path).into());
            }
            for (name, hash) in &local.doc.assets {
                if uploaded.insert(hash) {
                    self.remote
                        .upload_asset(hash, &|| replica::asset(self.root, name))?;
                }
            }
            replica::stage(self.root, local, || self.store.stage(id, &digest(&body)))?;
            let change = self.remote.commit(id, entry.seq, Some(&body))?;
            writes.push((change, Some(body)));
        }
        if !writes.is_empty() {
            let head = self.remote.finish()?;
            self.store.confirm(
                writes
                    .iter()
                    .map(|(c, body)| (c.id.as_str(), c.seq, body.as_deref())),
                head,
            )?;
            report.pushed = writes.len();
        }
        Ok(report)
    }

    // A change hint may race a rename, deletion or a new document with a
    // duplicate ID. Only narrow the scan for known, unchanged identities.
    fn changed_files(&self, paths: Vec<std::path::PathBuf>) -> Result<BTreeMap<String, Local>> {
        if !paths.is_empty() {
            if let Ok(files) = replica::scan_paths(self.root, paths) {
                for (id, local) in &files {
                    let known = self.store.entry(id)?;
                    if !known.base.is_some_and(|base| base.path == local.doc.path) {
                        return replica::scan(self.root);
                    }
                }
                return Ok(files);
            }
        }
        replica::scan(self.root)
    }

    fn pull(
        &self,
        change: &Change,
        files: &mut Option<BTreeMap<String, Local>>,
        report: &mut Report,
    ) -> Result<()> {
        let id = &change.id;
        let entry = self.store.entry(id)?;
        if entry.seq >= change.seq {
            return Ok(());
        }
        // Our own Worker writes also wake the listener. Defer the expensive
        // Markdown and asset scan until the first unacknowledged change.
        let local = match files {
            Some(known) => known,
            None => files.insert(replica::scan(self.root)?),
        }
        .get(id);
        let remote = change
            .hash
            .as_deref()
            .map(|hash| self.remote.document(change.seq, hash))
            .transpose()?;
        if let Some(doc) = &remote {
            replica::validate(self.root, id, doc)?
        }
        let body = remote.as_ref().map(serde_json::to_string).transpose()?;
        // The PUT succeeded but its reply was lost. Adopt only the baseline,
        // leaving a subsequent edit or deletion on this device intact.
        if change.hash.is_some() && entry.pending == change.hash {
            return self
                .store
                .acknowledge(id, change.seq, body.as_deref(), true);
        }
        let current = local.map(|l| &l.doc);
        if current != remote.as_ref() {
            let base = entry.base.as_ref();
            let edited = current.filter(|mine| Some(*mine) != base);
            let merged = edited
                .zip(remote.as_ref())
                .and_then(|(mine, theirs)| merge::merge(base, mine, theirs));
            let conflict = edited.is_some() && merged.is_none();
            let mut next = merged.or(remote);
            if let Some(doc) = &mut next {
                replica::validate(self.root, id, doc)?;
                self.fetch_assets(doc)?;
                if local.is_none() {
                    replica::avoid_collision(self.root, doc, id)?
                }
            }
            if next.as_ref() != current {
                replica::apply(self.root, local, next.as_ref(), conflict)?;
                report.pulled += 1;
                report.copies += usize::from(conflict);
            }
        }
        self.store
            .acknowledge(id, change.seq, body.as_deref(), false)
    }

    fn fetch_assets(&self, doc: &Document) -> Result<()> {
        for (name, hash) in &doc.assets {
            let path = replica::asset_path(self.root, name)?;
            if path.try_exists()? {
                if digest(replica::asset(self.root, name)?) != *hash {
                    return Err(format!("附件与本机同名文件内容不同：{name}").into());
                }
            } else {
                let bytes = self.remote.asset(hash)?;
                replica::install_asset(self.root, name, hash, &bytes)?;
            }
        }
        Ok(())
    }

    fn restore(&self, seq: i64, hash: &str) -> Result<String> {
        let doc = self.remote.document(seq, hash)?;
        replica::validate_snapshot(self.root, &doc)?;
        self.fetch_assets(&doc)?;
        replica::restore(self.root, &doc)
    }
}

#[cfg(test)]
mod tests;
