mod commands;
mod models;
mod sync;

use commands::vault::{
    delete_label, delete_note_forever, empty_trash, get_default_vault, load_workspace,
    rename_label, save_labels, save_note_image,
    catalog::{load_catalog, read_notes, refresh_catalog, save_note, search_catalog},
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // A mouse can also give WebKit a permanent gutter in Automatic mode.
    // Only an explicit Always preference should keep our thumbs visible.
    #[cfg(target_os = "macos")]
    let builder = builder.on_page_load(|view, page| {
        if page.event() == tauri::webview::PageLoadEvent::Finished
            && std::process::Command::new("/usr/bin/defaults")
                .args(["read", "-g", "AppleShowScrollBars"])
                .output()
                .is_ok_and(|out| out.status.success() && out.stdout.trim_ascii() == b"Always")
        {
            let _ = view.eval("document.documentElement.dataset.scrollbarsAlways = ''");
        }
    });
    #[cfg(all(target_os = "ios", target_abi = "sim"))]
    let builder = builder.setup(|app| {
        use tauri::Manager;
        if let Ok(root) = app.path().app_data_dir() {
            if let Err(error) = commands::vault::ios_demo::prepare(&root) {
                eprintln!("无法准备演示库: {error}");
            }
        }
        Ok(())
    });
    builder
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_default_vault,
            load_workspace,
            load_catalog,
            read_notes,
            refresh_catalog,
            search_catalog,
            save_note,
            delete_note_forever,
            empty_trash,
            save_labels,
            rename_label,
            delete_label,
            save_note_image,
            sync::cloud_status,
            sync::cloud_connect,
            sync::cloud_profiles,
            sync::cloud_configure,
            sync::cloud_disconnect,
            sync::cloud_sync,
            sync::cloud_wait,
            sync::cloud_relay,
            sync::cloud_history,
            sync::cloud_restore,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Crow Note");
}
