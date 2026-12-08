// Device-local display preferences. These affect how Limn is laid out, not the
// shared workspace data, so localStorage keeps each person's setup independent.

export type BoardDisplayPreference = "compactCards" | "compactCompleted" | "compactSteps" | "quietMode" | "collapseCompletedSteps";
export const BOARD_DISPLAY_CHANGE_EVENT = "limn-board-display-change";

const BOARD_DISPLAY_KEYS: Record<BoardDisplayPreference, string> = {
  compactCards: "limn-board-compact-cards",
  compactCompleted: "limn-board-compact-completed",
  // Retain the existing setting: on means one step plus the remaining count.
  compactSteps: "limn-board-show-more-steps",
  // Quiet mode: neutral avatars, status as small dots, links as plain text.
  quietMode: "limn-quiet-mode",
  // On by default: done steps fold into a "N completed" group on each card.
  collapseCompletedSteps: "limn-board-collapse-completed-steps"
};
const BOARD_DISPLAY_DEFAULTS: Partial<Record<BoardDisplayPreference, boolean>> = { collapseCompletedSteps: true };
const COLLAPSED_BOARD_GROUPS_KEY_PREFIX = "limn-collapsed-board-groups:";
const CARD_EDITOR_SIDE_WIDTH_KEY = "limn-card-editor-side-width";

function isE2eReset(): boolean {
  return import.meta.env.DEV && new URLSearchParams(window.location.search).has("resetLimnE2e");
}

function readItem(key: string): string | null {
  try {
    if (isE2eReset()) {
      localStorage.removeItem(key);
    }
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A blocked localStorage should only make the preference non-persistent.
  }
}

export function readBoardDisplayPreference(preference: BoardDisplayPreference): boolean {
  const raw = readItem(BOARD_DISPLAY_KEYS[preference]);
  return raw === null ? BOARD_DISPLAY_DEFAULTS[preference] ?? false : raw === "true";
}

export function writeBoardDisplayPreference(preference: BoardDisplayPreference, enabled: boolean): void {
  let changed = true;
  try {
    changed = localStorage.getItem(BOARD_DISPLAY_KEYS[preference]) !== String(enabled);
  } catch { /* Keep live display options working even when storage is blocked. */ }
  writeItem(BOARD_DISPLAY_KEYS[preference], String(enabled));
  if (changed) window.dispatchEvent(new CustomEvent(BOARD_DISPLAY_CHANGE_EVENT, { detail: { preference, enabled } }));
}

function collapsedBoardGroupsKey(workspacePath: string): string {
  return `${COLLAPSED_BOARD_GROUPS_KEY_PREFIX}${workspacePath}`;
}

export function readCollapsedBoardGroupIds(workspacePath: string): Set<string> {
  if (!workspacePath) {
    return new Set();
  }
  const raw = readItem(collapsedBoardGroupsKey(workspacePath));
  if (!raw) {
    return new Set();
  }
  try {
    const ids = JSON.parse(raw);
    return Array.isArray(ids) ? new Set(ids.filter((id): id is string => typeof id === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export function writeCollapsedBoardGroupIds(workspacePath: string, groupIds: Set<string>): void {
  if (!workspacePath) {
    return;
  }
  writeItem(collapsedBoardGroupsKey(workspacePath), JSON.stringify([...groupIds]));
}

// Overview has its own category/board folds; collapsing it never hides boards
// in the sidebar or changes another member's workspace files.
export function readOverviewCollapsedIds(workspacePath: string): Set<string> {
  const raw = readItem(`limn-overview-collapsed:${workspacePath}`);
  try {
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? new Set(ids.filter((id): id is string => typeof id === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export function writeOverviewCollapsedIds(workspacePath: string, ids: Set<string>): void {
  writeItem(`limn-overview-collapsed:${workspacePath}`, JSON.stringify([...ids]));
}

export function readCardEditorSideWidth(fallback: number, minimum: number, maximum: number): number {
  const raw = readItem(CARD_EDITOR_SIDE_WIDTH_KEY);
  const parsed = raw === null ? fallback : Number(raw);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(minimum, Math.round(parsed)));
}

export function writeCardEditorSideWidth(width: number): void {
  writeItem(CARD_EDITOR_SIDE_WIDTH_KEY, String(Math.round(width)));
}

const CALENDAR_MODE_KEY = "limn-calendar-mode";
const CALENDAR_SHOW_DONE_KEY = "limn-calendar-show-done";

export function readCalendarMode(): "month" | "week" {
  return readItem(CALENDAR_MODE_KEY) === "week" ? "week" : "month";
}

export function writeCalendarMode(mode: "month" | "week"): void {
  writeItem(CALENDAR_MODE_KEY, mode);
}

export function readCalendarShowDone(): boolean {
  return readItem(CALENDAR_SHOW_DONE_KEY) === "true";
}

export function writeCalendarShowDone(show: boolean): void {
  writeItem(CALENDAR_SHOW_DONE_KEY, String(show));
}
