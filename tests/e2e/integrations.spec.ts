import { test, expect } from "@playwright/test";
import { emitDeepLink, openApp, openWorkspace, setPairingCard, setUpdaterMode, snapshot } from "./harness";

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
