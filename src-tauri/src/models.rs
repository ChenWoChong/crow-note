use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub revision: Option<String>,
    pub path: String,
    pub file_name: String,
    pub title: String,
    pub content: String,
    pub color: String,
    pub pinned: bool,
    pub archived: bool,
    pub trashed: bool,
    pub is_checklist: bool,
    pub labels: Vec<String>,
    pub reminder: Option<String>,
    pub images: Vec<String>,
    pub order: Option<i64>,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteWorkspace {
    pub vault_path: String,
    pub labels: Vec<String>,
    pub notes: Vec<Note>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveNotePayload {
    pub id: Option<String>,
    pub revision: Option<String>,
    pub path: Option<String>,
    pub title: String,
    pub content: String,
    pub color: String,
    pub pinned: bool,
    pub archived: bool,
    pub trashed: bool,
    pub is_checklist: bool,
    pub labels: Vec<String>,
    pub reminder: Option<String>,
    pub images: Vec<String>,
    pub order: Option<i64>,
    pub created_at: Option<u64>,
}
