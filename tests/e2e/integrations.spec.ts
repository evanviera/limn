import { test, expect } from "@playwright/test";
import { emitDeepLink, leavePairingNote, openApp, openWorkspace, queueWorkspacePick, setPairingCard, setUpdaterMode, snapshot } from "./harness";

test.describe("smoke", () => {
  test("Slack notifications tag assigned member handles", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Slack Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("nav-members").click();
    await page.getByTestId("member-name-input").fill("Ada Lovelace");
    await page.getByTestId("add-member").click();
    await page.getByTestId("member-ada-lovelace-slack-handle").fill("U024BE7LH");
    await expect.poll(async () => {
      const member = (await snapshot(page)).members.members[0] as { slackHandle?: string };
      return member.slackHandle;
    }).toBe("U024BE7LH");

    await page.getByTestId("nav-settings").click();
    await page.getByTestId("slack-webhook-input").fill("https://hooks.slack.com/services/FAKE/FAKE/FAKE");
    await page.getByTestId("save-settings").click();
    await expect.poll(async () => (await snapshot(page)).settings.slackWebhookUrl).toBe("https://hooks.slack.com/services/FAKE/FAKE/FAKE");

    await page.locator('[data-testid^="board-nav-"]').first().click();
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Notify Ada");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("assignee-ada-lovelace").check();
    await page.getByTestId("save-card").click();

    await expect.poll(async () => (await snapshot(page)).slack.length).toBe(1);
    let posts = (await snapshot(page)).slack;
    expect(posts[0].message).toContain("Assigned to: <@U024BE7LH>");

    await page.getByTestId(/card-open-.*/).click();
    await page.getByTestId("card-view-complete").click();

    await expect.poll(async () => (await snapshot(page)).slack.length).toBe(2);
    posts = (await snapshot(page)).slack;
    expect(posts[1].message).toContain("Assigned to: <@U024BE7LH>");
  });

  test("a review note sent from Cerno becomes a card with its frame, and opens from the toast", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    for (const name of ["Edit", "Comp"]) {
      await page.getByTestId("create-board").click();
      await page.getByTestId("text-dialog-input").fill(name);
      await page.getByTestId("text-dialog-submit").click();
      await expect.poll(async () => (await snapshot(page)).boards.length).toBe(name === "Edit" ? 1 : 2);
    }
    // Limn's card offers this workspace's boards to Cerno.
    const vault = async () => JSON.parse((await snapshot(page)).pairing.cards.limn ?? "{}").vaults?.[0] as { path: string; boards: { id: string; name: string }[] };
    await expect.poll(async () => (await vault())?.boards?.map((board) => board.name)).toEqual(["Edit", "Comp"]);
    const { path, boards } = await vault();

    const note = {
      format: 1, from: "cerno", event: "card", vault: "", path, board: boards[1].id,
      title: "sh010 v003, frame 113: Lift the shadows", text: "Lift the shadows\nand hold the highlight.",
      image: "1766200000000-k3j2h1g0.png",
      link: "cerno://open/project_3f9c0a7e12b45d68/3f9c0a7e12b45d68?frame=112",
      by: { name: "Evan" }, at: Date.now()
    };
    await leavePairingNote(page, "1766200000000-k3j2h1g0.json", note, note.image);
    await expect(page.getByTestId("archive-toast")).toContainText("Card from Cerno added to Comp / To Do.");
    const after = await snapshot(page);
    expect(after.pairing.inbox).toEqual({});
    expect(after.pairing.pictures).toEqual([]);
    expect(after.cards).toHaveLength(1);
    expect(after.cards[0].file_name).toBe("card_1766200000000k3j2h1g0.md");
    expect(after.cards[0].content).toContain(`boardId: ${JSON.stringify(boards[1].id)}`);
    expect(after.cards[0].content).toContain("[Open in Cerno](https://forme.md/open/cerno/project_3f9c0a7e12b45d68/3f9c0a7e12b45d68?frame=112)");
    expect(after.cards[0].content).toContain("sh010 v003, frame 113.png");

    // The same note again (say Limn quit before clearing it) doesn't make a second card.
    await leavePairingNote(page, "1766200000000-k3j2h1g0.json", note);
    await expect.poll(async () => (await snapshot(page)).pairing.inbox, { timeout: 8_000 }).toEqual({});
    expect((await snapshot(page)).cards).toHaveLength(1);

    await page.getByTestId("archive-toast-action").click();
    await expect(page.getByTestId("card-view-note-link-card_1766200000000k3j2h1g0-0")).toHaveText("Open in Cerno");
  });

  test("a card from Cerno goes into another open workspace, and waits for one that isn't open", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Film");
    await page.getByTestId("text-dialog-submit").click();
    const first = async () => JSON.parse((await snapshot(page)).pairing.cards.limn ?? "{}").vaults?.[0] as { path: string; boards: { id: string }[] };
    await expect.poll(async () => (await first())?.boards?.length).toBe(1);
    const { path, boards } = await first();
    await queueWorkspacePick(page, "/tmp/second-vault");
    await page.getByTestId("workspace-tab-add").click();
    await expect.poll(async () => JSON.parse((await snapshot(page)).pairing.cards.limn ?? "{}").vaults?.length).toBe(2);

    const note = { format: 1, from: "cerno", event: "card", vault: "", board: boards[0].id, title: "sh020 v001, frame 5: Trim the head", text: "Trim the head", at: Date.now() };
    await leavePairingNote(page, "1766200000001-a.json", { ...note, path: "/tmp/not-open" });
    await leavePairingNote(page, "1766200000002-b.json", { ...note, path });
    await expect(page.getByTestId("archive-toast")).toContainText("Card from Cerno added to Film / To Do.");
    expect(Object.keys((await snapshot(page)).pairing.inbox)).toEqual(["1766200000001-a.json"]);
    // Open switches to the workspace the card is in.
    await page.getByTestId("archive-toast-action").click();
    await expect(page.getByText("sh020 v001, frame 5: Trim the head").first()).toBeVisible();
  });

  test("a workspace linked to an Atrium channel leaves notes for Atrium on this computer", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    // Atrium on this computer lists its workspaces and channels.
    await setPairingCard(page, "atrium", JSON.stringify({ app: "atrium", format: 1, workspaces: [{ id: "atrium_ws", name: "Studio", channels: [{ id: "general", name: "general" }, { id: "design", name: "design" }], email: "evan@studio.co" }] }));

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Atrium Board");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("nav-members").click();
    await page.getByTestId("member-name-input").fill("Maya");
    await page.getByTestId("add-member").click();
    await page.getByTestId("member-name-input").fill("Evan");
    await page.getByTestId("add-member").click();
    // Evan's email matches the Atrium sign-in on this computer, so Limn picks "who you are".
    await page.locator('[data-testid$="-email"]').last().fill("Evan@Studio.co");
    await expect.poll(async () => JSON.parse((await snapshot(page)).pairing.cards.limn ?? "{}").vaults?.[0]?.me).toMatchObject({ name: "Evan", email: "evan@studio.co" });

    await page.getByTestId("nav-settings").click();
    await page.getByTestId("atrium-channel-select").selectOption({ label: "Studio · #design" });
    await page.getByTestId("save-settings").click();
    await expect.poll(async () => (await snapshot(page)).settings.atrium).toEqual({ workspaceId: "atrium_ws", workspaceName: "Studio", channelId: "design", channelName: "design" });
    const workspaceId = (await snapshot(page)).settings.workspaceId as string;
    expect(workspaceId).toMatch(/^workspace_/);
    // Limn's own card tells Atrium where this workspace lives and that it's linked.
    await expect.poll(async () => JSON.parse((await snapshot(page)).pairing.cards.limn ?? "{}").vaults?.[0]?.atrium).toEqual({ workspace: "atrium_ws", channel: "design" });

    await page.locator('[data-testid^="board-nav-"]').first().click();
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Homepage hero");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("assignee-maya").check();
    await page.getByTestId("save-card").click();

    await expect.poll(async () => (await snapshot(page)).pairing.notes.length).toBe(1);
    const { to, text } = (await snapshot(page)).pairing.notes[0];
    const note = JSON.parse(text);
    expect(to).toBe("atrium");
    expect(note).toMatchObject({ from: "limn", vault: workspaceId, workspace: "atrium_ws", channel: "design", event: "assigned", by: { name: "Evan", email: "evan@studio.co" }, people: [{ name: "Maya" }] });
    // No Slack webhook here, so nothing went to Slack.
    expect((await snapshot(page)).slack).toEqual([]);
  });

  test("board-level completion and moves to a tracked list notify Slack", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Ops Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("nav-settings").click();
    await page.getByTestId("slack-webhook-input").fill("https://hooks.slack.com/services/FAKE/FAKE/FAKE");
    await page.getByTestId("save-settings").click();
    await expect.poll(async () => (await snapshot(page)).settings.slackWebhookUrl).toBe("https://hooks.slack.com/services/FAKE/FAKE/FAKE");

    await page.locator('[data-testid^="board-nav-"]').first().click();
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Ship it");
    await page.getByTestId("text-dialog-submit").click();
    // Creating a card opens the editor; close it so the board is interactive.
    await page.getByTestId("save-card").click();

    // Complete the card straight from the board (context menu) — this path used
    // to skip the Slack notification entirely.
    await page.locator("article.task-card").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Mark complete" }).click();

    await expect.poll(async () => (await snapshot(page)).slack.length).toBe(1);
    let posts = (await snapshot(page)).slack;
    expect(posts[0].message).toContain("✅ Task completed: Ship it");

    // Moving into the "Done" list (the default tracked list) notifies too.
    await page.locator("article.task-card").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to Done" }).click();

    await expect.poll(async () => (await snapshot(page)).slack.length).toBe(2);
    posts = (await snapshot(page)).slack;
    expect(posts[1].message).toContain("➡️ Card moved to Done: Ship it");
  });

  test("Slack messages link to the card, and comment mentions ping members", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("nav-members").click();
    await page.getByTestId("member-name-input").fill("Ada Lovelace");
    await page.getByTestId("add-member").click();
    await page.getByTestId("member-name-input").fill("Grace Hopper");
    await page.getByTestId("add-member").click();
    await page.getByTestId("member-grace-hopper-slack-handle").fill("U0GRACE01");
    await expect.poll(async () => ((await snapshot(page)).members.members as Array<{ slackHandle?: string }>).some((m) => m.slackHandle === "U0GRACE01")).toBe(true);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Mention Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("nav-settings").click();
    // Send test is disabled until there's a URL, then posts straight away.
    await expect(page.getByTestId("slack-send-test")).toBeDisabled();
    await page.getByTestId("slack-webhook-input").fill("https://hooks.slack.com/services/FAKE/fail");
    await page.getByTestId("slack-send-test").click();
    await expect(page.getByTestId("slack-test-status")).toContainText("Couldn't send");
    await page.getByTestId("slack-webhook-input").fill("https://hooks.slack.com/services/FAKE/FAKE/FAKE");
    await page.getByTestId("slack-send-test").click();
    await expect(page.getByTestId("slack-test-status")).toContainText("Sent.");
    await expect.poll(async () => (await snapshot(page)).slack.length).toBe(1);
    expect((await snapshot(page)).slack[0].message).toContain("Limn is connected");
    await page.getByTestId("save-settings").click();
    await expect.poll(async () => (await snapshot(page)).settings.slackWebhookUrl).toBe("https://hooks.slack.com/services/FAKE/FAKE/FAKE");

    await page.locator('[data-testid^="board-nav-"]').first().click();
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Review <copy>");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("comment-identify-ada-lovelace").click();
    await page.getByTestId("comment-input").fill("@Grace can you check this? Thanks @Ada");
    await page.getByTestId("add-comment").click();

    await expect.poll(async () => (await snapshot(page)).slack.length).toBe(2);
    const message = (await snapshot(page)).slack[1].message;
    // Grace is pinged by member ID; Ada (the author) is not listed as mentioned.
    expect(message).toContain("💬 Ada Lovelace mentioned <@U0GRACE01> on Review &lt;copy&gt;");
    expect(message).toContain("> @Grace can you check this? Thanks @Ada");
    expect(message).toMatch(/<https:\/\/limn\.forme\.md\/open\/card\/card_[^|]+\|Open in Limn>$/);
  });

  test("manual update check reports when Limn is up to date", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("nav-settings").click();
    await page.getByTestId("check-updates").click();

    await expect(page.getByTestId("update-status")).toContainText("Limn is up to date.");
  });

  test("available update can be installed and restarted from the banner", async ({ page }) => {
    await openApp(page);
    await setUpdaterMode(page, "available");
    await openApp(page, { reset: false });
    await openWorkspace(page);

    await expect(page.getByTestId("update-banner")).toContainText("Limn 0.2.0 is available.");
    await page.getByTestId("install-update").click();
    await expect(page.getByTestId("update-banner")).toContainText("Restart to finish updating.");
    await expect.poll(async () => (await snapshot(page)).updater.installed).toBe(true);

    await page.getByTestId("restart-update").click();
    await expect.poll(async () => (await snapshot(page)).updater.restarted).toBe(true);
  });

  test("update install failure is shown in settings", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await setUpdaterMode(page, "install-fail");

    await page.getByTestId("nav-settings").click();
    await page.getByTestId("check-updates").click();
    await expect(page.getByTestId("settings-install-update")).toBeVisible();
    await page.getByTestId("settings-install-update").click();

    await expect(page.getByTestId("update-status")).toContainText("Update install failed: Test install failed");
  });

  test("a card deep link opens the referenced card", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Link Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Shareable card");
    await page.getByTestId("text-dialog-submit").click();
    await expect(page.getByTestId("card-title-input")).toHaveValue("Shareable card");
    await page.getByTestId("save-card").click();

    // Creating a card leaves the board without the editor open; a deep link to
    // the card's id (its file is `<id>.md`) should reopen it in read mode.
    const cardFile = (await snapshot(page)).cards[0].file_name;
    const cardId = cardFile.replace(/\.md$/, "");
    await emitDeepLink(page, `limn://card/${cardId}`);

    await expect(page.getByTestId("card-view")).toBeVisible();
    await expect(page.getByTestId("card-view-title")).toHaveText("Shareable card");
  });

  test("a deep link to an unknown card explains it wasn't found", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await emitDeepLink(page, "limn://card/card_missing");

    await expect(page.locator(".banner")).toContainText("isn't in any of your open workspaces");
    await expect(page.getByTestId("card-view")).toHaveCount(0);
  });
});
