import { useEffect, useRef, useState, type ReactNode } from "react";
import { addRecent, folderBase, placeOf, type FolderCheck, type FolderProject, type FolderWords, type RecentProject } from "../lib/folders.js";
import { checkFolder, openWorkspaceFolder, recentWorkspaces, setRecentMenu, setUpWorkspace } from "../storage.js";
import { RecentList } from "./RecentList.js";
import { SetupSheet } from "./SetupSheet.js";

const RECENT_KEY = "limn:recent";

const WORDS: FolderWords = {
  app: "Limn",
  noun: "workspace",
  adds: "Setting it up adds folders for boards and cards, and a hidden .workspace folder for settings. Your files stay as they are."
};

function readRecent(): RecentProject[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((item) => typeof item?.path === "string" && typeof item?.name === "string") : [];
  } catch {
    return [];
  }
}

interface Options {
  /** Open a folder; true once its board is showing. */
  onOpen: (path: string) => Promise<boolean>;
  /** Pick a folder and open it; the path that opened, or null. */
  onPick: () => Promise<string | null>;
  onError: (message: string) => void;
}

export interface WorkspaceFolders {
  /** The workspace in a folder. Null when it isn't one yet (the setup sheet is showing). Throws when the folder is gone. */
  check: (path: string) => Promise<FolderProject | null>;
  /** Put a workspace that just opened at the top of the list. */
  opened: (project: FolderProject) => void;
  /** The active workspace's name as it is now, after a rename. */
  renamed: (path: string, name: string) => void;
  /** Tabs from the last launch, by the names they had. New to the list: added at its end. */
  restore: (paths: string[]) => Array<{ path: string; name: string }>;
  /** File › Open Recent, by its place in the list. */
  openAt: (index: number) => void;
  recentList: ReactNode;
  setupSheet: ReactNode;
}

/** Every way into a workspace looks at the folder first: Limn writes into one
 *  only after someone sets it up. Also the workspaces opened on this computer,
 *  for the welcome screen and File › Open Recent. */
export function useWorkspaceFolders({ onOpen, onPick, onError }: Options): WorkspaceFolders {
  const [recent, setRecentState] = useState(readRecent);
  const recentRef = useRef(recent);
  const [sheet, setSheet] = useState<FolderCheck | null>(null);

  function setRecent(list: RecentProject[]) {
    recentRef.current = list;
    setRecentState(list);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    } catch { /* Blocked storage: the list lasts until Limn closes. */ }
  }

  // The menu shows names; two workspaces with one name also say where they are.
  useEffect(() => {
    const names = recent.map((r) => (recent.some((o) => o !== r && o.name === r.name) ? `${r.name} (${placeOf(r.path)})` : r.name));
    void setRecentMenu(names).catch(() => undefined);
  }, [recent]);

  async function check(path: string): Promise<FolderProject | null> {
    const found = await checkFolder(path);
    if (found.state === "missing") {
      const name = recentRef.current.find((r) => r.path === path)?.name ?? found.project.name;
      throw new Error(`Can't find “${name}”. Check that its drive is connected and the folder is still synced.`);
    }
    setSheet(found.state === "ready" ? null : found);
    return found.state === "ready" ? found.project : null;
  }

  async function locate(r: RecentProject) {
    const path = await onPick();
    const found = recentRef.current.find((o) => o.path === path);
    // The same workspace in its new place takes over the old entry.
    if (found && path !== r.path && found.name === r.name) setRecent(recentRef.current.filter((o) => o.path !== r.path));
  }

  return {
    check,
    opened: (project) => setRecent(addRecent(recentRef.current, project)),
    renamed(path, name) {
      if (recentRef.current.some((r) => r.path === path && r.name !== name)) {
        setRecent(recentRef.current.map((r) => (r.path === path ? { ...r, name } : r)));
      }
    },
    restore(paths) {
      const known = recentRef.current;
      const tabs = paths.map((path) => ({ path, name: known.find((r) => r.path === path)?.name ?? folderBase(path) }));
      const missing = tabs.filter((tab) => !known.some((r) => r.path === tab.path));
      if (missing.length > 0) setRecent([...known, ...missing].slice(0, 12));
      return tabs;
    },
    openAt(index) {
      const r = recentRef.current[index];
      if (r) void onOpen(r.path);
    },
    recentList: (
      <RecentList
        title="Recent workspaces"
        recent={recent}
        look={recentWorkspaces}
        onOpen={(path) => void onOpen(path)}
        onLocate={(r) => void locate(r)}
        onRemove={(path) => setRecent(recentRef.current.filter((r) => r.path !== path))}
        onReveal={(path) => void openWorkspaceFolder(path).catch((reason) => onError(String(reason)))}
      />
    ),
    setupSheet: sheet && (
      <SetupSheet
        key={sheet.project.path}
        check={sheet}
        words={WORDS}
        primary="primary"
        onOpen={(path) => void onOpen(path)}
        onSetUp={async (name) => {
          await setUpWorkspace(sheet.project.path, name);
          await onOpen(sheet.project.path);
        }}
        onPick={() => void onPick()}
        onRetry={() => void onOpen(sheet.project.path)}
        onClose={() => setSheet(null)}
      />
    )
  };
}
