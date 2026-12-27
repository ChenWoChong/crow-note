use super::storage::{client, endpoint};
use super::{digest, is_hash, Document, Result};
use reqwest::blocking::{Client, RequestBuilder, Response};
use reqwest::{header, Method, StatusCode};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::sync::OnceLock;
use uuid::Uuid;

pub const PAGE_LIMIT: usize = 100;

// A reconnect can retire a lingering long poll even if the proxy swallowed
// the disconnect. Never send a stable device ID or share IDs across topics.
pub(super) fn listener(topic: &str) -> String {
    static SESSION: OnceLock<Uuid> = OnceLock::new();
    digest(format!("{}:{topic}", SESSION.get_or_init(Uuid::new_v4)))
}

#[derive(Deserialize)]
pub struct Change {
    pub id: String,
    pub seq: i64,
    pub hash: Option<String>,
}

#[derive(Deserialize)]
pub struct Page {
    pub workspace: String,
    pub changes: Vec<Change>,
    #[serde(default)]
    pub more: bool,
}

impl Page {
    // Validate the whole page before applying its first change. Repeating the
    // last cursor would otherwise let a broken feed hold the sync lock forever.
    pub fn checked(mut self, mut after: i64) -> Result<Self> {
        if self.workspace.is_empty()
            || self.changes.len() > PAGE_LIMIT
            || self.more && self.changes.is_empty()
        {
            return Err("云端变更分页无效".into());
        }
        for item in &self.changes {
            if item.seq <= after
                || item.id != "labels" && !is_hash(&item.id)
                || item.id == "labels" && item.hash.is_none()
                || item.hash.as_deref().is_some_and(|hash| !is_hash(hash))
            {
                return Err("云端变更顺序、标识或指纹无效".into());
            }
            after = item.seq;
        }
        // Existing services fill a page. Other adapters can explicitly mark
        // a shorter non-final page without having to buffer 100 records.
        self.more |= self.changes.len() == PAGE_LIMIT;
        Ok(self)
    }
}

#[derive(Serialize, Deserialize)]
pub struct Version {
    pub seq: i64,
    pub at: u64,
    pub hash: String,
    pub path: String,
}

// A hint may be stale, duplicated or lost. Only Engine::run advances the
// durable cursor. Adapters without a change feed retain periodic pulls.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Signal {
    Changed,
    Timeout,
    Idle,
    Fallback,
    Unsupported,
}

// A Worker commits each item immediately. Direct storage publishes one conditional
// checkpoint after every referenced object has reached the provider.
pub trait Backend: Send {
    fn wait(&self, _after: i64) -> Result<Signal> {
        Ok(Signal::Unsupported)
    }
    fn changes(&self, after: i64) -> Result<Page>;
    fn history(&self, before: Option<i64>) -> Result<Vec<Version>>;
    fn document(&self, seq: i64, hash: &str) -> Result<Document>;
    fn asset(&self, hash: &str) -> Result<Vec<u8>>;
    fn upload_asset(&mut self, hash: &str, read: &dyn Fn() -> Result<Vec<u8>>) -> Result<()>;
    fn commit(&mut self, id: &str, seq: i64, body: Option<&str>) -> Result<Change>;
    // Only an atomic batch proves that no unseen changes precede our writes.
    // Worker responses can interleave other devices' sequences.
    fn finish(&mut self) -> Result<Option<i64>> {
        Ok(None)
    }
}

#[derive(Clone)]
pub struct Remote {
    authorization: header::HeaderValue,
    http: Client,
    pub url: String,
    pub workspace: String,
}

fn checked(response: Response) -> Result<Response> {
    match response.status() {
        StatusCode::UNAUTHORIZED => Err("云同步令牌无效".into()),
        StatusCode::PRECONDITION_FAILED => Err("另一台设备刚刚保存了修改，将重新同步".into()),
        StatusCode::CONFLICT => Err("云端库已变更或附件不完整，请检查连接".into()),
        StatusCode::PAYLOAD_TOO_LARGE => Err("超出同步限制，单篇 1 MiB，附件 16 MiB".into()),
        s if s.is_success() => Ok(response),
        s => Err(format!("云同步服务返回 {s}").into()),
    }
}

impl Remote {
    pub fn new(url: &str, token: &str, workspace: String) -> Result<Self> {
        let url = endpoint(url)?;
        if token.trim().is_empty() {
            return Err("请填写访问令牌".into());
        }
        let mut authorization = header::HeaderValue::from_str(&format!("Bearer {}", token.trim()))?;
        authorization.set_sensitive(true);
        Ok(Self {
            http: client()?,
            authorization,
            url,
            workspace,
        })
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        self.http
            .request(method, format!("{}/v1/{path}", self.url))
            .header(header::AUTHORIZATION, self.authorization.clone())
            .header("Crow-Workspace", &self.workspace)
    }

    fn download(&self, path: &str, hash: &str, limit: u64) -> Result<Vec<u8>> {
        let response = checked(self.request(Method::GET, path).send()?)?;
        let mut bytes = Vec::new();
        response.take(limit + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > limit || digest(&bytes) != hash {
            return Err("云端文件校验失败，已停止写入".into());
        }
        Ok(bytes)
    }
}

impl Backend for Remote {
    fn wait(&self, after: i64) -> Result<Signal> {
        let response = self
            .request(Method::GET, &format!("wait?after={after}"))
            .header("Crow-Listener", listener(&self.workspace))
            .send()?;
        match response.status() {
            StatusCode::NOT_FOUND
            | StatusCode::METHOD_NOT_ALLOWED
            | StatusCode::NOT_IMPLEMENTED => {
                return Ok(Signal::Unsupported);
            }
            StatusCode::NO_CONTENT => {}
            _ => {
                checked(response)?;
                return Ok(Signal::Unsupported);
            }
        }
        let headers = response.headers();
        if headers.get("Crow-Workspace").map(|v| v.as_bytes()) != Some(self.workspace.as_bytes()) {
            return Err("云端笔记库身份已变化，已暂停同步".into());
        }
        let head: i64 = headers
            .get("Crow-Head")
            .ok_or("缺少云端进度")?
            .to_str()?
            .parse()?;
        match head.cmp(&after) {
            std::cmp::Ordering::Greater => Ok(Signal::Changed),
            std::cmp::Ordering::Equal => Ok(Signal::Timeout),
            std::cmp::Ordering::Less => Err("云端进度已回退，请核对服务".into()),
        }
    }

    fn changes(&self, after: i64) -> Result<Page> {
        let response = self
            .request(Method::GET, &format!("changes?after={after}"))
            .send()?;
        let page: Page = checked(response)?.json()?;
        if page.workspace.is_empty()
            || (!self.workspace.is_empty() && self.workspace != page.workspace)
        {
            return Err("云端笔记库身份已变化，已暂停同步".into());
        }
        Ok(page)
    }

    fn history(&self, before: Option<i64>) -> Result<Vec<Version>> {
        let path = before.map_or("history".into(), |seq| format!("history?before={seq}"));
        Ok(checked(self.request(Method::GET, &path).send()?)?.json()?)
    }

    fn document(&self, seq: i64, hash: &str) -> Result<Document> {
        let bytes = self.download(&format!("versions/{seq}"), hash, 1 << 20)?;
        Ok(serde_json::from_slice(&bytes)?)
    }

    fn asset(&self, hash: &str) -> Result<Vec<u8>> {
        self.download(&format!("assets/{hash}"), hash, 16 << 20)
    }

    fn upload_asset(&mut self, hash: &str, read: &dyn Fn() -> Result<Vec<u8>>) -> Result<()> {
        let path = format!("assets/{hash}");
        let head = self.request(Method::HEAD, &path).send()?;
        if head.status() == StatusCode::NOT_FOUND {
            let data = read()?;
            if digest(&data) != hash {
                return Err("上传前附件已变化，请重试".into());
            }
            checked(self.request(Method::PUT, &path).body(data).send()?)?;
        } else {
            checked(head)?;
        }
        Ok(())
    }

    fn commit(&mut self, id: &str, seq: i64, body: Option<&str>) -> Result<Change> {
        let method = if body.is_some() {
            Method::PUT
        } else {
            Method::DELETE
        };
        let req = self.request(method, &format!("items/{id}"));
        let req = if seq == 0 {
            req.header(header::IF_NONE_MATCH, "*")
        } else {
            req.header(header::IF_MATCH, format!("\"{seq}\""))
        };
        let reply: Change =
            checked(req.body(body.unwrap_or_default().to_owned()).send()?)?.json()?;
        if reply.id != id || reply.seq <= seq || reply.hash != body.map(digest) {
            return Err("云端未确认本次写入".into());
        }
        Ok(reply)
    }
}
