//! Which folder is a workspace: looking at one before anything is written,
//! setting one up, and the recent workspaces (welcome screen and File › Open
//! Recent). The look itself is in `folders.rs`, shared with Locus and Cerno.

use crate::{display_err, folders, init_workspace_named, workspace_root};
use std::path::Path;
use tauri::{
    menu::{MenuItemBuilder, Submenu},
    AppHandle, Manager, Wry,
};

async fn blocking<T: Send + 'static>(run: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(run).await.map_err(display_err)
}

/// Is this folder a workspace, or is one right above or below it? Reads only.
#[tauri::command]
pub async fn check_folder(path: String) -> Result<folders::FolderCheck, String> {
    blocking(move || folders::check(&folders::LIMN, Path::new(&path), folders::home().as_deref())).await
}

#[tauri::command]
pub async fn recent_workspaces(paths: Vec<String>) -> Result<Vec<Option<folders::Project>>, String> {
    blocking(move || folders::recent(&folders::LIMN, &paths)).await
}

/// Make a folder a workspace, with a name for the team.
#[tauri::command]
pub async fn set_up_workspace(path: String, name: String) -> Result<(), String> {
    let name = folders::clean_name(&name)?;
    blocking(move || {
        if !Path::new(&path).is_dir() {
            return Err("That folder is no longer on disk.".to_string());
        }
        init_workspace_named(&path, Some(&name))
    })
    .await?
}

/// Loading never makes a workspace. Writing into a folder nobody set up, or
/// into the empty place of a drive that isn't connected, would start a second one.
pub fn ensure_workspace(path: &str) -> Result<(), String> {
    let root = workspace_root(path)?;
    let project = folders::project(&folders::LIMN, &root);
    if !root.is_dir() {
        return Err(format!(
            "Can't find “{}”. Check that its drive is connected and the folder is still synced.",
            project.name
        ));
    }
    if !folders::is_ready(&folders::LIMN, &root) {
        return Err(format!("“{}” isn't set up as a Limn workspace, or is still syncing.", project.name));
    }
    Ok(())
}

/// File › Open Recent, kept so its items can follow the list.
pub struct RecentMenu(pub Submenu<Wry>);

/// Show these workspaces in File › Open Recent, in order. Picking one sends
/// `recent:<its place in the list>` as a menu command.
#[tauri::command]
pub fn set_recent_menu(app: AppHandle, names: Vec<String>) -> Result<(), String> {
    let Some(menu) = app.try_state::<RecentMenu>() else {
        return Ok(());
    };
    fill_recent(&app, &menu.0, &names).map_err(display_err)
}

pub fn fill_recent(app: &AppHandle, menu: &Submenu<Wry>, names: &[String]) -> tauri::Result<()> {
    while menu.remove_at(0)?.is_some() {}
    for (index, name) in names.iter().enumerate() {
        // A single & would underline the next letter instead of showing.
        let label = name.replace('&', "&&");
        menu.append(&MenuItemBuilder::with_id(format!("limn:recent:{index}"), label).build(app)?)?;
    }
    if names.is_empty() {
        menu.append(&MenuItemBuilder::with_id("limn-no-recent", "No Recent Workspaces").enabled(false).build(app)?)?;
    }
    Ok(())
}
