import type { Attachment, Board, Card } from "../types";
import type { LimnVaultEntry } from "./atrium";
import { compareBoardsByOrder } from "./ordering.js";

// Forme pairing with Cerno, the review app (docs/forme-pairing.md). Cerno on
// this computer leaves a note ("make a card from this review note"), with a
// picture of the frame. Limn checks it, makes the card itself and clears the
// note. Pure helpers only; the wiring is in useCernoNotes.ts.

/** A note nobody could act on (its workspace isn't open here) is dropped after this long. */
export const CERNO_NOTE_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export interface CernoCardNote {
  /** The workspace's id on Limn's card; "" when it has none yet. */
  vault: string;
  /** The workspace's folder, as Limn's card gave it. */
  path: string;
  /** The board to use; "" for the workspace's first board. */
  board: string;
  title: string;
  text: string;
  picture: string;
  /** Web link to the frame ("" when the note had none). */
  url: string;
  at: number;
}

const PICTURE = /^[A-Za-z0-9_-]{1,80}\.png$/;
const CERNO_LINK = /^cerno:\/\/open\/(project_[0-9a-f]{16})\/([0-9a-f]{16})(?:\?frame=(\d{1,9}))?$/;

/** cerno://open/<project>/<media>?frame=<n> as a web link, which works in a
 *  browser and for teammates too; "" when it isn't one. */
export function cernoWebLink(link: string): string {
  const match = CERNO_LINK.exec(link.trim());
  return match ? `https://forme.md/open/cerno/${match[1]}/${match[2]}${match[3] ? `?frame=${match[3]}` : ""}` : "";
}

/** The note, or null when it isn't a card note from Cerno. */
export function parseCernoCardNote(text: string): CernoCardNote | null {
  let raw: Record<string, unknown> | null = null;
  try {
    raw = JSON.parse(text) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  if (!raw || raw.from !== "cerno" || raw.event !== "card") return null;
  const field = (key: string, max: number) => (typeof raw[key] === "string" ? (raw[key] as string).slice(0, max) : "");
  const title = field("title", 400).replace(/\s+/g, " ").trim();
  const note: CernoCardNote = {
    vault: field("vault", 200),
    path: field("path", 4000),
    board: field("board", 200),
    title,
    text: field("text", 20_000).trim(),
    picture: PICTURE.test(field("image", 100)) ? field("image", 100) : "",
    url: cernoWebLink(field("link", 200)),
    at: typeof raw.at === "number" && Number.isFinite(raw.at) ? raw.at : 0
  };
  return title && (note.vault || note.path) ? note : null;
}

/** The open workspace this note is for, or null when it isn't open here. */
export function noteWorkspace(note: CernoCardNote, vaults: LimnVaultEntry[], openPaths: string[]): string | null {
  const listed = vaults.find((vault) => (note.path ? vault.path === note.path : vault.id === note.vault));
  const path = listed?.path ?? note.path;
  return path && openPaths.includes(path) ? path : null;
}

/** The vaults on Limn's own card. */
export function cardVaults(text: string | null): LimnVaultEntry[] {
  try {
    const card = JSON.parse(text ?? "{}") as { vaults?: LimnVaultEntry[] };
    return Array.isArray(card.vaults) ? card.vaults.filter((vault) => vault && typeof vault.path === "string") : [];
  } catch {
    return [];
  }
}

/** Where the card goes: the first list of the chosen board, or of the first
 *  board when that one is gone. Null when the workspace has no list yet. */
export function noteDestination(note: CernoCardNote, boards: Board[]): { board: Board; listId: string; listName: string } | null {
  const usable = boards.filter((board) => board.lists.length > 0);
  const board = usable.find((item) => item.id === note.board) ?? [...usable].sort(compareBoardsByOrder)[0];
  return board ? { board, listId: board.lists[0].id, listName: board.lists[0].name } : null;
}

/** Ids come from the note's name, so a note handled twice never makes two cards. */
export function noteIds(noteName: string): { cardId: string; attachmentId: string } {
  const stem = noteName.replace(/\.json$/, "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  return { cardId: `card_${stem}`, attachmentId: `att_${stem}` };
}

/** What the picture is called on the card: "sh010 v003, frame 113.png". */
export function pictureName(note: CernoCardNote): string {
  const name = note.title.split(": ")[0].replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80);
  return `${name || "Frame from Cerno"}.png`;
}

/** Fill in a new card from the note. */
export function fillCard(card: Card, note: CernoCardNote, cardId: string, order: number, attachment: Attachment | null): Card {
  // The title already ends with the note's first line; repeat it only when there's more.
  const text = note.title.endsWith(`: ${note.text}`) ? "" : note.text;
  const link = note.url ? `[Open in Cerno](${note.url})` : "";
  return {
    ...card,
    id: cardId,
    fileName: `${cardId}.md`,
    title: note.title,
    order,
    body: [text, link].filter(Boolean).join("\n\n"),
    attachments: attachment ? [attachment] : [],
    activity: card.activity.map((event) => (event.type === "created" ? { ...event, message: "Created from a note in Cerno" } : event))
  };
}
