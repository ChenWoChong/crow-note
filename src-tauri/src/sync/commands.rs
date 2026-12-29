use super::{
    objects::{ObjectStore, Objects},
    relay::Relay,
    remote::{Signal, Version},
    storage::{Bucket, Credentials, Provider, Target},
    Backend, Engine, Remote, Report, Result, Scan, Store,
};
use crate::commands::vault::{is_markdown_file, sync_store::database, ASSETS_DIR, LABELS_PATH};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

static SYNC: Mutex<()> = Mutex::new(());
static WATCHER: Mutex<Option<RecommendedWatcher>> = Mutex::new(None);

#[cfg(target_vendor = "apple")]
mod token {
    use super::Result;
    use security_framework::passwords::*;
    const SERVICE: &str = "com.wochong.crownote.sync";
    pub fn get(account: &str) -> Result<String> {
        match get_generic_password(SERVICE, account) {
            Ok(bytes) => Ok(String::from_utf8(bytes)?),
            Err(e) if e.code() == -25300 => Err("未找到此连接的凭据，请重新填写密钥".into()),
            Err(e) => Err(e.into()),
        }
    }
    pub fn set(account: &str, value: &str) -> Result<()> {
        Ok(set_generic_password(SERVICE, account, value.as_bytes())?)
    }
    pub fn clear(account: &str) -> Result<()> {
        match delete_generic_password(SERVICE, account) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == -25300 => Ok(()), // Already removed in Keychain Access.
            Err(e) => Err(e.into()),
        }
    }
}

#[cfg(not(target_vendor = "apple"))]
mod token {
    use super::Result;
    pub fn get(_: &str) -> Result<String> {
        Err("云同步需要 macOS 或 iOS 钥匙串".into())
    }
    pub fn set(_: &str, _: &str) -> Result<()> {
        Err("云同步需要 macOS 或 iOS 钥匙串".into())
    }
    pub fn clear(_: &str) -> Result<()> {
        Ok(())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct VaultChange<'a> {
    vault_path: &'a Path,
    paths: Option<Vec<PathBuf>>,
}

fn watch(app: AppHandle, root: &Path) -> Result<RecommendedWatcher> {
    let vault = root.to_owned();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let paths = match result {
            Ok(event) if event.kind.is_access() => return,
            Ok(event) if !event.need_rescan() => {
                if event.paths.iter().any(|path| {
                    path.ends_with(LABELS_PATH) || path.starts_with(vault.join(ASSETS_DIR))
                        || (event.kind.is_create() && path.is_dir())
                }) {
                    None
                } else {
                    let files: Vec<_> = event.paths.into_iter().filter(|p| is_markdown_file(p)).collect();
                    if files.is_empty() {
                        return;
                    }
                    Some(files)
                }
            }
            _ => None,
        };
        let _ = app.emit("crow-vault-changed", VaultChange { vault_path: &vault, paths });
    })?;
    watcher.watch(root, RecursiveMode::Recursive)?;
    Ok(watcher)
}

#[derive(Serialize)]
pub struct Profile {
    target: Target,
    active: bool,
    manual: bool,
}

fn check_root(_app: &AppHandle, root: &Path) -> Result<()> {
    if !root.is_dir() {
        return Err("本地笔记库不可用".into());
    }
    #[cfg(target_os = "ios")]
    if root != _app.path().document_dir()?.join("Crow Note") || root.is_symlink() {
        return Err("只能同步本机笔记库".into());
    }
    Ok(())
}

fn profiles(app: AppHandle, vault_path: String) -> Result<Vec<Profile>> {
    let root = Path::new(&vault_path);
    check_root(&app, root)?;
    let mut watcher = WATCHER.lock().unwrap();
    // Desktop library refresh also works without a cloud connection. A
    // missing OS watcher still leaves the periodic audit and manual refresh.
    *watcher = if cfg!(target_os = "ios") { None } else { watch(app.clone(), root).ok() };
    drop(watcher);
    let Some(store) = Store::existing(&app.path().app_data_dir()?, root)? else {
        return Ok(vec![]);
    };
    let mut profiles = vec![];
    for (key, active, manual) in store.saved()? {
        profiles.push(Profile {
            target: Target::from_key(&key)?,
            active,
            manual,
        });
    }
    Ok(profiles)
}

#[tauri::command]
pub fn cloud_profiles(
    app: AppHandle,
    vault_path: String,
) -> std::result::Result<Vec<Profile>, String> {
    profiles(app, vault_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cloud_status(
    app: AppHandle,
    vault_path: String,
) -> std::result::Result<Option<String>, String> {
    Ok(cloud_profiles(app, vault_path)?
        .into_iter()
        .find(|p| p.active)
        .map(|p| p.target.url))
}

// Never run blocking HTTP or Keychain calls on Tauri's UI thread.
async fn run<T: Send + 'static>(
    app: AppHandle,
    path: String,
    task: impl FnOnce(&Path, &mut Store, &str) -> Result<T> + Send + 'static,
) -> std::result::Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<T> {
        let _session = SYNC.lock().unwrap();
        let root = Path::new(&path);
        check_root(&app, root)?;
        let file = database(&app.path().app_data_dir()?, root)?;
        let mut store = Store::open(&file)?;
        task(
            root,
            &mut store,
            file.file_stem().unwrap().to_str().unwrap(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

// A changed endpoint in the local database cannot forward an existing token.
fn credential(vault: &str, url: &str) -> String {
    super::digest(format!("{vault}:{url}"))
}

// The same storage selection is used for first contact, sync and version history.
enum Endpoint {
    Service(Box<dyn Backend>),
    Direct(Box<dyn ObjectStore>),
}

impl Endpoint {
    fn new(target: Target, value: &str, workspace: Option<&str>) -> Result<Self> {
        if target.provider == Provider::Worker {
            Ok(Self::Service(Box::new(Remote::new(
                &target.url,
                value,
                workspace.unwrap_or_default().into(),
            )?)))
        } else {
            Ok(Self::Direct(Box::new(Bucket::new(
                target,
                serde_json::from_str(value)?,
            )?)))
        }
    }

    fn verify(self, workspace: Option<&str>, cursor: i64) -> Result<super::remote::Page> {
        let after = (cursor - 1).max(0);
        match self {
            Self::Service(remote) => remote.changes(after),
            Self::Direct(bucket) => {
                if workspace.is_some() {
                    bucket.probe()?;
                }
                Objects::open(bucket, workspace, cursor)?.changes(after)
            }
        }?
        .checked(after)
    }

    fn wait(&self, workspace: &str, cursor: i64) -> Result<Signal> {
        match self {
            Self::Service(remote) => remote.wait(cursor),
            Self::Direct(bucket) => Objects::wait(bucket.as_ref(), workspace, cursor),
        }
    }
}

fn connected<T>(
    store: &Store,
    account: &str,
    idle: Option<T>,
    task: impl FnOnce(&mut dyn Backend) -> Result<T>,
) -> Result<T> {
    let (key, workspace) = store.profile()?.ok_or("未连接云同步")?;
    let value = token::get(&credential(account, &key))?;
    match Endpoint::new(Target::from_key(&key)?, &value, Some(&workspace))? {
        Endpoint::Service(mut remote) => task(remote.as_mut()),
        Endpoint::Direct(bucket) => {
            match Objects::load(bucket, Some(&workspace), store.cursor()?, idle.is_some())? {
                Some(mut remote) => task(&mut remote),
                None => idle.ok_or_else(|| "无法检查远端进度".into()),
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Operation {
    Connect {
        target: Target,
        credentials: Option<Credentials>,
        manual: bool,
    },
    Mode {
        manual: bool,
    },
    Forget {
        target: Target,
    },
}

fn connect(
    store: &mut Store,
    account: &str,
    target: Target,
    credentials: Option<Credentials>,
    manual: bool,
) -> Result<()> {
    let target = target.normalized()?;
    let key = target.key()?;
    let known = store.known(&key)?;
    let account = credential(account, &key);
    let replace = credentials.is_some();
    let previous = if replace && known.is_some() {
        token::get(&account).ok()
    } else {
        None
    };
    let value = match credentials {
        Some(keys) if target.provider == Provider::Worker => keys.secret.trim().to_owned(),
        Some(mut keys) => {
            // Rotating storage credentials never supplies or replaces a relay.
            keys.relay = previous
                .as_deref()
                .and_then(|value| serde_json::from_str::<Credentials>(value).ok())
                .and_then(|old| old.relay);
            serde_json::to_string(&keys)?
        }
        None if known.is_some() => token::get(&account)?,
        None => return Err("未保存此连接，请重新输入凭据".into()),
    };
    let cursor = known.as_ref().map_or(0, |(_, cursor)| *cursor);
    let workspace = known.as_ref().map(|(workspace, _)| workspace.as_str());
    // A failed probe, expired key or different remote vault leaves the active
    // connection intact. Only the explicit connection flow initializes a new vault.
    let page = Endpoint::new(target, &value, workspace)?.verify(workspace, cursor)?;
    if cursor > 0 && page.changes.is_empty() {
        return Err("远端进度已回退，未切换连接".into());
    }
    if replace {
        token::set(&account, &value)?;
    }
    if let Err(error) = store.select(&key, &page.workspace, page.changes.is_empty(), manual) {
        if replace {
            if let Some(previous) = previous {
                token::set(&account, &previous)?;
            } else {
                token::clear(&account)?;
            }
        }
        return Err(error);
    }
    Ok(())
}

#[tauri::command]
pub async fn cloud_configure(
    app: AppHandle,
    vault_path: String,
    action: Operation,
) -> std::result::Result<(), String> {
    run(app, vault_path, move |_, store, account| match action {
        Operation::Connect {
            target,
            credentials,
            manual,
        } => connect(store, account, target, credentials, manual),
        Operation::Mode { manual } => store.set_manual(manual),
        Operation::Forget { target } => {
            let key = target.normalized()?.key()?;
            if store.profile()?.is_some_and(|(active, _)| active == key) {
                return Err("请先断开当前连接".into());
            }
            if store.known(&key)?.is_some() {
                token::clear(&credential(account, &key))?;
                store.forget(&key)?;
            }
            Ok(())
        }
    })
    .await
}

#[tauri::command]
pub async fn cloud_connect(
    app: AppHandle,
    vault_path: String,
    url: String,
    token: String,
) -> std::result::Result<(), String> {
    run(app, vault_path, move |_, store, account| {
        if store.profile()?.is_some() {
            return Err("请先断开当前连接".into());
        }
        let target = Target {
            provider: Provider::Worker,
            url,
            region: String::new(),
            bucket: String::new(),
        };
        let credentials = Credentials {
            secret: token,
            access: String::new(),
            session: String::new(),
            relay: None,
        };
        connect(store, account, target, Some(credentials), false)
    })
    .await
}

#[tauri::command]
pub async fn cloud_disconnect(
    app: AppHandle,
    vault_path: String,
) -> std::result::Result<(), String> {
    run(app, vault_path, |_, store, account| {
        if let Some((url, _)) = store.profile()? {
            token::clear(&credential(account, &url))?;
        }
        store.disconnect()
    })
    .await
}

#[tauri::command]
pub async fn cloud_sync(
    app: AppHandle,
    vault_path: String,
    poll: bool,
    paths: Option<Vec<PathBuf>>,
) -> std::result::Result<Report, String> {
    run(app, vault_path, move |root, store, account| {
        connected(store, account, poll.then(Report::default), |remote| {
            Engine {
                root,
                store,
                remote,
            }
            .run(if poll { Scan::Poll } else { paths.map_or(Scan::Full, Scan::Changed) })
        })
    })
    .await
}

#[tauri::command]
pub async fn cloud_relay(
    app: AppHandle,
    vault_path: String,
    target: Target,
    action: RelayAction,
) -> std::result::Result<Option<String>, String> {
    run(app, vault_path, move |_, store, account| {
        if target.provider == Provider::Worker {
            return Err("Worker 已内置变更通知".into());
        }
        let key = target.normalized()?.key()?;
        if store.profile()?.is_none_or(|(active, _)| active != key) {
            return Err("连接已切换，请重新打开通知设置".into());
        }
        let account = credential(account, &key);
        let mut keys: Credentials = serde_json::from_str(&token::get(&account)?)?;
        match action {
            RelayAction::Status => return Ok(keys.relay.map(|relay| relay.url)),
            RelayAction::Disable => keys.relay = None,
            RelayAction::Enable { url, token } => {
                if [&keys.secret, &keys.access, &keys.session]
                    .iter()
                    .any(|s| s.trim() == token.trim())
                {
                    return Err("请使用独立通知令牌，不能使用存储凭据".into());
                }
                keys.relay = Some(Relay::verified(&url, &token)?);
            }
        }
        token::set(&account, &serde_json::to_string(&keys)?)?;
        Ok(keys.relay.map(|relay| relay.url))
    })
    .await
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RelayAction {
    Status,
    Enable { url: String, token: String },
    Disable,
}

#[tauri::command]
pub async fn cloud_wait(
    app: AppHandle,
    vault_path: String,
    target: Target,
) -> std::result::Result<Signal, String> {
    let (endpoint, workspace, cursor) = run(app, vault_path, move |_, store, account| {
        let target = target.normalized()?;
        let key = target.key()?;
        let (workspace, cursor) = store.automatic(&key)?.ok_or("此连接未启用自动同步")?;
        let value = token::get(&credential(account, &key))?;
        let endpoint = Endpoint::new(target, &value, Some(&workspace))?;
        Ok((endpoint, workspace, cursor))
    })
    .await?;
    // Never hold SYNC, a SQLite handle or a file lock while waiting. A local
    // save, a switch, or a manual sync can finish before this request returns.
    tauri::async_runtime::spawn_blocking(move || endpoint.wait(&workspace, cursor))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cloud_history(
    app: AppHandle,
    vault_path: String,
    before: Option<i64>,
) -> std::result::Result<Vec<Version>, String> {
    run(app, vault_path, move |_, store, account| {
        connected(store, account, None, |remote| remote.history(before))
    })
    .await
}

#[tauri::command]
pub async fn cloud_restore(
    app: AppHandle,
    vault_path: String,
    seq: i64,
    hash: String,
) -> std::result::Result<String, String> {
    run(app, vault_path, move |root, store, account| {
        connected(store, account, None, |remote| {
            Engine {
                root,
                store,
                remote,
            }
            .restore(seq, &hash)
        })
    })
    .await
}
