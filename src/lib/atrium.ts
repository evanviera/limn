import type { AtriumLink, Member, WorkspaceSettings } from "../types";
import type { SlackNotificationKey } from "./constants";

// Forme pairing with Atrium (docs/forme-pairing.md). Limn on this computer
// keeps a small card in the shared `Forme/` folder (which workspaces are open
// here, who you are in each, which are linked to an Atrium channel) and, when
// something happens on a linked workspace, leaves a note for Atrium. Atrium
// writes the message itself and posts it as you. Pure helpers only; the IPC
// lives in storage.ts and the wiring in useAtriumPairing.ts.

export const PAIRING_FORMAT = 1;

export interface AtriumWorkspace {
  id: string;
  name: string;
  channels: { id: string; name: string }[];
}

/** Atrium's card: its workspaces and channels. [] when Atrium hasn't run here. */
export function parseAtriumCard(text: string | null): AtriumWorkspace[] {
  if (!text) return [];
  try {
    const card = JSON.parse(text) as { app?: unknown; workspaces?: unknown };
    if (card.app !== "atrium" || !Array.isArray(card.workspaces)) return [];
    return card.workspaces.flatMap((raw) => {
      const w = raw as Partial<AtriumWorkspace> | null;
      if (!w || typeof w.id !== "string" || typeof w.name !== "string") return [];
      const channels = Array.isArray(w.channels) ? w.channels.filter((c) => c && typeof c.id === "string" && typeof c.name === "string") : [];
      return [{ id: w.id, name: w.name, channels }];
    });
  } catch {
    return [];
  }
}

export interface LimnVaultEntry {
  id: string;
  name: string;
  path: string;
  me: { id: string; name: string } | null;
  atrium: { workspace: string; channel: string } | null;
}

export function vaultEntry(path: string, settings: WorkspaceSettings, name: string, me: Member | null): LimnVaultEntry {
  const linked = settings.atrium && settings.workspaceId ? settings.atrium : null;
  return {
    id: settings.workspaceId ?? "",
    name,
    path,
    me: me ? { id: me.id, name: me.name } : null,
    atrium: linked ? { workspace: linked.workspaceId, channel: linked.channelId } : null
  };
}

/** Limn's card with this workspace's entry updated. Only the active workspace
 *  is loaded, so the others keep what the card said, as long as they're still open. */
export function limnCardText(prev: string | null, entry: LimnVaultEntry, openPaths: string[]): string {
  let old: LimnVaultEntry[] = [];
  try {
    const card = prev ? JSON.parse(prev) : null;
    if (card && card.app === "limn" && Array.isArray(card.vaults)) old = card.vaults;
  } catch {
    // start over
  }
  const vaults = openPaths.map((path) => (path === entry.path ? entry : old.find((v) => v && v.path === path) ?? { id: "", name: "", path, me: null, atrium: null }));
  if (!openPaths.includes(entry.path)) vaults.push(entry);
  return `${JSON.stringify({ app: "limn", format: PAIRING_FORMAT, vaults }, null, 2)}\n`;
}

export type AtriumEvent = "assigned" | "completed" | "step" | "moved" | "mention";

const TOGGLE: Record<AtriumEvent, SlackNotificationKey | null> = {
  assigned: "cardAssigned",
  completed: "cardCompleted",
  step: "subtaskCompleted",
  // Moves are gated by the configured list names instead.
  moved: null,
  mention: "commentMentioned"
};

const person = (m: Member) => ({ id: m.id, name: m.name });

/** The note to leave for Atrium, or null when this workspace doesn't post
 *  there (not linked, or that kind of update is switched off). */
export function atriumNote(
  settings: WorkspaceSettings | null,
  event: AtriumEvent,
  cardId: string,
  by: Member | null,
  people: Member[],
  detail = "",
  now = Date.now()
): string | null {
  const link: AtriumLink | null = settings?.atrium ?? null;
  if (!settings || !link || !settings.workspaceId) return null;
  const toggle = TOGGLE[event];
  if (toggle && settings.slackNotifications?.[toggle] === false) return null;
  return JSON.stringify({
    format: PAIRING_FORMAT,
    from: "limn",
    vault: settings.workspaceId,
    workspace: link.workspaceId,
    channel: link.channelId,
    event,
    card: cardId,
    by: by ? person(by) : null,
    people: people.map(person),
    detail: detail.replace(/\s+/g, " ").trim().slice(0, 200),
    at: now
  });
}
