mod commands;
mod models;
mod sync;

use commands::vault::{
    delete_label, delete_note_forever, empty_trash, get_default_vault, load_workspace,
    rename_label, save_labels, save_note, save_note_image,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            sync::cloud_disconnect,
            sync::cloud_sync,
            sync::cloud_history,
            sync::cloud_restore,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Crow Note");
}
