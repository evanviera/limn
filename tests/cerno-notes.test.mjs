import assert from "node:assert/strict";
import { cardVaults, cernoWebLink, fillCard, noteDestination, noteIds, noteWorkspace, parseCernoCardNote, pictureName } from "../.tmp/storage-test/src/lib/cernoNotes.js";
import { limnCardText, vaultEntry } from "../.tmp/storage-test/src/lib/atrium.js";
import { createBoard, createCard, parseCard, parseWorkspace, serializeCard } from "../.tmp/storage-test/src/storage.js";

// Cards made from review notes in Cerno (docs/forme-pairing.md).
const raw = {
  format: 1,
  from: "cerno",
  event: "card",
  vault: "workspace_abc",
  path: "/vaults/studio",
  board: "board_2",
  title: "sh010 v003, frame 113: Lift the shadows",
  text: "Lift the shadows",
  image: "1766200000000-k3j2h1g0.png",
  link: "cerno://open/project_3f9c0a7e12b45d68/3f9c0a7e12b45d68?frame=112",
  by: { name: "Evan" },
  at: 1766200000000
};
const web = "https://forme.md/open/cerno/project_3f9c0a7e12b45d68/3f9c0a7e12b45d68?frame=112";
const note = parseCernoCardNote(JSON.stringify(raw));
assert.equal(note.url, web);
assert.equal(note.picture, raw.image);

for (const bad of ["", "{", "null", JSON.stringify({ ...raw, from: "limn" }), JSON.stringify({ ...raw, event: "link" }), JSON.stringify({ ...raw, title: " " }), JSON.stringify({ ...raw, vault: "", path: "" })]) {
  assert.equal(parseCernoCardNote(bad), null, bad);
}
// A picture is only ever a plain PNG name, and a link only ever Cerno's own.
assert.equal(parseCernoCardNote(JSON.stringify({ ...raw, image: "../../secret.png" })).picture, "");
assert.equal(parseCernoCardNote(JSON.stringify({ ...raw, link: "javascript:alert(1)" })).url, "");
assert.equal(cernoWebLink("cerno://open/project_3f9c0a7e12b45d68/3f9c0a7e12b45d68"), "https://forme.md/open/cerno/project_3f9c0a7e12b45d68/3f9c0a7e12b45d68");
assert.equal(cernoWebLink("https://example.com"), "");

// Limn's card lists each vault's boards; a vault that isn't on screen keeps its own.
const settings = { ...parseWorkspace({ settings: "{}", members: "{}", boards: [], cards: [], warnings: [] }).settings, workspaceId: "workspace_abc" };
const boards = [{ ...createBoard("Edit"), id: "board_1", order: 1000 }, { ...createBoard("Comp"), id: "board_2", order: 2000 }];
const studio = vaultEntry("/vaults/studio", settings, "Studio", null, boards);
assert.deepEqual(studio.boards, [{ id: "board_1", name: "Edit" }, { id: "board_2", name: "Comp" }]);
const card1 = limnCardText(null, studio, ["/vaults/studio", "/vaults/home"]);
const vaults = cardVaults(limnCardText(card1, vaultEntry("/vaults/home", { ...settings, workspaceId: undefined }, "Home", null, []), ["/vaults/studio", "/vaults/home"]));
assert.deepEqual(vaults[0].boards, studio.boards);
assert.deepEqual(cardVaults("nope"), []);

const open = ["/vaults/studio", "/vaults/home"];
assert.equal(noteWorkspace(note, vaults, open), "/vaults/studio");
assert.equal(noteWorkspace({ ...note, path: "" }, vaults, open), "/vaults/studio", "older notes only name the vault's id");
assert.equal(noteWorkspace({ ...note, vault: "", path: "/vaults/home" }, vaults, open), "/vaults/home", "a vault without an id works too");
assert.equal(noteWorkspace(note, vaults, ["/vaults/home"]), null, "not open here: wait");
assert.equal(noteWorkspace({ ...note, path: "/etc" }, vaults, open), null);

assert.equal(noteDestination(note, boards).board.id, "board_2");
assert.equal(noteDestination(note, boards).listId, boards[1].lists[0].id);
assert.equal(noteDestination({ ...note, board: "board_gone" }, [boards[1], boards[0]]).board.id, "board_1", "a board that's gone: the first one");
assert.equal(noteDestination(note, []), null);

const { cardId, attachmentId } = noteIds("1766200000000-k3j2h1g0.json");
assert.equal(cardId, "card_1766200000000k3j2h1g0");
assert.equal(pictureName(note), "sh010 v003, frame 113.png");
const attachment = { id: attachmentId, name: pictureName(note), storedName: "a.png", size: 5, addedAt: "2026-12-22T00:00:00.000Z" };
const made = fillCard(createCard("board_2", "todo", note.title), note, cardId, 2000, attachment);
assert.equal(made.body, `[Open in Cerno](${web})`, "the title already says it all");
assert.equal(made.activity[0].message, "Created from a note in Cerno");
assert.equal(fillCard(createCard("b", "l", "x"), { ...note, text: "Lift the shadows\nand more" }, cardId, 0, null).body, `Lift the shadows\nand more\n\n[Open in Cerno](${web})`);
const back = parseCard(serializeCard(made), made.fileName);
assert.equal(back.id, cardId);
assert.equal(back.order, 2000);
assert.deepEqual(back.attachments, [attachment]);
console.log("cerno notes tests passed");
