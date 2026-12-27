//! A single conditional create publishes a whole sync round. No lock files or
//! mutable "latest" pointer: a late writer cannot move the remote head backwards.
use super::{
    digest, is_hash,
    remote::{Backend, Change, Page, Signal, Version, PAGE_LIMIT},
    Document, Result,
};
use serde::{Deserialize, Serialize};
use std::{
    cell::OnceCell,
    collections::{BTreeMap, BTreeSet},
    ops::Bound::{Excluded, Unbounded},
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

const INDEX_LIMIT: u64 = 16 << 20;
// Reserve a range of opaque sequence numbers for each batch. A saved cursor also
// gives offline devices a starting point for finding the newest checkpoint.
const STRIDE: i64 = 1_000_000;
const MAX_GENERATION: i64 = 9_000_000_000;
const ROOT: &str = "crow-v1.json";

fn object_key(workspace: &str, kind: &str, value: impl std::fmt::Display) -> String {
    format!("crow-v1-{workspace}-{kind}-{value}")
}

#[derive(Serialize, Deserialize, PartialEq)]
struct Marker {
    hash: String,
    last: i64,
}

#[derive(Serialize, Deserialize)]
struct Revision {
    seq: i64,
    at: u64,
    path: String,
    hash: Option<String>,
    file: Option<String>,
    assets: Vec<String>,
}

#[derive(Default, Serialize, Deserialize)]
struct Index {
    generation: i64,
    items: BTreeMap<String, Vec<Revision>>,
    assets: BTreeMap<String, String>,
    previous: Option<String>,
}

impl Index {
    fn last(&self) -> i64 {
        self.items
            .values()
            .filter_map(|r| r.last())
            .map(|r| r.seq)
            .max()
            .unwrap_or_default()
    }

    fn blobs(&self) -> BTreeSet<&str> {
        self.items
            .values()
            .flatten()
            .filter_map(|r| r.file.as_deref())
            .chain(self.assets.values().map(String::as_str))
            .collect()
    }

    fn validate(&self, generation: i64) -> Result<()> {
        let mut sequences = BTreeSet::new();
        if self.generation != generation
            || self.last() / STRIDE != generation
            || self.items.is_empty()
            || self.previous.as_deref().is_some_and(|s| !is_hash(s))
            || self.assets.keys().any(|h| !is_hash(h))
            || self.blobs().iter().any(|f| Uuid::try_parse(f).is_err())
        {
            return Err("云端索引格式错误".into());
        }
        for (id, revisions) in &self.items {
            if (id != "labels" && !is_hash(id)) || revisions.is_empty() || revisions.len() > 20 {
                return Err("云端版本清单无效".into());
            }
            let mut last = 0;
            for r in revisions {
                if r.seq <= last
                    || r.seq / STRIDE > generation
                    || !sequences.insert(r.seq)
                    || r.file.is_some() != r.hash.is_some()
                    || r.hash.as_deref().is_some_and(|h| !is_hash(h))
                    || (r.hash.is_none() && (revisions.len() != 1 || id == "labels"))
                    || r.assets.iter().any(|h| !self.assets.contains_key(h))
                {
                    return Err("云端版本或附件索引无效".into());
                }
                last = r.seq;
            }
        }
        Ok(())
    }
}

// Keys are relative to one private prefix. Missing keys are distinct from
// errors. A failed conditional create must never replace an existing object.
pub trait ObjectStore: Send {
    fn get(&self, key: &str, limit: u64) -> Result<Option<Vec<u8>>>;
    fn exists(&self, key: &str) -> Result<bool>;
    fn create(&self, key: &str, bytes: &[u8]) -> Result<bool>;
    fn remove(&self, key: &str) -> Result<()>;

    // A store with notifications may wait for a missing key and announce a
    // successful publication. The commit marker remains authoritative.
    fn wait(&self, _key: &str) -> Result<Signal> {
        Ok(Signal::Idle)
    }

    fn published(&self, _key: &str) {}

    fn check_overwrite_policy(&self) -> Result<()> {
        Ok(())
    }

    fn probe(&self) -> Result<()> {
        let key = format!("crow-probe-{}", Uuid::new_v4());
        if !self.create(&key, b"one")? {
            return Err("无法创建测试对象".into());
        }
        let check = (|| -> Result<()> {
            if !self.exists(&key)?
                || self.create(&key, b"two")?
                || self.get(&key, 16)?.as_deref() != Some(b"one")
            {
                return Err(
                    "目标未通过禁止覆盖检查，已停止同步。OSS、COS、OBS 请使用从未开启版本控制的桶"
                        .into(),
                );
            }
            Ok(())
        })();
        self.remove(&key)?;
        check?;
        if self.exists(&key)? {
            return Err("云端未能删除测试对象".into());
        }
        Ok(())
    }
}

pub struct Objects {
    bucket: Box<dyn ObjectStore>,
    workspace: String,
    index: Index,
    heads: OnceCell<BTreeMap<i64, String>>,
    index_hash: Option<String>,
    staged: Vec<String>,
    writes: i64,
}

impl Objects {
    // Call after a successful round. Failed/partial pages are resumed by
    // load(), never skipped by advancing to a generation seen in a hint.
    pub fn wait(bucket: &dyn ObjectStore, workspace: &str, cursor: i64) -> Result<Signal> {
        if Uuid::try_parse(workspace).is_err()
            || !(0..=MAX_GENERATION).contains(&(cursor / STRIDE))
            || cursor < 0
        {
            return Err("库标识或进度无效".into());
        }
        let key = object_key(workspace, "commit", cursor / STRIDE + 1);
        if bucket.exists(&key)? {
            return Ok(Signal::Changed);
        }
        match bucket.wait(&key)? {
            Signal::Changed if !bucket.exists(&key)? => Ok(Signal::Idle),
            signal => Ok(signal),
        }
    }

    // Only an explicit new connection may initialize an empty prefix. In normal
    // operation a missing identity or a regressed checkpoint is a hard failure.
    pub fn open(bucket: Box<dyn ObjectStore>, expected: Option<&str>, cursor: i64) -> Result<Self> {
        Self::load(bucket, expected, cursor, false)?.ok_or_else(|| "无法检查远端进度".into())
    }

    // An idle poll needs only the identity and small commit markers. Never skip a
    // partially consumed page, even when the cursor is in the latest generation.
    pub fn load(
        bucket: Box<dyn ObjectStore>,
        expected: Option<&str>,
        cursor: i64,
        poll: bool,
    ) -> Result<Option<Self>> {
        if expected.is_none() {
            bucket.probe()?;
            if !bucket.exists(ROOT)? {
                bucket.create(ROOT, &serde_json::to_vec(&Uuid::new_v4().to_string())?)?;
            }
        }
        let bytes = bucket
            .get(ROOT, 128)?
            .ok_or("远端库标识已丢失，请检查存储位置")?;
        let workspace: String = serde_json::from_slice(&bytes)?;
        if Uuid::try_parse(&workspace).is_err() || expected.is_some_and(|w| w != workspace) {
            return Err("云端笔记库身份已变化，已暂停同步".into());
        }
        let mut remote = Self {
            bucket,
            workspace,
            index: Index::default(),
            heads: OnceCell::new(),
            index_hash: None,
            staged: vec![],
            writes: 0,
        };
        let generation = remote.latest(cursor / STRIDE)?;
        if generation > 0 {
            let Marker { hash, last } = remote.marker(generation)?;
            if poll && last == cursor {
                return Ok(None);
            }
            remote.index = remote
                .read_index(&hash, generation)?
                .ok_or("云端索引已更新或丢失，请重试")?;
            if remote.index.last() != last {
                return Err("云端索引与提交进度不一致".into());
            }
            remote.index_hash = Some(hash);
            remote.cleanup()?;
        } else if poll {
            return Ok(None);
        }
        Ok(Some(remote))
    }

    fn key(&self, kind: &str, value: impl std::fmt::Display) -> String {
        object_key(&self.workspace, kind, value)
    }

    // Pages and their document downloads share one ordered view of the snapshot.
    fn heads(&self) -> &BTreeMap<i64, String> {
        self.heads.get_or_init(|| {
            self.index
                .items
                .iter()
                .filter_map(|(id, items)| Some((items.last()?.seq, id.clone())))
                .collect()
        })
    }

    fn marker(&self, generation: i64) -> Result<Marker> {
        let bytes = self
            .bucket
            .get(&self.key("commit", generation), 160)?
            .ok_or("云端进度已回退")?;
        let marker: Marker = serde_json::from_slice(&bytes)?;
        if !is_hash(&marker.hash) || marker.last / STRIDE != generation {
            return Err("云端提交记录无效".into());
        }
        Ok(marker)
    }

    // Committed markers are contiguous. Exponential
    // search then bisection avoids listing a bucket or replaying its history.
    fn latest(&self, mut low: i64) -> Result<i64> {
        let exists = |n| self.bucket.exists(&self.key("commit", n));
        if !(0..=MAX_GENERATION).contains(&low) {
            return Err("云端进度已回退，请核对存储桶和目录".into());
        }
        let mut step = 1;
        let mut high = low + step;
        while exists(high)? {
            low = high;
            if low > MAX_GENERATION {
                return Err("云端版本号超出范围".into());
            }
            step *= 2;
            high = low + step;
        }
        while high - low > 1 {
            let mid = (high + low) / 2;
            if exists(mid)? {
                low = mid;
            } else {
                high = mid;
            }
        }
        Ok(low)
    }

    fn read_index(&self, hash: &str, generation: i64) -> Result<Option<Index>> {
        if !is_hash(hash) {
            return Err("无效的云端索引指纹".into());
        }
        let Some(bytes) = self.bucket.get(&self.key("index", hash), INDEX_LIMIT)? else {
            return Ok(None);
        };
        if digest(&bytes) != hash {
            return Err("云端索引校验失败".into());
        }
        let index: Index = serde_json::from_slice(&bytes)?;
        index.validate(generation)?;
        Ok(Some(index))
    }

    // Each upload gets a fresh object name. Another device can reintroduce the
    // same bytes while old versions are reclaimed without racing a stale DELETE.
    fn upload(&mut self, bytes: &[u8]) -> Result<String> {
        let id = Uuid::new_v4().to_string();
        let key = self.key("blob", &id);
        if !self.bucket.create(&key, bytes)? {
            return Err("上传对象命名冲突".into());
        }
        self.staged.push(key);
        Ok(id)
    }

    fn download(&self, file: &str, hash: &str, limit: u64) -> Result<Vec<u8>> {
        let bytes = self
            .bucket
            .get(&self.key("blob", file), limit)?
            .ok_or("云端版本或附件已不存在")?;
        if digest(&bytes) != hash {
            return Err("云端文件校验失败，已停止写入".into());
        }
        Ok(bytes)
    }

    // The previous index is the retry record. Remove it last so an interrupted
    // deletion will finish on the next connection. Never delete shared blobs.
    fn cleanup(&self) -> Result<()> {
        let Some(hash) = self.index.previous.as_deref() else {
            return Ok(());
        };
        let Some(previous) = self.read_index(hash, self.index.generation - 1)? else {
            return Ok(());
        };
        let live = self.index.blobs();
        for file in previous.blobs().difference(&live) {
            self.bucket.remove(&self.key("blob", file))?;
        }
        self.bucket.remove(&self.key("index", hash))
    }
}

impl Backend for Objects {
    fn changes(&self, after: i64) -> Result<Page> {
        let changes = self
            .heads()
            .range((Excluded(after), Unbounded))
            .take(PAGE_LIMIT)
            .map(|(&seq, id)| Change {
                id: id.clone(),
                seq,
                hash: self.index.items[id].last().and_then(|r| r.hash.clone()),
            })
            .collect();
        Ok(Page {
            workspace: self.workspace.clone(),
            changes,
            more: false,
        })
    }

    fn history(&self, before: Option<i64>) -> Result<Vec<Version>> {
        let mut versions = vec![];
        for (id, items) in &self.index.items {
            if id == "labels" {
                continue;
            }
            for r in items
                .iter()
                .rev()
                .skip(1)
                .filter(|v| v.seq < before.unwrap_or(i64::MAX))
            {
                if let Some(hash) = &r.hash {
                    versions.push(Version {
                        seq: r.seq,
                        at: r.at,
                        hash: hash.clone(),
                        path: r.path.clone(),
                    });
                }
            }
        }
        versions.sort_by_key(|v| std::cmp::Reverse(v.seq));
        versions.truncate(30);
        Ok(versions)
    }

    fn document(&self, seq: i64, hash: &str) -> Result<Document> {
        let revision = match self.heads.get().and_then(|heads| heads.get(&seq)) {
            Some(id) => self.index.items[id].last(),
            // An explicit history restore can request a non-current revision.
            None => self.index.items.values().flatten().find(|r| r.seq == seq),
        };
        let file = revision
            .filter(|r| r.hash.as_deref() == Some(hash))
            .and_then(|r| r.file.as_deref())
            .ok_or("此版本已失效")?;
        Ok(serde_json::from_slice(&self.download(
            file,
            hash,
            1 << 20,
        )?)?)
    }

    fn asset(&self, hash: &str) -> Result<Vec<u8>> {
        let file = self.index.assets.get(hash).ok_or("附件未记录在云端索引")?;
        self.download(file, hash, 16 << 20)
    }

    fn upload_asset(&mut self, hash: &str, read: &dyn Fn() -> Result<Vec<u8>>) -> Result<()> {
        if !self.index.assets.contains_key(hash) {
            let bytes = read()?;
            if digest(&bytes) != hash {
                return Err("上传前附件已变化，请重试".into());
            }
            let file = self.upload(&bytes)?;
            self.index.assets.insert(hash.into(), file);
        }
        Ok(())
    }

    fn commit(&mut self, id: &str, base: i64, body: Option<&str>) -> Result<Change> {
        let last = self.index.items.get(id).and_then(|items| items.last());
        if last.map_or(0, |v| v.seq) != base
            || last.is_some_and(|v| v.hash.is_none())
            || body.is_none() && (id == "labels" || base == 0)
        {
            return Err("云端原件已变化，请重新同步".into());
        }
        self.writes += 1;
        if self.writes >= STRIDE || self.index.generation >= MAX_GENERATION {
            return Err("单次同步的版本数量超出限制".into());
        }
        let seq = (self.index.generation + 1) * STRIDE + self.writes;
        let hash = body.map(digest);
        let (file, path, assets) = if let Some(raw) = body {
            let doc: Document = serde_json::from_str(raw)?;
            if doc
                .assets
                .values()
                .any(|h| !self.index.assets.contains_key(h))
            {
                return Err("缺少受管附件".into());
            }
            (
                Some(self.upload(raw.as_bytes())?),
                doc.path,
                doc.assets.into_values().collect(),
            )
        } else {
            (None, String::new(), vec![])
        };
        let at = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
        self.heads.take();
        let items = self.index.items.entry(id.to_string()).or_default();
        if body.is_none() || id == "labels" {
            items.clear();
        }
        items.push(Revision {
            seq,
            hash: hash.clone(),
            at,
            path,
            assets,
            file,
        });
        if items.len() > 20 {
            items.remove(0);
        }
        Ok(Change {
            id: id.into(),
            seq,
            hash,
        })
    }

    fn finish(&mut self) -> Result<Option<i64>> {
        let used: BTreeSet<_> = self
            .index
            .items
            .values()
            .flatten()
            .flat_map(|r| &r.assets)
            .collect();
        self.index.assets.retain(|hash, _| used.contains(hash));
        self.index.generation += 1;
        self.index.previous = self.index_hash.take();
        self.index.validate(self.index.generation)?;
        let bytes = serde_json::to_vec(&self.index)?;
        if bytes.len() as u64 > INDEX_LIMIT {
            return Err("云端索引超出 16 MiB，请拆分笔记库".into());
        }
        let hash = digest(&bytes);
        let key = self.key("index", &hash);
        self.bucket.check_overwrite_policy()?;
        if !self.bucket.create(&key, &bytes)?
            && self.bucket.get(&key, INDEX_LIMIT)?.as_ref() != Some(&bytes)
        {
            return Err("索引内容与指纹不匹配".into());
        }
        let marker = Marker {
            hash,
            last: self.index.last(),
        };
        let bytes = serde_json::to_vec(&marker)?;
        // After this call fails with a network error the commit might have won.
        // Only discard private uploads when we can prove another writer won.
        let claim = self.key("commit", self.index.generation);
        let staged = std::mem::take(&mut self.staged);
        if !self.bucket.create(&claim, &bytes)? {
            let winner = self.marker(self.index.generation)?;
            if winner != marker {
                self.bucket.remove(&key)?;
                for name in &staged {
                    self.bucket.remove(name)?;
                }
                return Err("另一台设备刚刚保存了修改，请重新同步".into());
            }
        }
        self.bucket.published(&claim);
        self.index_hash = Some(marker.hash);
        self.writes = 0;
        self.cleanup()?;
        Ok(Some(marker.last))
    }
}

impl Drop for Objects {
    fn drop(&mut self) {
        // The batch failed before we even attempted to publish the marker.
        for key in &self.staged {
            if self.bucket.remove(key).is_err() {
                break;
            }
        }
    }
}
