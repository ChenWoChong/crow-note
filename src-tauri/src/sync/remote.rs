use super::{digest, Document, Result};
use reqwest::blocking::{Client, RequestBuilder, Response};
use reqwest::{header, redirect, Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::time::Duration;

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
}

#[derive(Serialize, Deserialize)]
pub struct Version {
    pub seq: i64,
    pub at: u64,
    pub hash: String,
    pub path: String,
}

pub struct Remote {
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
        let url = Url::parse(url.trim())?;
        let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if !(url.scheme() == "https" || url.scheme() == "http" && loopback)
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || token.trim().is_empty()
        {
            return Err("请填写 HTTPS 服务地址和访问令牌".into());
        }
        let mut headers = header::HeaderMap::new();
        let mut auth = header::HeaderValue::from_str(&format!("Bearer {}", token.trim()))?;
        auth.set_sensitive(true);
        headers.insert(header::AUTHORIZATION, auth);
        let http = Client::builder()
            .timeout(Duration::from_secs(30))
            .redirect(redirect::Policy::none())
            .default_headers(headers)
            .build()?;
        Ok(Self {
            http,
            url: url.as_str().trim_end_matches('/').into(),
            workspace,
        })
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        self.http
            .request(method, format!("{}/v1/{path}", self.url))
            .header("Crow-Workspace", &self.workspace)
    }

    pub fn changes(&self, after: i64) -> Result<Page> {
        let response = self
            .request(Method::GET, &format!("changes?after={after}"))
            .send()?;
        let page: Page = checked(response)?.json()?;
        if page.workspace.is_empty() || (!self.workspace.is_empty() && self.workspace != page.workspace) {
            return Err("云端笔记库身份已变化，已暂停同步".into());
        }
        Ok(page)
    }

    pub fn history(&self, before: Option<i64>) -> Result<Vec<Version>> {
        let path = before.map_or("history".into(), |seq| format!("history?before={seq}"));
        Ok(checked(self.request(Method::GET, &path).send()?)?.json()?)
    }

    pub fn document(&self, seq: i64, hash: &str) -> Result<Document> {
        let bytes = self.download(&format!("versions/{seq}"), hash, 1 << 20)?;
        Ok(serde_json::from_slice(&bytes)?)
    }

    pub fn asset(&self, hash: &str) -> Result<Vec<u8>> {
        self.download(&format!("assets/{hash}"), hash, 16 << 20)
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

    pub fn upload_asset(&self, hash: &str, read: impl FnOnce() -> Result<Vec<u8>>) -> Result<()> {
        let path = format!("assets/{hash}");
        let head = self.request(Method::HEAD, &path).send()?;
        if head.status() == StatusCode::NOT_FOUND {
            checked(self.request(Method::PUT, &path).body(read()?).send()?)?;
        } else {
            checked(head)?;
        }
        Ok(())
    }

    pub fn commit(&self, id: &str, seq: i64, body: Option<&str>) -> Result<Change> {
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
        let reply: Change = checked(req.body(body.unwrap_or_default().to_owned()).send()?)?.json()?;
        if reply.id != id || reply.seq <= seq || reply.hash != body.map(digest) {
            return Err("云端未确认本次写入".into());
        }
        Ok(reply)
    }
}
