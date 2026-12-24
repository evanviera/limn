// "What's new" notes, newest first. Shown once after Limn updates (see
// useWhatsNew) and from Help > What's New in Limn.
//
// When preparing a release, add an entry for the new version here. Keep each
// line short, plain and user-facing: what changed and where to find it.

export interface ReleaseNote {
  version: string;
  items: string[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: "1.4.0",
    items: [
      "Click the workspace’s name at the top left to switch to another workspace, or to rename one. The new name shows for everyone who shares the folder; the folder itself keeps its name."
    ]
  },
  {
    version: "1.3.0",
    items: [
      "Opening a folder that isn’t a Limn workspace yet now asks first, and you can name it there. If your team’s workspace is in the folder above or inside it, Limn offers that one instead.",
      "Recent workspaces: the start screen and File › Open Recent list your workspaces by name, with where each one is.",
      "If a workspace’s drive isn’t connected, Limn says so instead of making an empty one in its place."
    ]
  },
  {
    version: "1.2.0",
    items: [
      "Cards from Cerno: click “Limn card” on a review note and pick a board. The card appears in that board’s first list with the frame attached, your drawing on it, and a link that opens the shot in Cerno.",
      "It works with any workspace you have open here, and there’s nothing to set up. Needs Cerno 0.4 on the same computer."
    ]
  },
  {
    version: "1.1.0",
    items: [
      "Card updates in Atrium: in Settings, pick an Atrium channel for this workspace. When someone assigns, completes or moves a card, checks off a step or @mentions a teammate, it posts there through their own Atrium, with the right people tagged.",
      "Only workspaces you link post anything. Your other workspaces stay private, and Atrium finds your Limn workspaces on this computer by itself.",
      "Members can have an email. If it matches the email you signed in to Atrium with, Limn knows who you are without asking, and Atrium tags people by their email."
    ]
  },
  {
    version: "1.0.1",
    items: [
      "Right-click a list and choose “Move completed to…” to clear finished cards into another list in one go. Undo is right there if you change your mind.",
      "A new Limn icon."
    ]
  },
  {
    version: "1.0.0",
    items: [
      "Calendar: see every card by its due date in a month or week view. Drag a card to another day to move it, or drag from “No due date” to schedule it. Open it from the sidebar.",
      "Repeating cards, reworked: pick every weekday, every week on Tuesday, every month on the 1st, every year and more, or set your own days, an end date, or “after I finish”.",
      "Calendar › Repeating lists all your repeating cards. Skip the next one, change the schedule or stop repeating in one click.",
      "Type a date as you add a card: “Pay rent every month on the 1st” or “Send cut tomorrow” sets it for you."
    ]
  },
  {
    version: "0.9.9",
    items: [
      "Dragging a card to another list now highlights that list, including collapsed lists, so you can see where it will land."
    ]
  },
  {
    version: "0.9.8",
    items: [
      "Work with AI: every workspace now has an AGENTS.md that shows AI assistants how to add boards, cards and steps, mark things done and more, right in your workspace folder.",
      "Changes an assistant makes show up in Limn right away. Your own notes in AGENTS.md are kept."
    ]
  },
  {
    version: "0.9.7",
    items: [
      "Slack messages now include an “Open in Limn” link that jumps straight to the card.",
      "@mention someone in a comment and Limn pings them in Slack. Turn it off in Settings.",
      "Send test message: check your Slack webhook from Settings before you rely on it."
    ]
  },
  {
    version: "0.9.6",
    items: [
      "A fresh look: a cleaner, calmer design with a new blue accent and app icon.",
      "Six color themes: Dark, Graphite, Storm, Ash, Fog and Light. Pick one from the theme button in the sidebar.",
      "Quiet mode: prefer a calmer board? Turn it on in View.",
      "Compact completed: fold finished steps into “N completed” on each card, or turn it off to keep them in place (View)."
    ]
  }
];

/** Compares dotted version numbers: negative if a < b, 0 if equal, positive if a > b. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Notes for versions after `lastSeen`, up to and including `current`, newest first. */
export function notesSince(lastSeen: string | null, current: string): ReleaseNote[] {
  return RELEASE_NOTES.filter(note => compareVersions(note.version, current) <= 0
    && (lastSeen === null || compareVersions(note.version, lastSeen) > 0));
}
