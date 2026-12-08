import { test, expect, type Page } from "@playwright/test";
import { openApp, openWorkspace, snapshot } from "./harness";

function iso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// A date in the middle of the current month, so it is always on screen.
function midMonth(day: number): string {
  const now = new Date();
  return iso(new Date(now.getFullYear(), now.getMonth(), day));
}

function cardFile(id: string, boardId: string, title: string, due: string, recurrence = "") {
  return [
    "---", `id: "${id}"`, `title: "${title}"`, `boardId: "${boardId}"`, `listId: "todo"`, "assignees: []", "labels: []",
    `due: "${due}"`, ...(recurrence ? [`recurrence: ${recurrence}`] : []), "order: 0", "completed: false", "archived: false",
    `createdAt: "2026-01-01T00:00:00.000Z"`, `updatedAt: "2026-01-01T00:00:00.000Z"`, "activity: []", "subtasks: []",
    "attachments: []", "comments: []", "---", ""
  ].join("\n");
}

async function seed(page: Page, cards: Array<{ id: string; title: string; due: string; recurrence?: string }>) {
  await page.getByTestId("create-board").click();
  await page.getByTestId("text-dialog-input").fill("Studio");
  await page.getByTestId("text-dialog-submit").click();
  const boardId = (JSON.parse((await snapshot(page)).boards[0].content) as { id: string }).id;
  await page.evaluate(({ list }) => {
    const api = (window as unknown as { __LIMN_E2E__: { externalEditCard(name: string, content: string): void } }).__LIMN_E2E__;
    for (const [name, content] of list) api.externalEditCard(name, content);
  }, { list: cards.map((card) => [`${card.id}.md`, cardFile(card.id, boardId, card.title, card.due, card.recurrence)]) });
  await expect(page.locator(".task-card")).toHaveCount(cards.length);
  return boardId;
}

async function dragTo(page: Page, from: ReturnType<Page["locator"]>, to: ReturnType<Page["locator"]>) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 6, { steps: 5 });
  await page.mouse.up();
}

test.describe("calendar", () => {
  test("shows cards on their due dates with upcoming repeats, and pages by month and week", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await seed(page, [
      { id: "card_a", title: "Mix review", due: midMonth(10) },
      { id: "card_b", title: "Water plants", due: midMonth(3), recurrence: '{"interval":1,"unit":"week"}' },
      { id: "card_c", title: "Logo ideas", due: "" }
    ]);
    await page.getByTestId("nav-calendar").click();
    await expect(page.getByTestId(`calendar-day-${midMonth(10)}`).getByTestId("calendar-card-card_a")).toBeVisible();
    await expect(page.getByTestId(`calendar-day-${midMonth(3)}`).getByTestId("calendar-card-card_b")).toBeVisible();
    await expect(page.getByTestId(`calendar-day-${midMonth(10)}`).getByTestId("calendar-ghost-card_b")).toBeVisible();
    await expect(page.getByTestId(`calendar-day-${midMonth(17)}`).getByTestId("calendar-ghost-card_b")).toBeVisible();
    await expect(page.getByTestId("calendar-undated-card_c")).toBeVisible();
    await expect(page.locator(".calendar-day.today")).toHaveCount(1);

    const title = await page.getByTestId("calendar-title").textContent();
    await page.getByTestId("calendar-next").click();
    await expect(page.getByTestId("calendar-title")).not.toHaveText(title!);
    await page.getByTestId("calendar-today").click();
    await expect(page.getByTestId("calendar-title")).toHaveText(title!);

    await page.getByTestId("calendar-tab-week").click();
    await expect(page.locator(".calendar-day")).toHaveCount(7);
    await page.getByTestId("calendar-tab-repeating").click();
    await expect(page.getByTestId("repeating-view")).toBeVisible();
    await page.getByTestId("calendar-tab-month").click();
    await expect(page.locator(".calendar-day.today")).toHaveCount(1);

    // Clicking a card opens it.
    await page.getByTestId("calendar-card-card_a").click();
    await expect(page.getByTestId("card-view-complete")).toBeVisible();
  });

  test("drag a card to another day, or from the no-date tray, to set its due date", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await seed(page, [
      { id: "card_a", title: "Mix review", due: midMonth(10) },
      { id: "card_b", title: "Team sync", due: midMonth(8), recurrence: `{"interval":1,"unit":"week","weekdays":[${new Date(midMonth(8) + "T12:00").getDay()}]}` },
      { id: "card_c", title: "Logo ideas", due: "" }
    ]);
    await page.getByTestId("nav-calendar").click();

    await dragTo(page, page.getByTestId("calendar-card-card_a"), page.getByTestId(`calendar-day-${midMonth(12)}`));
    await expect(page.getByTestId(`calendar-day-${midMonth(12)}`).getByTestId("calendar-card-card_a")).toBeVisible();
    await expect.poll(async () => (await snapshot(page)).cards.find((file) => file.file_name === "card_a.md")?.content).toContain(`due: "${midMonth(12)}"`);

    await dragTo(page, page.getByTestId("calendar-undated-card_c"), page.getByTestId(`calendar-day-${midMonth(14)}`));
    await expect(page.getByTestId(`calendar-day-${midMonth(14)}`).getByTestId("calendar-card-card_c")).toBeVisible();
    await expect(page.getByTestId("calendar-undated-card_c")).toHaveCount(0);

    // A weekly repeat follows its card to the new weekday.
    await dragTo(page, page.getByTestId("calendar-card-card_b"), page.getByTestId(`calendar-day-${midMonth(9)}`));
    await expect(page.getByTestId(`calendar-day-${midMonth(16)}`).getByTestId("calendar-ghost-card_b")).toBeVisible();
  });

  test("add a card on a day from the calendar", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page);
    await seed(page, [{ id: "card_a", title: "Mix review", due: midMonth(10) }]);
    await page.getByTestId("nav-calendar").click();
    const day = page.getByTestId(`calendar-day-${midMonth(20)}`);
    await day.hover();
    await page.getByTestId(`calendar-add-${midMonth(20)}`).click();
    await expect(page.getByTestId("new-card-due")).toHaveValue(midMonth(20));
    await page.getByTestId("new-card-title").fill("Holiday card art");
    await page.getByTestId("new-card-submit").click();
    await expect(page.getByTestId("card-title-input")).toHaveValue("Holiday card art");
    await page.getByTestId("save-card").click();
    await expect(day.locator(".calendar-chip", { hasText: "Holiday card art" })).toBeVisible();
  });
});
