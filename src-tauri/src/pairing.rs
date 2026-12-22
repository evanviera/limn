//! Forme pairing: Forme apps on one computer find each other through a small
//! folder in the system's app-data folder (`Forme/`). Nothing in it leaves
//! the computer, and it never holds keys. See docs/forme-pairing.md.
//!
//!   apps/<app>.json          each app's "here I am" card
//!   notes/<app>/<name>.json  notes another Forme app left for <app>
//!   files/<name>             pictures a note points to
//!
//! Limn writes its own card, reads Atrium's, leaves notes for Atrium, and makes
//! cards from the notes Cerno leaves for it.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_CARD: u64 = 1024 * 1024;
const MAX_NOTE: usize = 64 * 1024;
const MAX_PICTURE: u64 = 64 * 1024 * 1024;
/// Read at most this many notes at a time.
const MAX_NOTES: usize = 50;

pub fn is_app_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 20 && s.bytes().all(|b| b.is_ascii_lowercase())
}

/// A plain file name with this ending: `[A-Za-z0-9_-]{1,80}<ending>`.
fn is_plain_name(s: &str, ending: &str) -> bool {
    s.strip_suffix(ending).is_some_and(|stem| {
        !stem.is_empty()
            && stem.len() <= 80
            && stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })
}

fn read_small(path: &Path, max: u64) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > max {
        return None;
    }
    fs::read_to_string(path).ok()
}

/// Another app's card, if that app has run on this computer.
pub fn read_card(dir: &Path, app: &str) -> Option<String> {
    if !is_app_name(app) {
        return None;
    }
    read_small(&dir.join("apps").join(format!("{app}.json")), MAX_CARD)
}

/// Write a whole file through a dot-file and a rename, so readers never see half of it.
fn write_whole(folder: &Path, name: &str, text: &str) -> Result<(), String> {
    fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let tmp = folder.join(format!(".{name}.tmp"));
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, folder.join(name)).map_err(|e| e.to_string())
}

/// Write this app's own card.
pub fn write_card(dir: &Path, app: &str, text: &str) -> Result<(), String> {
    if !is_app_name(app) || text.len() as u64 > MAX_CARD {
        return Err("Not a card".into());
    }
    write_whole(&dir.join("apps"), &format!("{app}.json"), text)
}

/// Leave a note for another app. Names sort by time: `<ms>-<n>.json`.
pub fn send_note(dir: &Path, to: &str, text: &str) -> Result<String, String> {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    if !is_app_name(to) || text.len() > MAX_NOTE {
        return Err("Not a note".into());
    }
    let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let name = format!("{ms:013}-{}-{:06}.json", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed));
    write_whole(&dir.join("notes").join(to), &name, text)?;
    Ok(name)
}

/// Notes left for `app` (name, text), oldest first. Odd files are skipped, not read.
pub fn read_notes(dir: &Path, app: &str) -> Vec<(String, String)> {
    if !is_app_name(app) {
        return vec![];
    }
    let folder = dir.join("notes").join(app);
    let Ok(entries) = fs::read_dir(&folder) else {
        return vec![];
    };
    let mut names: Vec<String> = entries
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| is_plain_name(name, ".json"))
        .collect();
    names.sort();
    names.truncate(MAX_NOTES);
    names
        .into_iter()
        .filter_map(|name| read_small(&folder.join(&name), MAX_NOTE as u64).map(|text| (name, text)))
        .collect()
}

/// The picture a note points to: a PNG directly in `files/`, or None when it's
/// not there (or isn't one).
pub fn picture(dir: &Path, name: &str) -> Option<PathBuf> {
    if !is_plain_name(name, ".png") {
        return None;
    }
    let path = dir.join("files").join(name);
    let meta = fs::symlink_metadata(&path).ok()?;
    (meta.is_file() && meta.len() <= MAX_PICTURE).then_some(path)
}

fn remove(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Remove a note that has been handled, and the picture it pointed to.
pub fn note_done(dir: &Path, app: &str, name: &str, picture_name: Option<&str>) -> Result<(), String> {
    if !is_app_name(app) || !is_plain_name(name, ".json") {
        return Err("Not a note".into());
    }
    if let Some(path) = picture_name.and_then(|name| picture(dir, name)) {
        remove(&path)?;
    }
    remove(&dir.join("notes").join(app).join(name))
}
