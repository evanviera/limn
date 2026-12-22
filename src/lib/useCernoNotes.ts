import { useEffect, useRef } from "react";
import type { Attachment, Board, Card } from "../types";
import { hasDesktopShell } from "../ipc.js";
import {
  attachmentStoredName,
  attachPairingPicture,
  createCard,
  findCardWorkspace,
  finishPairingNote,
  loadWorkspaceCards,
  loadWorkspaceMeta,
  readPairingCard,
  readPairingNotes,
  saveCard,
  timestamp
} from "../storage.js";
import { CERNO_NOTE_KEEP_MS, cardVaults, fillCard, noteDestination, noteIds, noteWorkspace, parseCernoCardNote, pictureName, type CernoCardNote } from "./cernoNotes.js";
import { errorText } from "./format.js";
import { nextOrderForList } from "./ordering.js";

// Makes cards from the notes Cerno leaves for Limn on this computer
// (docs/forme-pairing.md). A note is cleared once its card is saved. One whose
// workspace isn't open here waits, and one that fails is tried again.
const LOOK_EVERY_MS = 3_000;

interface Options {
  workspacePath: string;
  /** False while the active workspace is still loading its cards. */
  ready: boolean;
  openPaths: string[];
  boards: Board[];
  cards: Card[];
  persistCard: (card: Card) => Promise<unknown>;
  onCards: (made: Array<{ cardId: string; where: string }>) => void;
  onError: (message: string) => void;
}

export function useCernoNotes(options: Options) {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!hasDesktopShell()) {
      return;
    }
    let live = true;
    let busy = false;
    const told = new Set<string>();

    const look = async () => {
      if (busy || !latest.current.ready) return;
      busy = true;
      const made: Array<{ cardId: string; where: string }> = [];
      try {
        const notes = await readPairingNotes();
        if (notes.length === 0) return;
        const vaults = cardVaults(await readPairingCard("limn"));
        for (const [name, text] of notes) {
          if (!live) return;
          const note = parseCernoCardNote(text);
          if (!note) {
            await finishPairingNote(name);
            continue;
          }
          const path = noteWorkspace(note, vaults, latest.current.openPaths);
          if (!path) {
            if (Date.now() - note.at > CERNO_NOTE_KEEP_MS) await finishPairingNote(name, note.picture);
            continue;
          }
          try {
            const done = await makeCard(name, note, path, latest.current);
            if (done === "waiting") continue;
            await finishPairingNote(name, note.picture);
            if (done) made.push(done);
          } catch (reason) {
            // Say it once, and keep trying: the folder may just be offline.
            if (!told.has(name)) latest.current.onError(`Couldn't add a card from Cerno yet: ${errorText(reason)}`);
            told.add(name);
          }
        }
      } catch (reason) {
        console.warn("Notes from Cerno", reason);
      } finally {
        busy = false;
        if (live && made.length > 0) latest.current.onCards(made);
      }
    };

    void look();
    const timer = window.setInterval(() => void look(), LOOK_EVERY_MS);
    const onFocus = () => void look();
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
}

/** Make and save the card. Null when it was already made; "waiting" when the workspace has no list to put it in. */
async function makeCard(noteName: string, note: CernoCardNote, path: string, now: Options): Promise<{ cardId: string; where: string } | "waiting" | null> {
  const { cardId, attachmentId } = noteIds(noteName);
  if (await findCardWorkspace(cardId, [path])) return null;
  const active = path === now.workspacePath;
  const to = noteDestination(note, active ? now.boards : (await loadWorkspaceMeta(path)).boards);
  if (!to) return "waiting";
  const cards = active ? now.cards : (await loadWorkspaceCards(path)).cards;

  let attachment: Attachment | null = null;
  if (note.picture) {
    const name = pictureName(note);
    const storedName = attachmentStoredName(attachmentId, name);
    const size = await attachPairingPicture(path, cardId, storedName, note.picture);
    if (size !== null) attachment = { id: attachmentId, name, storedName, size, addedAt: timestamp() };
  }
  const order = nextOrderForList(cards.filter((card) => card.boardId === to.board.id && card.listId === to.listId && !card.archived));
  const card = fillCard(createCard(to.board.id, to.listId, note.title), note, cardId, order, attachment);
  if (active) await now.persistCard(card);
  else await saveCard(path, card);
  return { cardId, where: `${to.board.name} / ${to.listName}` };
}
