import { useEffect, useRef } from "react";
import type { Card, Member, WorkspaceSettings } from "../types";
import { hasDesktopShell } from "../ipc.js";
import { readPairingCard, sendPairingNote, writePairingCard } from "../storage.js";
import { atriumNote, limnCardText, vaultEntry, type AtriumEvent } from "./atrium.js";
import { workspaceBaseName } from "./format.js";

// Forme pairing with Atrium (docs/forme-pairing.md): keeps Limn's card in the
// shared `Forme/` folder up to date, and returns `noteAtrium`, which leaves a
// note for Atrium when something happens on a workspace linked to a channel.
// Atrium (if it's on this computer) posts it as you. Failures stay quiet: this
// never gets in the way of working in Limn.
export function useAtriumPairing(workspacePath: string, settings: WorkspaceSettings | null, activeMember: Member | null, openPaths: string[], members: Member[]) {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const meRef = useRef(activeMember);
  meRef.current = activeMember;
  const membersRef = useRef(members);
  membersRef.current = members;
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
      await writePairingCard(limnCardText(prev, vaultEntry(workspacePath, settings, name, activeMember), openKey ? openKey.split("\n") : []));
    })().catch((reason) => console.warn("Forme pairing card", reason));
    return () => {
      live = false;
    };
  }, [workspacePath, settings, activeMember?.id, activeMember?.name, openKey]);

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
