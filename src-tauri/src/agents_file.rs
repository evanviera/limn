// Keeps an `AGENTS.md` in every workspace that teaches AI agents how to read
// and edit the vault's files without breaking the app (see `vault_agents.md`).
//
// Limn owns only a marked section of the file, so people can keep their own
// notes around it. The marker carries the app version that wrote it: a newer
// Limn refreshes the section, an older one never downgrades it, so two
// computers on different versions don't fight over a shared folder. The file
// is only written when its content would actually change.

use super::atomic_write;
use std::{fs, path::Path};

const GUIDE: &str = include_str!("vault_agents.md");
const MARKER_PREFIX: &str = "<!-- limn-agents ";
const MARKER_SUFFIX: &str = ": Limn keeps this section up to date. Add your own notes outside it. -->";
const END_MARKER: &str = "<!-- /limn-agents -->";

pub const AGENTS_FILE: &str = "AGENTS.md";
// Claude Code reads CLAUDE.md rather than AGENTS.md; this one-line file points
// it at the guide. Created only when missing, never changed afterwards.
const CLAUDE_FILE: &str = "CLAUDE.md";
const CLAUDE_POINTER: &str = "@AGENTS.md\n";

pub fn managed_section(version: &str) -> String {
    format!("{MARKER_PREFIX}{version}{MARKER_SUFFIX}\n{}\n{END_MARKER}\n", GUIDE.trim_end())
}

// Write or refresh the guide. Best effort: a read-only or offline folder must
// never stop a workspace from opening, so errors are swallowed.
pub fn ensure_agents_files(root: &Path) {
    let _ = ensure_agents_file(root, env!("CARGO_PKG_VERSION"));
    let claude = root.join(CLAUDE_FILE);
    if !claude.exists() {
        let _ = atomic_write(&claude, CLAUDE_POINTER.to_string());
    }
}

pub fn ensure_agents_file(root: &Path, version: &str) -> Result<(), String> {
    let path = root.join(AGENTS_FILE);
    let current = if path.exists() {
        Some(fs::read_to_string(&path).map_err(|error| error.to_string())?)
    } else {
        None
    };
    if let Some(next) = next_agents_content(current.as_deref(), version) {
        atomic_write(&path, next)?;
    }
    Ok(())
}

// The new file content, or None when the file should be left as it is.
pub fn next_agents_content(current: Option<&str>, version: &str) -> Option<String> {
    let section = managed_section(version);
    let Some(current) = current else {
        return Some(section);
    };

    let Some(start) = current.find(MARKER_PREFIX) else {
        // Someone's own AGENTS.md: keep it and add Limn's section below.
        let separator = if current.is_empty() || current.ends_with("\n\n") {
            ""
        } else if current.ends_with('\n') {
            "\n"
        } else {
            "\n\n"
        };
        return Some(format!("{current}{separator}{section}"));
    };

    let after_prefix = &current[start + MARKER_PREFIX.len()..];
    let written_by = after_prefix
        .split(|c: char| c == ':' || c.is_whitespace())
        .next()
        .unwrap_or("");
    if compare_versions(written_by, version) == std::cmp::Ordering::Greater {
        return None;
    }

    let end = current[start..]
        .find(END_MARKER)
        .map(|offset| {
            let mut end = start + offset + END_MARKER.len();
            if current[end..].starts_with('\n') {
                end += 1;
            }
            end
        })
        .unwrap_or(current.len());
    let next = format!("{}{}{}", &current[..start], section, &current[end..]);
    (next != current).then_some(next)
}

fn compare_versions(left: &str, right: &str) -> std::cmp::Ordering {
    let parse = |value: &str| -> Vec<u64> {
        value
            .split('.')
            .map(|part| part.parse::<u64>().unwrap_or(0))
            .collect()
    };
    let (left, right) = (parse(left), parse(right));
    for index in 0..left.len().max(right.len()) {
        let ordering = left
            .get(index)
            .unwrap_or(&0)
            .cmp(right.get(index).unwrap_or(&0));
        if ordering != std::cmp::Ordering::Equal {
            return ordering;
        }
    }
    std::cmp::Ordering::Equal
}
