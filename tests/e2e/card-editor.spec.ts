import { test, expect } from "@playwright/test";
import { dropFiles, openApp, openWorkspace, queueAttachmentPick, setUpdaterMode, snapshot } from "./harness";

test("attachment saves preserve remote edits against the editor's original ancestor", async ({ page }) => {
  await openApp(page);
  await openWorkspace(page);
  await page.getByTestId("create-board").click();
  await page.getByTestId("text-dialog-input").fill("Shared board");
  await page.getByTestId("text-dialog-submit").click();
  await page.getByTestId("add-card-todo").click();
  await page.getByTestId("text-dialog-input").fill("Original card");
  await page.getByTestId("text-dialog-submit").click();
  await expect(page.getByTestId("card-title-input")).toHaveValue("Original card");
  const file = (await snapshot(page)).cards[0];
  await page.getByTestId("card-notes-input").fill("Local draft notes");
  await page.evaluate(value => window.__LIMN_E2E__!.externalEditCard(value.file_name, value.content
    .replace(/^title: .*$/m, 'title: "Remote title"')
    .replace(/^labels: .*$/m, 'labels: ["remote-label"]')
    .replace(/^updatedAt: .*$/m, 'updatedAt: "2026-12-01T00:00:00.000Z"')), file);
  await expect(page.getByText(/changed on disk/)).toBeVisible();
  await queueAttachmentPick(page, ["/mock/reference.pdf"]);
  await page.getByTestId("add-attachment").click();
  await expect(page.locator(".attachment-row")).toHaveCount(1);
  await expect(page.getByTestId("card-title-input")).toHaveValue("Original card");
  expect((await snapshot(page)).cards[0].content).toContain('title: "Remote title"');
  await page.getByTestId("save-card").click();
  await expect(page.getByTestId("card-title-input")).toBeHidden();
  const after = await snapshot(page);
  expect(after.cards).toHaveLength(1);
  expect(after.cards[0].content).toContain('title: "Remote title"');
  expect(after.cards[0].content).toContain('labels: ["remote-label"]');
  expect(after.cards[0].content).toContain("Local draft notes");
  expect(after.cards[0].content).toContain("Attached reference.pdf");
  expect(after.attachments).toHaveLength(1);
  expect(after.conflicts).toHaveLength(0);
});

test.describe("smoke", () => {
  test("card editor divider resizes the detail rail", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Resize Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Resizable card");
    await page.getByTestId("text-dialog-submit").click();

    const splitter = page.getByTestId("card-editor-splitter");
    const side = page.getByTestId("card-editor-side");
    await expect(splitter).toBeVisible();
    // Let the workspace watch-refresh that follows creating the card settle before
    // the precise splitter drag, so the drag can't land mid-reconcile.
    await page.waitForTimeout(250);

    const beforeBox = await side.boundingBox();
    const splitterBox = await splitter.boundingBox();
    expect(beforeBox).not.toBeNull();
    expect(splitterBox).not.toBeNull();

    await page.mouse.move(splitterBox!.x + splitterBox!.width / 2, splitterBox!.y + 40);
    await page.mouse.down();
    await page.mouse.move(splitterBox!.x - 120, splitterBox!.y + 40);
    await page.mouse.up();

    await expect.poll(async () => (await side.boundingBox())?.width ?? 0).toBeGreaterThan((beforeBox?.width ?? 0) + 60);

    const widenedBox = await side.boundingBox();
    await splitter.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await side.boundingBox())?.width ?? 0).toBeLessThan(widenedBox!.width);

    const persistedWidth = await splitter.getAttribute("aria-valuenow");
    await openApp(page, { reset: false });
    await page.getByTestId(/card-open-.*/).click();
    await page.getByTestId("edit-card").click();
    await expect(page.getByTestId("card-editor-splitter")).toHaveAttribute("aria-valuenow", persistedWidth!);
  });

  test("reopening a card lands in read mode before edit mode", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("View Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Review launch plan");
    await page.getByTestId("text-dialog-submit").click();

    await expect(page.getByTestId("card-title-input")).toHaveValue("Review launch plan");
    await page.getByTestId("card-notes-input").fill("Read the plan before editing it.");
    await page.getByTestId("save-card").click();

    await page.getByTestId(/card-open-.*/).click();
    await expect(page.getByTestId("card-view")).toBeVisible();
    await expect(page.getByTestId("card-view-title")).toHaveText("Review launch plan");
    await expect(page.getByTestId("card-view-notes")).toContainText("Read the plan before editing it.");
    await expect(page.getByTestId("card-title-input")).toBeHidden();

    await page.getByTestId("edit-card").click();
    await expect(page.getByTestId("card-title-input")).toHaveValue("Review launch plan");
    await expect(page.getByTestId("card-notes-input")).toContainText("Read the plan before editing it.");
  });

  test("subtasks support unordered list items with optional links", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Checklist Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Gather launch materials");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-subtask").click();
    const stepTitle = page.locator('[data-testid^="subtask-"][data-testid$="-title"]').last();
    await stepTitle.fill("Collect assets");
    const stepLink = page.locator('[data-testid^="subtask-"][data-testid$="-url"]').last();
    await expect(stepLink).toBeVisible();
    const [stepTitleBox, stepLinkBox] = await Promise.all([stepTitle.boundingBox(), stepLink.boundingBox()]);
    expect(stepTitleBox).not.toBeNull();
    expect(stepLinkBox).not.toBeNull();
    expect(Math.abs(stepTitleBox!.y + stepTitleBox!.height / 2 - (stepLinkBox!.y + stepLinkBox!.height / 2))).toBeLessThan(4);
    expect(stepLinkBox!.x).toBeGreaterThan(stepTitleBox!.x + stepTitleBox!.width);
    await page.locator('[data-testid^="subtask-"][data-testid$="-add-item"]').last().click();
    await page.locator('[data-testid^="subtask-item-"][data-testid$="-text"]').last().fill("Logo files");
    await page.locator('[data-testid^="subtask-"][data-testid$="-add-item"]').last().click();
    await page.locator('[data-testid^="subtask-item-"][data-testid$="-text"]').last().fill("Brand guide");
    await page.locator('[data-testid^="subtask-item-"][data-testid$="-url"]').last().fill("https://example.com/brand");
    await page.getByTestId("save-card").click();

    await expect(page.getByText("Logo files")).toBeVisible();
    const itemLink = page.getByTestId(/card-subtask-item-.*-link/);
    await expect(itemLink).toHaveText("Brand guide");
    await expect(itemLink).toHaveAttribute("href", "https://example.com/brand");

    const saved = await snapshot(page);
    expect(saved.cards[0].content).toContain('"items"');
    expect(saved.cards[0].content).toContain('"text":"Logo files"');
    expect(saved.cards[0].content).toContain('"url":"https://example.com/brand"');
  });

  test("blank checklist steps are discarded on save", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Blank Steps Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Triage");
    await page.getByTestId("text-dialog-submit").click();

    // One real step plus two empty ones (Add step clicked without typing).
    await page.getByTestId("add-subtask").click();
    await page.locator('[data-testid^="subtask-"][data-testid$="-title"]').last().fill("Real step");
    await page.getByTestId("add-subtask").click();
    await page.getByTestId("add-subtask").click();

    await page.getByTestId("save-card").click();
    await expect(page.getByTestId("card-title-input")).toBeHidden();

    const content = (await snapshot(page)).cards[0].content;
    expect(content).toContain('"title":"Real step"');
    expect(content).not.toContain('"title":""');

    // Reopening shows only the titled step — the empty rows were dropped.
    await page.getByTestId(/card-open-.*/).click();
    await page.getByTestId("edit-card").click();
    await expect(page.locator('[data-testid^="subtask-"][data-testid$="-title"]')).toHaveCount(1);
  });

  test("attachments can be added to and removed from a card", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Attachment Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Collect artifacts");
    await page.getByTestId("text-dialog-submit").click();

    await expect(page.getByTestId("add-attachment")).toBeVisible();
    await expect(page.getByText("No files yet")).toBeVisible();

    await queueAttachmentPick(page, [
      "/mock/uploads/screenshot.png",
      "/mock/uploads/design-spec.pdf",
      "/mock/uploads/final-cover.jpg"
    ]);
    await page.getByTestId("add-attachment").click();

    await expect(page.locator('[data-testid^="attachment-"][data-testid$="-open"]')).toContainText([
      "screenshot.png",
      "design-spec.pdf",
      "final-cover.jpg"
    ]);
    await expect(page.locator('[data-testid^="attachment-"][data-testid$="-thumbnail"]')).toHaveCount(2);

    await expect.poll(async () => (await snapshot(page)).attachments.length).toBe(3);
    const afterAdd = await snapshot(page);
    expect(afterAdd.attachments[0].path).toContain("/att_");
    expect(afterAdd.attachments.map((attachment) => attachment.path)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("-screenshot.png"),
        expect.stringContaining("-design-spec.pdf"),
        expect.stringContaining("-final-cover.jpg")
      ])
    );
    expect(afterAdd.attachments[0].size).toBeGreaterThan(0);
    expect(afterAdd.cards[0].content).toContain('"name":"screenshot.png"');
    expect(afterAdd.cards[0].content).toContain('"name":"design-spec.pdf"');
    expect(afterAdd.cards[0].content).toContain('"name":"final-cover.jpg"');
    expect(afterAdd.cards[0].content).toContain('"storedName"');
    expect(afterAdd.cards[0].content).toContain("Attached 3 files");

    // Opening a non-image attachment routes through the native open command
    // (recorded as an external link by the harness). Images open the lightbox
    // instead, exercised in its own test.
    await page.locator(".attachment-open", { hasText: "design-spec.pdf" }).click();
    await expect.poll(async () => (await snapshot(page)).externalLinks.some((link) => link.startsWith("attachment://"))).toBe(true);

    await page.getByRole("button", { name: "Close", exact: true }).click();
    const cardAttachments = page.getByTestId(/card-.*-attachments/);
    await expect(cardAttachments).toContainText("screenshot.png");
    await expect(cardAttachments).toContainText("design-spec.pdf");
    await expect(cardAttachments).toContainText("final-cover.jpg");
    const cardCover = page.getByTestId(/card-.*-image-cover/);
    await expect(cardCover).toBeVisible();
    await expect(cardCover).toHaveAttribute("alt", "final-cover.jpg");

    await page.getByRole("button", { name: "Collect artifacts", exact: true }).click();
    await page.locator('[data-testid^="attachment-"][data-testid$="-remove"]').nth(2).click();
    await expect.poll(async () => page.getByTestId(/card-.*-image-cover/).getAttribute("alt")).toBe("screenshot.png");
  });

  test("files dropped onto the open card are attached", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Drop Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Drop target");
    await page.getByTestId("text-dialog-submit").click();

    await expect(page.getByTestId("add-attachment")).toBeVisible();
    await expect(page.getByText("No files yet")).toBeVisible();

    // Simulate the OS dropping files onto the window while the card is open.
    await dropFiles(page, ["/mock/uploads/diagram.png", "/mock/uploads/notes.txt"]);

    await expect(page.locator('[data-testid^="attachment-"][data-testid$="-open"]')).toContainText([
      "diagram.png",
      "notes.txt"
    ]);
    await expect.poll(async () => (await snapshot(page)).attachments.length).toBe(2);
    const dropped = await snapshot(page);
    expect(dropped.cards[0].content).toContain('"name":"diagram.png"');
    expect(dropped.cards[0].content).toContain('"name":"notes.txt"');
    expect(dropped.cards[0].content).toContain("Attached 2 files");
  });

  test("clicking an image attachment opens the lightbox viewer", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Gallery Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Gallery");
    await page.getByTestId("text-dialog-submit").click();

    await queueAttachmentPick(page, [
      "/mock/uploads/one.png",
      "/mock/uploads/spec.pdf",
      "/mock/uploads/two.jpg",
      "/mock/uploads/three.gif"
    ]);
    await page.getByTestId("add-attachment").click();
    await expect(page.locator('[data-testid^="attachment-"][data-testid$="-open"]')).toHaveCount(4);

    // Clicking an image opens the lightbox; the pdf between the images is skipped.
    await page.locator(".attachment-open", { hasText: "one.png" }).click();
    const lightbox = page.getByTestId("attachment-lightbox");
    await expect(lightbox).toBeVisible();
    await expect(page.getByTestId("attachment-lightbox-image")).toHaveAttribute("alt", "one.png");
    await expect(page.getByTestId("attachment-lightbox-caption")).toContainText("1 of 3");

    // Arrow keys flip through the image attachments only, wrapping at the ends.
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("attachment-lightbox-image")).toHaveAttribute("alt", "two.jpg");
    await expect(page.getByTestId("attachment-lightbox-caption")).toContainText("2 of 3");

    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("attachment-lightbox-image")).toHaveAttribute("alt", "three.gif");
    await expect(page.getByTestId("attachment-lightbox-caption")).toContainText("3 of 3");

    // The next button wraps back to the first image.
    await page.getByTestId("attachment-lightbox-next").click();
    await expect(page.getByTestId("attachment-lightbox-image")).toHaveAttribute("alt", "one.png");

    // The reveal button asks the OS to show the file in its file manager.
    await page.getByTestId("attachment-lightbox-reveal").click();
    await expect.poll(async () => (await snapshot(page)).externalLinks.some((link) => link.startsWith("reveal://"))).toBe(true);

    // Escape closes the lightbox but leaves the editor open.
    await page.keyboard.press("Escape");
    await expect(lightbox).toBeHidden();
    await expect(page.getByTestId("add-attachment")).toBeVisible();
  });

  test("right-clicking an attachment reveals it in the file manager", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Reveal Board");
    await page.getByTestId("text-dialog-submit").click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Reveal card");
    await page.getByTestId("text-dialog-submit").click();

    await queueAttachmentPick(page, ["/mock/uploads/spec.pdf"]);
    await page.getByTestId("add-attachment").click();

    // The editor's attachment row exposes the reveal action on right-click.
    const contextMenu = page.getByTestId("context-menu");
    await page.locator(".attachment-row", { hasText: "spec.pdf" }).click({ button: "right" });
    await expect(contextMenu).toBeVisible();
    await contextMenu.getByRole("menuitem", { name: "Show in file manager" }).click();
    await expect
      .poll(async () => (await snapshot(page)).externalLinks.filter((link) => link.startsWith("reveal://")).length)
      .toBe(1);

    await page.getByRole("button", { name: "Close", exact: true }).click();

    // So does the attachment row in the expanded board preview.
    await page.locator(".task-card-attachments li", { hasText: "spec.pdf" }).click({ button: "right" });
    await expect(contextMenu).toBeVisible();
    await contextMenu.getByRole("menuitem", { name: "Show in file manager" }).click();
    await expect
      .poll(async () => (await snapshot(page)).externalLinks.filter((link) => link.startsWith("reveal://")).length)
      .toBe(2);
  });

  test("files dropped onto a board card are attached to that card", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Board Drop");
    await page.getByTestId("text-dialog-submit").click();

    // Two cards, so we can confirm the drop lands on the one under the pointer.
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("First card");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByRole("button", { name: "Close", exact: true }).click();

    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Second card");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByRole("button", { name: "Close", exact: true }).click();

    const secondCard = page.locator(".task-card", { hasText: "Second card" });
    await expect(secondCard).toBeVisible();

    // Drop onto the second card while the board (no editor) is showing.
    await dropFiles(page, ["/mock/uploads/diagram.png"], secondCard);

    // The attachment count and cover appear in the expanded default preview.
    await expect(secondCard.locator(".card-attachment-count")).toHaveText("1");
    await expect(secondCard.getByTestId(/card-.*-image-cover/)).toBeVisible();
    await expect(page.locator(".task-card", { hasText: "First card" }).getByTestId(/card-.*-image-cover/)).toHaveCount(0);

    await expect.poll(async () => (await snapshot(page)).attachments.length).toBe(1);
    const snap = await snapshot(page);
    expect(snap.cards.find((file) => file.content.includes("Second card"))?.content).toContain('"name":"diagram.png"');
  });

  test("right-click context menus expose board, editor, and card actions", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Context Board");
    await page.getByTestId("text-dialog-submit").click();

    const contextMenu = page.getByTestId("context-menu");
    await page.getByTestId(/board-nav-.*/).click({ button: "right" });
    await expect(contextMenu).toBeVisible();
    await expect(contextMenu.getByRole("menuitem", { name: "Rename board" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByTestId("list-todo").click({ button: "right" });
    await expect(contextMenu).toBeVisible();
    await contextMenu.getByRole("menuitem", { name: "Add card" }).click();
    await page.getByTestId("text-dialog-input").fill("Context card");
    await page.getByTestId("text-dialog-submit").click();

    await expect(page.getByTestId("card-title-input")).toBeVisible();
    await page.getByTestId("card-labels-input").fill("urgent");
    await page.keyboard.press("Enter");
    await expect(page.locator(".label-chip", { hasText: "urgent" })).toBeVisible();

    const notesInputBox = await page.getByTestId("card-notes-input").boundingBox();
    expect(notesInputBox).not.toBeNull();
    await page.getByTestId("card-notes-input").dispatchEvent("contextmenu", {
      bubbles: true,
      button: 2,
      cancelable: true,
      clientX: notesInputBox!.x + 12,
      clientY: notesInputBox!.y + 12
    });
    await expect(contextMenu).toBeVisible();
    await contextMenu.getByRole("menuitem", { name: "Bold" }).click();
    await expect(page.getByTestId("card-notes-input").locator("strong")).toHaveText("bold text");

    const urgentLabel = page.locator(".label-chip", { hasText: "urgent" });
    const urgentLabelBox = await urgentLabel.boundingBox();
    expect(urgentLabelBox).not.toBeNull();
    await urgentLabel.dispatchEvent("contextmenu", {
      bubbles: true,
      button: 2,
      cancelable: true,
      clientX: urgentLabelBox!.x + 12,
      clientY: urgentLabelBox!.y + 12
    });
    await expect(contextMenu).toBeVisible();
    await contextMenu.getByRole("menuitem", { name: "Remove label" }).click();
    await expect(page.locator(".label-chip", { hasText: "urgent" })).toBeHidden();

    await page.getByTestId("save-card").click();
    await expect(page.getByTestId("card-title-input")).toBeHidden();

    const card = page.locator(".task-card", { hasText: "Context card" }).first();
    await card.click({ button: "right" });
    await expect(contextMenu).toBeVisible();
    await contextMenu.getByRole("menuitem", { name: "Mark complete" }).click();

    await expect(page.locator(".task-card.completed", { hasText: "Context card" })).toBeVisible();
    expect((await snapshot(page)).cards[0].content).toContain("completed: true");
  });

  test("an external edit to an open card auto-merges on save instead of clobbering", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Merge Board");
    await page.getByTestId("text-dialog-submit").click();

    // Creating a card opens it in edit mode: this is the merge base the editor
    // remembers. Let the create's watch-refresh settle first.
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Merge card");
    await page.getByTestId("text-dialog-submit").click();
    await expect(page.getByTestId("card-title-input")).toHaveValue("Merge card");
    await page.waitForTimeout(300);

    // Another device adds a label to the same card (a different field) and bumps
    // its version while we still have it open.
    const before = await snapshot(page);
    const cardFile = before.cards[0];
    await page.evaluate(({ fileName, content }) => {
      const api = (window as { __LIMN_E2E__?: { externalEditCard(fileName: string, content: string): void } }).__LIMN_E2E__;
      if (!api) {
        throw new Error("Limn E2E harness not loaded");
      }
      const edited = content
        .replace(/^updatedAt: .*$/m, 'updatedAt: "2026-12-01T00:00:00.000Z"')
        .replace(/^labels: .*$/m, 'labels: ["external"]');
      api.externalEditCard(fileName, edited);
    }, { fileName: cardFile.file_name, content: cardFile.content });

    // The disk-change notice confirms the refresh landed before we edit + save.
    await expect(page.locator(".banner")).toContainText("changed on disk");

    // Make our own change (the notes) and save. The stale-base save should merge
    // the two edits rather than overwrite the external label.
    const notes = page.getByTestId("card-notes-input");
    if (!(await notes.isVisible())) {
      await page.getByTestId("edit-card").click();
    }
    await notes.fill("Local edit");
    await page.getByTestId("save-card").click();

    // Both changes survive, in a single card — no scary conflict duplicate.
    await expect(page.locator(".banner")).toContainText("Merged edits");
    await expect.poll(async () => (await snapshot(page)).cards.length).toBe(1);
    const merged = (await snapshot(page)).cards[0].content;
    expect(merged).toContain('"external"');
    expect(merged).toContain("Local edit");
  });

  test("an immediately-persisted comment does not make the next editor save look like a cross-device merge", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);

    // One member — to comment as, and to assign.
    await page.getByTestId("nav-members").click();
    await page.getByTestId("member-name-input").fill("Ada Lovelace");
    await page.getByTestId("add-member").click();

    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Trust Board");
    await page.getByTestId("text-dialog-submit").click();

    // Creating a card opens it in edit mode (the editor's merge base); let the
    // create's watch-refresh settle first.
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Plan the launch");
    await page.getByTestId("text-dialog-submit").click();
    await expect(page.getByTestId("card-title-input")).toHaveValue("Plan the launch");
    await page.waitForTimeout(300);

    // Post a comment: this persists immediately and bumps the card's on-disk
    // version without touching the editor draft. Let its watch-refresh settle.
    await page.getByTestId("comment-identify-ada-lovelace").click();
    await page.getByTestId("comment-input").fill("Kicking this off.");
    await page.getByTestId("add-comment").click();
    await expect(page.getByTestId("comment-list")).toContainText("Kicking this off.");
    await page.waitForTimeout(300);

    // Assign the member in the editor and save. Because the editor's merge base
    // advanced to include the comment write, this is a clean same-device save —
    // not the phantom "Merged edits from another device" that the QA pass hit.
    await page.getByTestId("assignee-ada-lovelace").click();
    await page.getByTestId("save-card").click();
    await expect(page.getByTestId("card-title-input")).toHaveCount(0);

    // The assignment actually landed, and no cross-device merge banner appeared.
    await expect.poll(async () => (await snapshot(page)).cards[0].content).toContain('assignees: ["ada-lovelace"]');
    await expect(page.getByText("Merged edits from another device")).toHaveCount(0);
  });

  test("recurring cards validate, persist, and create exactly one continuing occurrence on completion", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Recurring Board");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Water plants");
    await page.getByTestId("text-dialog-submit").click();
    // Picking a repeat on a card with no date starts it today.
    await page.getByTestId("recurrence-mode").selectOption("monthly");
    await expect(page.getByTestId("card-due-input")).not.toHaveValue("");
    await expect(page.getByTestId("recurrence-preview")).toContainText("Next:");
    await page.getByTestId("recurrence-mode").selectOption("none");
    await expect(page.getByTestId("recurrence-preview")).toHaveCount(0);
    await page.getByTestId("recurrence-mode").selectOption("monthly");
    await page.getByTestId("card-due-input").fill("");
    await expect(page.getByTestId("recurrence-error")).toContainText("needs a due date");
    await page.getByTestId("save-card").click();
    await expect(page.getByTestId("card-title-input")).toBeVisible();
    // A preset follows the due date: monthly becomes "on the 31st".
    await page.getByTestId("card-due-input").fill("2099-01-31");
    await expect(page.getByTestId("recurrence-mode")).toHaveValue("monthly");
    await expect(page.getByTestId("recurrence-mode").locator("option:checked")).toHaveText("Every month on the 31st");
    await page.getByTestId("save-card").click();
    await page.getByTestId(/card-open-.*/).click();
    await expect(page.getByTestId("card-view-recurrence")).toContainText("Every month on the 31st");
    await page.getByTestId("card-view-complete").click();
    await expect.poll(async () => (await snapshot(page)).cards.length).toBe(2);
    let saved = await snapshot(page);
    expect(saved.cards.filter((file) => file.content.includes("recurrenceSourceId:")).length).toBe(1);
    expect(saved.cards.filter((file) => file.content.includes("completed: false")).length).toBe(1);
    await openApp(page, { reset: false });
    await expect.poll(async () => (await snapshot(page)).cards.length).toBe(2);
    const activeCard = page.locator(".task-card:not(.completed)", { hasText: "Water plants" }).first();
    await activeCard.click();
    await page.getByTestId("card-view-complete").click();
    await expect.poll(async () => (await snapshot(page)).cards.length).toBe(3);
    saved = await snapshot(page);
    expect(saved.cards.filter((file) => file.content.includes("recurrenceSourceId:")).length).toBe(2);
  });

  test("custom repeats pick weekdays, an end date and after-I-finish", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Custom Repeat Board");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("add-card-todo").click();
    await page.getByTestId("text-dialog-input").fill("Gym");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("card-due-input").fill("2099-03-02"); // a Monday
    await page.getByTestId("recurrence-mode").selectOption("custom");
    await expect(page.getByTestId("recurrence-custom")).toBeVisible();
    await expect(page.getByTestId("recurrence-day-1")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("recurrence-day-3").click();
    await page.getByTestId("recurrence-day-5").click();
    await expect(page.getByTestId("recurrence-preview")).toContainText("Wed, Mar 4 · Fri, Mar 6 · Mon, Mar 9");
    await page.getByTestId("recurrence-day-1").click();
    await page.getByTestId("recurrence-day-3").click();
    await page.getByTestId("recurrence-day-5").click();
    await expect(page.getByTestId("recurrence-error")).toContainText("at least one day");
    await page.getByTestId("recurrence-day-1").click();
    await page.getByTestId("recurrence-ends").selectOption("date");
    await page.getByTestId("recurrence-until").fill("2099-03-20");
    await page.getByTestId("recurrence-from-done").check();
    await page.getByTestId("save-card").click();
    await expect.poll(async () => (await snapshot(page)).cards[0]?.content ?? "").toContain('"weekdays":[1]');
    const content = (await snapshot(page)).cards[0].content;
    expect(content).toContain('"until":"2099-03-20"');
    expect(content).toContain('"from":"done"');
    await page.getByTestId(/card-open-.*/).click();
    await expect(page.getByTestId("card-view-recurrence")).toContainText("Every week on Monday, after I finish, until Mar 20, 2099");
  });

  test("the Repeating view lists repeating cards and can skip, undo and stop them", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill("Home");
    await page.getByTestId("text-dialog-submit").click();
    await page.getByTestId("nav-calendar").click();
    await page.getByTestId("calendar-tab-repeating").click();
    await expect(page.getByTestId("repeating-empty")).toBeVisible();
    await page.getByTestId("repeating-new").click();
    await page.getByTestId("new-card-title").fill("Water plants");
    await page.getByTestId("new-card-due").fill("2099-03-03"); // a Tuesday
    await expect(page.getByTestId("new-card-repeat").locator("option:checked")).toHaveText("Every week on Tuesday");
    await page.getByTestId("new-card-submit").click();
    // The new card opens in the editor for steps and notes.
    await expect(page.getByTestId("card-title-input")).toHaveValue("Water plants");
    await page.getByTestId("save-card").click();
    const row = page.locator("[data-testid^='repeating-row-']");
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId("repeating-rule")).toHaveText("Every week on Tuesday");
    await expect(row.getByTestId("repeating-due")).toContainText("Tue, Mar 3");
    await expect(page.getByTestId("calendar-tab-repeating")).toContainText("1");

    await row.hover();
    await row.getByTestId("repeating-skip").click();
    await expect(row.getByTestId("repeating-due")).toContainText("Tue, Mar 10");
    await expect(page.getByText("Skipped Tue, Mar 3. Next is Tue, Mar 10.")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row.getByTestId("repeating-due")).toContainText("Tue, Mar 3");

    await row.getByTestId("repeating-more").click();
    await page.getByRole("menuitem", { name: "Stop repeating" }).click();
    await expect(row).toHaveCount(0);
    await expect.poll(async () => (await snapshot(page)).cards[0].content).not.toContain("recurrence:");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row).toHaveCount(1);
    await expect.poll(async () => (await snapshot(page)).cards[0].content).toContain('recurrence: {"interval":1,"unit":"week","weekdays":[2]}');
  });
});

test("dialogs restore focus to their opener and keep nested confirmation focus contained", async ({ page }) => {
  await openApp(page);
  await openWorkspace(page);
  const createBoard = page.getByTestId("create-board");
  await createBoard.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("text-dialog-input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(createBoard).toBeFocused();
  await createBoard.click();
  await page.getByTestId("text-dialog-input").fill("Focus Board");
  await page.getByTestId("text-dialog-submit").click();
  const addList = page.getByTestId("add-list");
  await addList.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("text-dialog-input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(addList).toBeFocused();
  await page.getByTestId("add-card-todo").click();
  await page.getByTestId("text-dialog-input").fill("Keyboard card");
  await page.getByTestId("text-dialog-submit").click();
  await page.getByTestId("save-card").click();
  const opener = page.getByTestId(/^card-open-/).first();
  await opener.focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("delete-card").click();
  const confirm = page.getByRole("dialog", { name: "Delete card forever", exact: true });
  await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(confirm.getByRole("button", { name: "Close dialog" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByTestId("confirm-dialog-submit")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(page.getByTestId("card-view")).toBeVisible();
  await expect(page.getByTestId("delete-card")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});

test("small windows keep navigation usable and card editors within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await openWorkspace(page);
  await page.getByTestId("create-board").click();
  await page.getByTestId("text-dialog-input").fill("Small Board");
  await page.getByTestId("text-dialog-submit").click();
  await expect(page.locator(".sidebar-resizer")).toBeHidden();
  const sidebar = await page.locator(".sidebar").boundingBox();
  expect(sidebar!.height).toBeLessThan(211);
  await page.getByTestId("nav-settings").click();
  await expect(page.getByTestId("save-settings")).toBeVisible();
  await page.locator('[data-testid^="board-nav-"]').first().click();
  await page.getByTestId("add-card-todo").click();
  await page.getByTestId("text-dialog-input").fill("Small-window card");
  await page.getByTestId("text-dialog-submit").click();
  await expect(page.getByTestId("card-title-input")).toBeVisible();
  await expect(page.getByTestId("card-editor-splitter")).toBeHidden();
  expect(await page.locator(".card-editor-body").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.getByTestId("save-card").click();
  await page.getByTestId(/^card-open-/).first().click();
  await expect(page.getByTestId("card-view-title")).toHaveText("Small-window card");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
