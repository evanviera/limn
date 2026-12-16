import assert from "node:assert/strict";
import { atriumNote, limnCardText, parseAtriumCard, vaultEntry } from "../.tmp/storage-test/src/lib/atrium.js";
import { parseWorkspace } from "../.tmp/storage-test/src/storage.js";
import { mergeSettings } from "../.tmp/storage-test/src/lib/merge.js";

// Forme pairing with Atrium (docs/forme-pairing.md).
const base = parseWorkspace({ settings: "{}", members: "{}", boards: [], cards: [], warnings: [] }).settings;
assert.equal(base.atrium, null, "workspaces don't post to Atrium until someone picks a channel");
assert.equal(base.workspaceId, undefined);

const linked = { ...base, workspaceId: "workspace_abc", atrium: { workspaceId: "w1", workspaceName: "Studio", channelId: "design", channelName: "design" } };
const roundTrip = parseWorkspace({ settings: JSON.stringify(linked), members: "{}", boards: [], cards: [], warnings: [] }).settings;
assert.deepEqual(roundTrip.atrium, linked.atrium);
assert.equal(roundTrip.workspaceId, "workspace_abc");
assert.equal(parseWorkspace({ settings: JSON.stringify({ atrium: { workspaceId: "w1", channelId: "Not A Channel" } }), members: "{}", boards: [], cards: [], warnings: [] }).settings.atrium, null);

// Linking on one computer while another edits something else keeps both.
const merged = mergeSettings(base, linked, { ...base, workspaceName: "Renamed" }).value;
assert.equal(merged.workspaceName, "Renamed");
assert.deepEqual(merged.atrium, linked.atrium);
assert.equal(merged.workspaceId, "workspace_abc");

const ada = { id: "member_ada", name: "Ada" };
const bo = { id: "member_bo", name: "Bo" };
assert.equal(atriumNote(base, "assigned", "card_1", ada, [bo]), null, "not linked: no note");
const note = JSON.parse(atriumNote(linked, "assigned", "card_1", ada, [bo], "", 1000));
assert.deepEqual(note, { format: 1, from: "limn", vault: "workspace_abc", workspace: "w1", channel: "design", event: "assigned", card: "card_1", by: ada, people: [bo], detail: "", at: 1000 });
const off = { ...linked, slackNotifications: { ...linked.slackNotifications, cardAssigned: false } };
assert.equal(atriumNote(off, "assigned", "card_1", ada, [bo]), null, "the update switches apply to Atrium too");
assert.notEqual(atriumNote(off, "moved", "card_1", ada, [], "Done"), null);

// Limn's card: every open workspace; only the loaded one is refreshed.
const first = limnCardText(null, vaultEntry("/Drive/Studio", linked, "Studio", ada), ["/Drive/Studio", "/Me/Personal"]);
const card = JSON.parse(limnCardText(first, vaultEntry("/Me/Personal", base, "Personal", null), ["/Drive/Studio", "/Me/Personal"]));
assert.deepEqual(card.vaults, [
  { id: "workspace_abc", name: "Studio", path: "/Drive/Studio", me: ada, atrium: { workspace: "w1", channel: "design" } },
  { id: "", name: "Personal", path: "/Me/Personal", me: null, atrium: null }
]);
assert.deepEqual(JSON.parse(limnCardText(JSON.stringify(card), vaultEntry("/Me/Personal", base, "Personal", null), ["/Me/Personal"])).vaults.map((v) => v.path), ["/Me/Personal"], "closed workspaces drop off");

assert.deepEqual(parseAtriumCard(JSON.stringify({ app: "atrium", workspaces: [{ id: "w1", name: "Studio", channels: [{ id: "general", name: "general" }] }] })), [{ id: "w1", name: "Studio", channels: [{ id: "general", name: "general" }] }]);
assert.deepEqual(parseAtriumCard("{oops"), []);

console.log("atrium pairing tests passed");
