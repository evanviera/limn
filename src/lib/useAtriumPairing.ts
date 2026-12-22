import { useEffect, useRef } from "react";
import type { Board, Card, Member, WorkspaceSettings } from "../types";
import { hasDesktopShell } from "../ipc.js";
import { readPairingCard, sendPairingNote, writePairingCard } from "../storage.js";
import { atriumEmailFor, atriumNote, limnCardText, memberForEmail, parseAtriumCard, vaultEntry, type AtriumEvent } from "./atrium.js";
import { workspaceBaseName } from "./format.js";

// Forme pairing with Atrium (docs/forme-pairing.md): keeps Limn's card in the
// shared `Forme/` folder up to date, and returns `noteAtrium`, which leaves a
// note for Atrium when something happens on a workspace linked to a channel.
// Atrium (if it's on this computer) posts it as you. Failures stay quiet: this
// never gets in the way of working in Limn.
//
// It also borrows your Atrium sign-in: while you haven't picked who you are in
// this workspace, it picks the member whose email is your verified Atrium email
// (once per email, so choosing "Not set" afterwards sticks).
const AUTO_PICK_KEY = "limn-atrium-picked:";
const LOOK_EVERY_MS = 10_000;

export function useAtriumPairing(
  workspacePath: string,
  settings: WorkspaceSettings | null,
  activeMember: Member | null,
  openPaths: string[],
  members: Member[],
  boards: Board[],
  onPickMember?: (memberId: string) => void
) {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const meRef = useRef(activeMember);
  meRef.current = activeMember;
  const membersRef = useRef(members);
  membersRef.current = members;
  const boardsRef = useRef(boards);
  boardsRef.current = boards;
  const boardsKey = boards.map((board) => `${board.id} ${board.name}`).join("\n");
  const openKey = openPaths.join("\n");

  useEffect(() => {
    if (!workspacePath || !settings || !hasDesktopShell()) {
      return;
    }
    let live = true;
    void (async () => {
      const prev = await readPairingCard("limn");
      if (!live) return;
      const name = settings.workspaceName || workspaceBaseName(workspacePath);
      await writePairingCard(limnCardText(prev, vaultEntry(workspacePath, settings, name, activeMember, boardsRef.current), openKey ? openKey.split("\n") : []));
    })().catch((reason) => console.warn("Forme pairing card", reason));
    return () => {
      live = false;
    };
  }, [workspacePath, settings, activeMember?.id, activeMember?.name, activeMember?.email, openKey, boardsKey]);

  const pickRef = useRef(onPickMember);
  pickRef.current = onPickMember;
  const needsPick = !!workspacePath && !!settings && !activeMember && members.length > 0;
  useEffect(() => {
    if (!needsPick || !hasDesktopShell()) {
      return;
    }
    let live = true;
    const look = async () => {
      const email = atriumEmailFor(settingsRef.current, parseAtriumCard(await readPairingCard("atrium")));
      const member = memberForEmail(membersRef.current, email);
      if (!live || !member) return;
      const key = `${AUTO_PICK_KEY}${workspacePath}`;
      try {
        if (localStorage.getItem(key) === email) return;
        localStorage.setItem(key, email);
      } catch {
        // no storage: still pick, it just may happen again next time
      }
      pickRef.current?.(member.id);
    };
    void look().catch((reason) => console.warn("Forme pairing sign-in", reason));
    const timer = window.setInterval(() => void look().catch(() => undefined), LOOK_EVERY_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [needsPick, workspacePath, members]);

  /** `people`: who to tag (assignees, or the members @mentioned). Defaults to the card's assignees. */
  return async function noteAtrium(event: AtriumEvent, card: Card, detail = "", people?: Member[]) {
    const tagged = event === "assigned" || event === "mention"
      ? people ?? card.assignees.flatMap((id) => membersRef.current.filter((member) => member.id === id))
      : [];
    const note = atriumNote(settingsRef.current, event, card.id, meRef.current, tagged, detail);
    if (!note) {
      return;
    }
    try {
      await sendPairingNote("atrium", note);
    } catch (reason) {
      console.warn("Couldn't leave a note for Atrium", reason);
    }
  };
}
