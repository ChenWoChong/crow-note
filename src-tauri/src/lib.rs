mod commands;
mod models;
mod sync;

use commands::vault::{
    delete_label, delete_note_forever, empty_trash, get_default_vault, load_workspace,
    rename_label, save_labels, save_note, save_note_image,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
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
        .expect("error while running crow-test-note");
}
