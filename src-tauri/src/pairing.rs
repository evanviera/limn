//! Forme pairing: Forme apps on one computer find each other through a small
//! folder in the system's app-data folder (`Forme/`). Nothing in it leaves
//! the computer, and it never holds keys. See docs/forme-pairing.md.
//!
//!   apps/<app>.json          each app's "here I am" card
//!   notes/<app>/<name>.json  notes another Forme app left for <app>
//!
//! Limn writes its own card, reads Atrium's, and leaves notes for Atrium.

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_CARD: u64 = 1024 * 1024;
const MAX_NOTE: usize = 64 * 1024;

pub fn is_app_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 20 && s.bytes().all(|b| b.is_ascii_lowercase())
}

/// Another app's card, if that app has run on this computer.
pub fn read_card(dir: &Path, app: &str) -> Option<String> {
    if !is_app_name(app) {
        return None;
    }
    let path = dir.join("apps").join(format!("{app}.json"));
    let meta = fs::metadata(&path).ok()?;
    if !meta.is_file() || meta.len() > MAX_CARD {
        return None;
    }
    fs::read_to_string(path).ok()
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
