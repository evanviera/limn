import { test, expect } from "@playwright/test";
import { openApp, queueWorkspacePick, snapshot } from "./harness";

// Product shot for limn.forme.md (assets/limn-board.png). Skipped in normal
// runs. Run on a Mac (so Proxima Nova loads from the web kit):
//   LIMN_SITE_SHOT=../limn-website/assets/limn-board.png npx playwright test site-shot
const output = process.env.LIMN_SITE_SHOT;

function iso(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}

interface Seed { id: string; title: string; list: string; order: number; due?: string; labels?: string[];
  assignees?: string[]; steps?: Array<[string, boolean]>; repeat?: string; completed?: boolean }

function cardFile(boardId: string, seed: Seed): string {
  const steps = (seed.steps ?? []).map(([title, done], index) =>
    ({ id: `${seed.id}-s${index}`, title, completed: done, url: "" }));
  return [
    "---",
    `id: "${seed.id}"`,
    `title: "${seed.title}"`,
    `boardId: "${boardId}"`,
    `listId: "${seed.list}"`,
    `assignees: ${JSON.stringify(seed.assignees ?? [])}`,
    `labels: ${JSON.stringify(seed.labels ?? [])}`,
    `due: "${seed.due ?? ""}"`,
    ...(seed.repeat ? [`recurrence: ${seed.repeat}`] : []),
    `order: ${seed.order}`,
    `completed: ${seed.completed ? "true" : "false"}`,
    "archived: false",
    'createdAt: "2026-12-01T10:00:00.000Z"',
    'updatedAt: "2026-12-01T10:00:00.000Z"',
    "activity: []",
    `subtasks: ${JSON.stringify(steps)}`,
    "attachments: []",
    "comments: []",
    "---",
    ""
  ].join("\n");
}

test("site product shot", async ({ page }) => {
  test.skip(!output, "Set LIMN_SITE_SHOT to an output path to take the website shot.");
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page);
  await queueWorkspacePick(page, "/Users/you/Studio");
  await page.getByTestId("welcome-open-workspace").click();
  await expect(page.getByTestId("create-board")).toBeVisible();

  await page.getByTestId("nav-members").click();
  for (const name of ["Maya Chen", "Sam Ortiz", "Jules Park"]) {
    await page.getByTestId("member-name-input").fill(name);
    await page.getByTestId("add-member").click();
  }
  await expect.poll(async () => (await snapshot(page)).members.members.length).toBe(3);

  for (const name of ["Spring launch", "Website", "Home"]) {
    await page.getByTestId("create-board").click();
    await page.getByTestId("text-dialog-input").fill(name);
    await page.getByTestId("text-dialog-submit").click();
  }
  const boards = (await snapshot(page)).boards.map((file) => JSON.parse(file.content) as { id: string; name: string });
  const launch = boards.find((board) => board.name === "Spring launch")!.id;

  const seeds: Seed[] = [
    { id: "s1", title: "Write the launch email", list: "todo", order: 1000, due: iso(2), labels: ["launch", "copy"],
      assignees: ["maya-chen"], steps: [["Outline", true], ["Get review", false], ["Schedule send", false]] },
    { id: "s2", title: "Record the demo video", list: "todo", order: 2000, due: iso(5), labels: ["video"], assignees: ["sam-ortiz"] },
    { id: "s3", title: "Weekly team sync notes", list: "todo", order: 3000, due: iso(1), labels: ["team"],
      repeat: '{"interval":1,"unit":"week","weekdays":[2]}' },
    { id: "s4", title: "Press kit", list: "todo", order: 4000, labels: ["launch"] },
    { id: "s5", title: "Update the pricing page", list: "in-progress", order: 1000, due: iso(0), labels: ["site"], assignees: ["jules-park"] },
    { id: "s6", title: "QA the Windows build", list: "in-progress", order: 2000, due: iso(3), labels: ["release"],
      assignees: ["sam-ortiz", "maya-chen"], steps: [["Installer", true], ["Updates", true], ["Sync conflicts", false]] },
    { id: "s7", title: "Final icon", list: "done", order: 1000, labels: ["design"], assignees: ["jules-park"], completed: true },
    { id: "s8", title: "Beta feedback round", list: "done", order: 2000, labels: ["launch"], completed: true }
  ];
  await page.evaluate((files) => {
    const api = (window as unknown as { __LIMN_E2E__: { externalEditCard(name: string, content: string): void } }).__LIMN_E2E__;
    for (const [name, content] of files) api.externalEditCard(name, content);
  }, seeds.map((seed) => [`${seed.id}.md`, cardFile(launch, seed)] as [string, string]));

  await page.locator('[data-testid^="board-nav-"]', { hasText: "Spring launch" }).click();
  await expect(page.getByTestId("list-done").locator(".task-card")).toHaveCount(2);
  await page.mouse.move(1430, 890);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: output! });
});
