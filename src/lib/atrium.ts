import type { AtriumLink, Board, Member, WorkspaceSettings } from "../types";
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
  /** The verified email you signed in to this workspace with, if any. */
  email?: string;
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{1,63}$/;

/** Lowercased, trimmed email, or "" when it isn't one. */
export function cleanEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && EMAIL.test(email) ? email : "";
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
      const email = cleanEmail(w.email);
      return [email ? { id: w.id, name: w.name, channels, email } : { id: w.id, name: w.name, channels }];
    });
  } catch {
    return [];
  }
}

function person(m: Member): { id: string; name: string; email?: string } {
  const email = cleanEmail(m.email);
  return email ? { id: m.id, name: m.name, email } : { id: m.id, name: m.name };
}

/** Your Atrium sign-in email for this vault: the linked workspace's, else the
 *  one email all of Atrium's workspaces on this computer share. */
export function atriumEmailFor(settings: WorkspaceSettings | null, workspaces: AtriumWorkspace[]): string {
  const linked = settings?.atrium ? workspaces.find((w) => w.id === settings.atrium?.workspaceId)?.email : "";
  if (linked) return linked;
  const all = [...new Set(workspaces.map((w) => w.email).filter((e): e is string => !!e))];
  return all.length === 1 ? all[0] : "";
}

/** The one member whose email is your Atrium email, or null. */
export function memberForEmail(members: Member[], email: string): Member | null {
  if (!email) return null;
  const hits = members.filter((m) => cleanEmail(m.email) === email);
  return hits.length === 1 ? hits[0] : null;
}

export interface LimnVaultEntry {
  id: string;
  name: string;
  path: string;
  me: { id: string; name: string; email?: string } | null;
  atrium: { workspace: string; channel: string } | null;
  /** This vault's boards, so another app (Cerno) can offer one to put a card on. */
  boards?: { id: string; name: string }[];
}

export function vaultEntry(path: string, settings: WorkspaceSettings, name: string, me: Member | null, boards: Board[] = []): LimnVaultEntry {
  const linked = settings.atrium && settings.workspaceId ? settings.atrium : null;
  return {
    id: settings.workspaceId ?? "",
    name,
    path,
    me: me ? person(me) : null,
    atrium: linked ? { workspace: linked.workspaceId, channel: linked.channelId } : null,
    boards: boards.map((board) => ({ id: board.id, name: board.name }))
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
