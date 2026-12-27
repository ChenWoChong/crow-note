//! Optional, content-free notifications for a direct connection. The relay
//! sees an opaque digest of one commit marker, never an object URL or key.
use super::{
    digest,
    remote::{listener, Signal},
    storage::{client, endpoint},
    Result,
};
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Clone, Deserialize, Serialize)]
pub struct Relay {
    pub url: String,
    token: String,
}

impl Relay {
    pub fn verified(url: &str, token: &str) -> Result<Self> {
        let relay = Self {
            url: endpoint(url)?,
            token: token.trim().to_owned(),
        };
        if relay.token.is_empty() || relay.request(Method::HEAD, None)? != "v1" {
            return Err("请核对通知服务地址与独立令牌".into());
        }
        Ok(relay)
    }

    fn request(&self, method: Method, key: Option<&str>) -> Result<String> {
        let mut url = format!("{}/v1/signals", endpoint(&self.url)?);
        if let Some(key) = key {
            url.push('/');
            url.push_str(&digest(key));
        }
        let request = match (method, key) {
            (Method::GET, Some(topic)) => client()?
                .get(url)
                .header("Crow-Listener", listener(topic))
                .timeout(Duration::from_secs(8)),
            (method, _) => client()?
                .request(method, url)
                .timeout(Duration::from_secs(4)),
        };
        let response = request
            .bearer_auth(&self.token)
            .send()
            .map_err(reqwest::Error::without_url)?;
        if response.status() != StatusCode::NO_CONTENT {
            return Err("通知服务不可用，请核对地址与独立令牌".into());
        }
        Ok(response
            .headers()
            .get("Crow-Signal")
            .ok_or("通知服务响应无效")?
            .to_str()?
            .to_owned())
    }

    pub fn wait(&self, key: &str) -> Result<Signal> {
        match self.request(Method::GET, Some(key))?.as_str() {
            "changed" => Ok(Signal::Changed),
            "timeout" => Ok(Signal::Timeout),
            _ => Err("通知服务响应无效".into()),
        }
    }

    pub fn send(&self, key: &str) -> Result<()> {
        self.request(Method::POST, Some(key))?;
        Ok(())
    }

    pub fn publish(&self, key: &str) {
        // Publication is already durable. Late or failed notification must
        // never delay a local receipt or make the client repeat a commit.
        let relay = self.clone();
        let key = key.to_owned();
        tauri::async_runtime::spawn_blocking(move || {
            let _ = relay.send(&key);
        });
    }
}
