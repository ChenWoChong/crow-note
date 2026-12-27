use super::{replica, ASSETS_DIR};
use std::path::Path;

const DOCUMENT_ROOT: &str = concat!("Documents/", "crow-test-note");
const APP_DATA_ROOT: &str =
    "Library/Application Support/com.wochong.crownote.clone/Demo";
const ROOTS: [&str; 2] = [DOCUMENT_ROOT, APP_DATA_ROOT];

// App updates may move a data container, leaving otherwise valid attachments behind.
// Only the UUID may differ. Never guess the owner of a file from its basename alone.
fn container(path: &Path) -> Option<&Path> {
    path.ancestors().find(|ancestor| {
        ancestor
            .parent()
            .is_some_and(|p| p.ends_with("Containers/Data/Application"))
            && ancestor
                .file_name()
                .and_then(|s| s.to_str())
                .is_some_and(|s| uuid::Uuid::try_parse(s).is_ok())
    })
}

pub(super) fn resolve(note: &Path, images: &mut [String]) {
    let Some(current) = container(note) else {
        return;
    };
    let Some(root) = ROOTS
        .iter()
        .find(|root| note.starts_with(current.join(root)))
    else {
        return;
    };
    let vault = current.join(root);
    if vault.is_symlink() {
        return;
    }
    for image in images {
        let path = Path::new(image);
        let Some(old) = container(path) else { continue };
        if old == current
            || old.parent() != current.parent()
            || path
                .parent()
                .is_none_or(|p| p != old.join(root).join(ASSETS_DIR))
        {
            continue;
        }
        let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if let Ok(local) = replica::asset_path(&vault, name) {
            if local.is_file() {
                *image = local.to_string_lossy().into_owned();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use uuid::Uuid;

    #[test]
    fn only_current_library_assets_survive_a_container_move() {
        let base = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let parent = base.join("Containers/Data/Application");
        let current = parent.join(Uuid::new_v4().to_string());
        let old = parent.join(Uuid::new_v4().to_string());
        for root in ROOTS {
            let vault = current.join(root);
            let folder = vault.join(".crow-note/assets");
            fs::create_dir_all(&folder).unwrap();
            let image = folder.join("ink.png");
            fs::write(&image, b"sample").unwrap();
            let other = if root == ROOTS[0] { ROOTS[1] } else { ROOTS[0] };
            let original = [
                old.join(root).join(".crow-note/assets/ink.png"),
                old.join(other).join(".crow-note/assets/ink.png"),
                old.join(root).join(".crow-note/assets/lost.png"),
                old.join(root).join(".crow-note/assets/sub/ink.png"),
                old.join(root).join("ink.png"),
                base.join("ink.png"),
            ]
            .map(|p| p.to_string_lossy().into_owned());
            let mut paths = original.clone();
            let note = vault.join("folder/test.md");
            resolve(&note, &mut paths);
            assert_eq!(Path::new(&paths[0]), image);
            assert_eq!(&paths[1..], &original[1..]);
            #[cfg(unix)]
            {
                fs::rename(&image, folder.join("actual.png")).unwrap();
                std::os::unix::fs::symlink("actual.png", image).unwrap();
                let mut paths = original.clone();
                resolve(&note, &mut paths);
                assert_eq!(paths, original);
            }
        }
        fs::remove_dir_all(base).unwrap();
    }
}
