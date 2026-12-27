//! HTTP transport for private, strongly consistent object stores.
//! Keys below the chosen prefix are ASCII. No remote listing or redirects.
use super::{digest, objects::ObjectStore, relay::Relay, remote::Signal, Result};
use reqwest::blocking::{Client, Request};
use reqwest::{header, redirect, Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Worker,
    Aws,
    R2,
    Oss,
    Cos,
    Obs,
    Gcs,
    S3,
    Webdav,
    Azure,
}

impl Provider {
    fn condition(self) -> (&'static str, &'static str) {
        match self {
            Self::Oss => ("x-oss-forbid-overwrite", "true"),
            Self::Cos => ("x-cos-forbid-overwrite", "true"),
            Self::Obs => ("x-obs-forbid-overwrite", "true"),
            Self::Gcs => ("x-goog-if-generation-match", "0"),
            _ => ("if-none-match", "*"),
        }
    }

    fn uses_forbid_overwrite(self) -> bool {
        matches!(self, Self::Oss | Self::Cos | Self::Obs)
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub provider: Provider,
    pub url: String,
    #[serde(default)]
    pub region: String,
    #[serde(default)]
    pub bucket: String,
}

// Never include these fields in status, SQLite, debug output or URLs saved by the UI.
#[derive(Deserialize, Serialize)]
pub struct Credentials {
    pub secret: String,
    #[serde(default)]
    pub access: String,
    #[serde(default)]
    pub session: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relay: Option<Relay>,
}

impl Target {
    pub fn normalized(mut self) -> Result<Self> {
        self.url = endpoint(&self.url)?;
        if matches!(
            self.provider,
            Provider::Worker | Provider::Webdav | Provider::Azure
        ) {
            self.region.clear();
        }
        if self.provider != Provider::Oss {
            self.bucket.clear();
        }
        Ok(self)
    }

    // Preserve the existing Worker account and journal key on upgrade.
    pub fn key(&self) -> Result<String> {
        if self.provider == Provider::Worker {
            Ok(self.url.clone())
        } else {
            Ok(serde_json::to_string(self)?)
        }
    }

    pub fn from_key(key: &str) -> Result<Self> {
        let target = if key.starts_with('{') {
            serde_json::from_str(key)?
        } else {
            Self {
                provider: Provider::Worker,
                url: key.into(),
                region: String::new(),
                bucket: String::new(),
            }
        };
        target.normalized()
    }
}

pub struct Bucket {
    http: Client,
    target: Target,
    keys: Credentials,
}

pub fn endpoint(raw: &str) -> Result<String> {
    let raw = raw.trim();
    if raw.contains('\\')
        || raw.chars().any(char::is_control)
        || raw.split('/').any(|part| {
            matches!(
                part.to_ascii_lowercase().replace("%2e", ".").as_str(),
                "." | ".."
            )
        })
    {
        return Err("服务地址中不能包含相对路径或控制字符".into());
    }
    let url = Url::parse(raw)?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || local && url.scheme() == "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("请使用不带账号、参数或片段的 HTTPS 地址，仅回环地址允许 HTTP".into());
    }
    Ok(url.as_str().trim_end_matches('/').into())
}

pub fn client() -> Result<Client> {
    // Reuse the connection pool between short probes and sync rounds. No
    // per-vault headers, cookies or credentials are stored on the client.
    static HTTP: OnceLock<Client> = OnceLock::new();
    if let Some(http) = HTTP.get() {
        return Ok(http.clone());
    }
    let http = Client::builder()
        .timeout(Duration::from_secs(30))
        .redirect(redirect::Policy::none())
        .build()?;
    Ok(HTTP.get_or_init(|| http).clone())
}

impl Bucket {
    pub fn new(mut target: Target, keys: Credentials) -> Result<Self> {
        target.url = endpoint(&target.url)?;
        if keys.secret.trim().is_empty() {
            return Err("请填写访问凭据".into());
        }
        let valid =
            |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
        match target.provider {
            Provider::Worker => return Err("请使用 Crow Note 服务接口".into()),
            Provider::Azure => {
                let sas = keys.secret.trim_start_matches('?');
                if sas.contains(['?', '#', '\r', '\n'])
                    || sas.contains("://")
                    || !sas.split('&').any(|v| v.starts_with("sig=") && v.len() > 4)
                {
                    return Err("密钥栏只填容器 SAS 地址中问号后的参数".into());
                }
            }
            Provider::Webdav => {
                if keys.access.is_empty() || keys.access.contains(':') {
                    return Err("请核对 WebDAV 用户名".into());
                }
            }
            provider => {
                if !valid(&target.region)
                    || keys.access.is_empty()
                    || keys.access.contains(['/', ' ', ','])
                    || provider == Provider::Oss && !valid(&target.bucket)
                {
                    return Err("请核对存储桶、区域和 Access Key ID".into());
                }
                let url = Url::parse(&target.url)?;
                if url
                    .path()
                    .bytes()
                    .any(|b| !b.is_ascii_alphanumeric() && !b"-_./~%".contains(&b))
                {
                    return Err("对象前缀包含不支持的字符，请使用字母、数字或短横线".into());
                }
            }
        }
        Ok(Self {
            http: client()?,
            target,
            keys,
        })
    }

    pub(super) fn request(
        &self,
        method: Method,
        name: &str,
        body: Option<&[u8]>,
        now: u64,
    ) -> Result<Request> {
        let mut url = Url::parse(&format!("{}/{name}", self.target.url))?;
        let provider = self.target.provider;
        if provider == Provider::Azure {
            url.set_query(Some(self.keys.secret.trim_start_matches('?')));
        }
        let mut req = self.http.request(method, url);
        if let Some(data) = body {
            req = req.body(data.to_vec());
            if matches!(provider, Provider::Webdav | Provider::Azure) {
                req = req.header(header::IF_NONE_MATCH, "*");
            }
        }
        match provider {
            Provider::Webdav => req = req.basic_auth(&self.keys.access, Some(&self.keys.secret)),
            Provider::Azure => {
                req = req
                    .header("x-ms-version", "2023-11-03")
                    .header("x-ms-date", timestamp(now, true));
                if body.is_some() {
                    req = req.header("x-ms-blob-type", "BlockBlob");
                }
            }
            _ => {}
        }
        let mut request = req.build().map_err(reqwest::Error::without_url)?;
        if !matches!(provider, Provider::Azure | Provider::Webdav) {
            sign(
                &mut request,
                &self.target,
                &self.keys,
                &timestamp(now, false),
                body,
            )?;
        }
        Ok(request)
    }

    fn send(
        &self,
        method: Method,
        name: &str,
        body: Option<&[u8]>,
    ) -> Result<reqwest::blocking::Response> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
        let req = self.request(method, name, body, now)?;
        let reply = self
            .http
            .execute(req)
            .map_err(reqwest::Error::without_url)?;
        match reply.status() {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
                Err("云存储拒绝访问，请核对密钥、区域、系统时间以及读写和删除权限".into())
            }
            status if status.is_redirection() => {
                Err("云存储返回了重定向，请填写最终区域地址".into())
            }
            _ => Ok(reply),
        }
    }
}

impl ObjectStore for Bucket {
    fn wait(&self, key: &str) -> Result<Signal> {
        Ok(self.keys.relay.as_ref().map_or(Signal::Idle, |relay| {
            relay.wait(key).unwrap_or(Signal::Fallback)
        }))
    }

    fn published(&self, key: &str) {
        if let Some(relay) = &self.keys.relay {
            relay.publish(key)
        }
    }

    fn get(&self, key: &str, limit: u64) -> Result<Option<Vec<u8>>> {
        let response = self.send(Method::GET, key, None)?;
        match response.status() {
            StatusCode::NOT_FOUND => return Ok(None),
            StatusCode::OK => {}
            status => return Err(format!("读取云端对象失败 ({status})").into()),
        }
        let mut bytes = vec![];
        response
            .take(limit + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "云端响应不完整")?;
        if bytes.len() as u64 > limit {
            return Err("云端对象超过大小上限".into());
        }
        Ok(Some(bytes))
    }

    fn exists(&self, key: &str) -> Result<bool> {
        match self.send(Method::HEAD, key, None)?.status() {
            StatusCode::OK => Ok(true),
            StatusCode::NOT_FOUND => Ok(false),
            status => Err(format!("检查云端对象失败 ({status})").into()),
        }
    }

    fn create(&self, key: &str, bytes: &[u8]) -> Result<bool> {
        match self.send(Method::PUT, key, Some(bytes))?.status() {
            StatusCode::OK | StatusCode::CREATED | StatusCode::NO_CONTENT => Ok(true),
            StatusCode::PRECONDITION_FAILED => Ok(false),
            StatusCode::CONFLICT
                if self.target.provider.uses_forbid_overwrite() && self.exists(key)? =>
            {
                Ok(false)
            }
            status => Err(format!("写入云端对象失败 ({status})，请检查目录和条件写入权限").into()),
        }
    }

    fn remove(&self, key: &str) -> Result<()> {
        match self.send(Method::DELETE, key, None)?.status() {
            StatusCode::OK
            | StatusCode::ACCEPTED
            | StatusCode::NO_CONTENT
            | StatusCode::NOT_FOUND => Ok(()),
            status => Err(format!("清理云端对象失败 ({status})").into()),
        }
    }

    fn check_overwrite_policy(&self) -> Result<()> {
        // These providers can ignore forbid-overwrite after bucket versioning is enabled.
        if self.target.provider.uses_forbid_overwrite() {
            self.probe()?;
        }
        Ok(())
    }
}

// Apple CommonCrypto is available on both supported native platforms.
#[cfg(target_vendor = "apple")]
fn hmac(key: &[u8], message: &str) -> [u8; 32] {
    extern "C" {
        fn CCHmac(
            algorithm: u32,
            key: *const u8,
            key_len: usize,
            data: *const u8,
            len: usize,
            out: *mut u8,
        );
    }
    let mut mac = [0; 32];
    // SAFETY: kCCHmacAlgSHA256 = 2, output is exactly 32 bytes. Inputs live for the call.
    unsafe {
        CCHmac(
            2,
            key.as_ptr(),
            key.len(),
            message.as_ptr(),
            message.len(),
            mac.as_mut_ptr(),
        )
    };
    mac
}

#[cfg(not(target_vendor = "apple"))]
fn sign(_: &mut Request, _: &Target, _: &Credentials, _: &str, _: Option<&[u8]>) -> Result<()> {
    Err("对象存储签名需要 Apple 原生客户端".into())
}

#[cfg(target_vendor = "apple")]
fn sign(
    req: &mut Request,
    target: &Target,
    keys: &Credentials,
    timestamp: &str,
    data: Option<&[u8]>,
) -> Result<()> {
    use std::collections::BTreeMap;
    use std::fmt::Write;

    let oss = target.provider == Provider::Oss;
    let (algorithm, service, terminator, prefix, header_prefix) = match target.provider {
        Provider::Oss => (
            "OSS4-HMAC-SHA256",
            "oss",
            "aliyun_v4_request",
            "aliyun_v4",
            "x-oss",
        ),
        Provider::Gcs => (
            "GOOG4-HMAC-SHA256",
            "storage",
            "goog4_request",
            "GOOG4",
            "x-goog",
        ),
        _ => ("AWS4-HMAC-SHA256", "s3", "aws4_request", "AWS4", "x-amz"),
    };
    let hash = if oss || target.provider == Provider::Obs {
        "UNSIGNED-PAYLOAD".into()
    } else {
        digest(data.unwrap_or_default())
    };
    let url = req.url();
    let path = if oss {
        format!("/{}{}", target.bucket, url.path())
    } else {
        url.path().to_owned()
    };
    let mut headers = BTreeMap::from([
        ("host".to_owned(), url.authority().to_owned()),
        (format!("{header_prefix}-content-sha256"), hash.clone()),
        (format!("{header_prefix}-date"), timestamp.to_owned()),
    ]);
    if data.is_some() {
        let (name, value) = target.provider.condition();
        headers.insert(name.into(), value.into());
    }
    if !keys.session.is_empty() {
        headers.insert(
            format!("{header_prefix}-security-token"),
            keys.session.clone(),
        );
    }
    let signed = if oss {
        "host".into()
    } else {
        headers.keys().cloned().collect::<Vec<_>>().join(";")
    };
    let mut canonical = format!("{}\n{path}\n\n", req.method());
    for (name, value) in headers {
        writeln!(canonical, "{name}:{value}")?;
        let mut header_value = header::HeaderValue::from_str(&value)?;
        if name.ends_with("security-token") {
            header_value.set_sensitive(true);
        }
        req.headers_mut().insert(
            header::HeaderName::from_bytes(name.as_bytes())?,
            header_value,
        );
    }
    write!(canonical, "\n{signed}\n{hash}")?;
    let day = &timestamp[..8];
    let scope = format!("{day}/{}/{service}/{terminator}", target.region);
    let message = format!("{algorithm}\n{timestamp}\n{scope}\n{}", digest(canonical));
    let mut key = hmac(format!("{prefix}{}", keys.secret).as_bytes(), day);
    for part in [&target.region, service, terminator] {
        key = hmac(&key, part);
    }
    let mut signature = String::new();
    for byte in hmac(&key, &message) {
        write!(signature, "{byte:02x}")?;
    }
    let list = if oss {
        "AdditionalHeaders"
    } else {
        "SignedHeaders"
    };
    let mut auth = header::HeaderValue::from_str(&format!(
        "{algorithm} Credential={}/{scope}, {list}={signed}, Signature={signature}",
        keys.access
    ))?;
    auth.set_sensitive(true);
    req.headers_mut().insert(header::AUTHORIZATION, auth);
    Ok(())
}

fn timestamp(seconds: u64, http: bool) -> String {
    let days = seconds / 86400;
    let mut day = days;
    let mut year = 1970;
    let leap = |y: u64| y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400));
    loop {
        let count = 365 + u64::from(leap(year));
        if day < count {
            break;
        }
        day -= count;
        year += 1;
    }
    let mut month = 0;
    for n in [
        31,
        28 + u64::from(leap(year)),
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ] {
        if day < n {
            break;
        }
        day -= n;
        month += 1;
    }
    let (hour, min, sec) = (seconds / 3600 % 24, seconds / 60 % 60, seconds % 60);
    let date = day + 1;
    if http {
        let weekday = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][days as usize % 7];
        let mon = [
            "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
        ][month];
        format!("{weekday}, {date:02} {mon} {year} {hour:02}:{min:02}:{sec:02} GMT")
    } else {
        format!("{year}{:02}{date:02}T{hour:02}{min:02}{sec:02}Z", month + 1)
    }
}
