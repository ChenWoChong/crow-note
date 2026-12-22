use super::{remote::Version, store::database, Engine, Remote, Report, Result, Store};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

static SYNC: Mutex<()> = Mutex::new(());
static WATCHER: Mutex<Option<RecommendedWatcher>> = Mutex::new(None);

#[cfg(target_os = "macos")]
mod token {
    use super::Result;
    use security_framework::passwords::*;
    const SERVICE: &str = "com.wochong.crownote.sync";
    pub fn get(account: &str) -> Result<String> {
        Ok(String::from_utf8(get_generic_password(SERVICE, account)?)?)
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

#[cfg(not(target_os = "macos"))]
mod token {
    use super::Result;
    pub fn get(_: &str) -> Result<String> {
        Err("云同步需要 macOS 钥匙串".into())
    }
    pub fn set(_: &str, _: &str) -> Result<()> {
        Err("云同步需要 macOS 钥匙串".into())
    }
    pub fn clear(_: &str) -> Result<()> {
        Ok(())
    }
}

pub fn existing_store(app: &AppHandle, root: &Path) -> Result<Option<Store>> {
    let path = database(&app.path().app_data_dir()?, root)?;
    path.try_exists()?.then(|| Store::open(&path)).transpose()
}

fn watch(app: AppHandle, root: &Path) -> Result<RecommendedWatcher> {
    let vault = root.to_owned();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let Ok(event) = result else { return };
        if !event.kind.is_access()
            && event.paths.iter().any(|path| {
                path.ends_with(super::LABELS)
                    || path.starts_with(vault.join(".crow-note/assets"))
                    || crate::commands::vault::is_markdown_file(path)
            })
        {
            let _ = app.emit("crow-vault-changed", &vault);
        }
    })?;
    watcher.watch(root, RecursiveMode::Recursive)?;
    Ok(watcher)
}

#[tauri::command]
pub fn cloud_status(app: AppHandle, vault_path: String) -> std::result::Result<Option<String>, String> {
    let status = || -> Result<_> {
        let root = Path::new(&vault_path);
        let mut watcher = WATCHER.lock().unwrap();
        *watcher = None;
        let Some(store) = existing_store(&app, root)? else {
            return Ok(None);
        };
        let Some((url, _)) = store.profile()? else {
            return Ok(None);
        };
        *watcher = Some(watch(app, root)?);
        Ok(Some(url))
    };
    status().map_err(|e| e.to_string())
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
        if !root.is_dir() {
            return Err("本地笔记库不可用".into());
        }
        let file = database(&app.path().app_data_dir()?, root)?;
        let mut store = Store::open(&file)?;
        task(root, &mut store, file.file_stem().unwrap().to_str().unwrap())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

// A changed endpoint in the local database cannot forward an existing token.
fn credential(vault: &str, url: &str) -> String {
    super::digest(format!("{vault}:{url}"))
}

fn connected(store: &Store, account: &str) -> Result<Remote> {
    let (url, workspace) = store.profile()?.ok_or("未连接云同步")?;
    Remote::new(&url, &token::get(&credential(account, &url))?, workspace)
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
        let remote = Remote::new(&url, &token, String::new())?;
        let page = remote.changes(0)?;
        let key = credential(account, &remote.url);
        token::set(&key, token.trim())?;
        if let Err(error) = store.connect(&remote.url, &page.workspace, page.changes.is_empty()) {
            let _ = token::clear(&key);
            return Err(error);
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn cloud_disconnect(app: AppHandle, vault_path: String) -> std::result::Result<(), String> {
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
) -> std::result::Result<Report, String> {
    run(app, vault_path, move |root, store, account| {
        let remote = connected(store, account)?;
        Engine {
            root,
            store,
            remote: &remote,
        }
        .run(poll)
    })
    .await
}

#[tauri::command]
pub async fn cloud_history(
    app: AppHandle,
    vault_path: String,
    before: Option<i64>,
) -> std::result::Result<Vec<Version>, String> {
    run(app, vault_path, move |_, store, account| {
        connected(store, account)?.history(before)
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
        let remote = connected(store, account)?;
        Engine {
            root,
            store,
            remote: &remote,
        }
        .restore(seq, &hash)
    })
    .await
}
