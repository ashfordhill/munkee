// A queue kept in a database (an outbox): in Connect mode a drag from the queue onto the database
// the service writes draws a solid line, whose inspector says what it means; the queue's
// questions about losing it and its product turn answered, and Undo takes the line back.
import type { Page } from "@playwright/test";
import {
  clickLine,
  createStudy,
  design,
  dragOnto,
  expect,
  fanItem,
  lines,
  openFan,
  ready,
  test,
  tile,
} from "./studio.ts";

const served = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/projects/${id}/blueprint`)).json()) as {
    openQuestions: { key: string }[];
    connections: { id: string; from: { id: string }; to: { id: string }; action: string }[];
  };

test("keeps a queue in a database by mouse", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Kept in", "blank", "Simple");
  try {
    // Produce → Microservice → Database, Microservice → Message channel → Worker service.
    await page.getByRole("button", { name: "Collapse chat", exact: true }).click();
    await openFan(page, "User", "Add action");
    await fanItem(page, "Produce").click();
    await ready(page);
    await openFan(page, "Produce", "Add linked tile");
    await fanItem(page, "Microservice").click();
    await ready(page);
    await openFan(page, "Microservice", "Add linked tile");
    await fanItem(page, "Database").click();
    await ready(page);
    // The layout may still be moving after the Database landed: click until it is selected.
    await expect(async () => {
      await tile(page, "Microservice").click({ position: { x: 20, y: 12 } });
      await expect(tile(page, "Microservice")).toHaveClass(/selected/, { timeout: 1000 });
    }).toPass();
    await openFan(page, "Microservice", "Add linked tile");
    await fanItem(page, "Message channel").click();
    await ready(page);
    await openFan(page, "Message channel", "Add linked tile");
    await fanItem(page, "Worker service").click();
    await ready(page);
    // The user's line, the entry, and the service's, the queue's and the worker's links.
    const before = 5;
    await expect(lines(page)).toHaveCount(before);
    const elementOf = async (kind: string) =>
      (await design(page, id)).architecture.studio.elements.find(
        (row) => row.settings.kind === kind,
      )?.element ?? "";
    const queue = await elementOf("queue");
    const database = await elementOf("database");
    const open = (await served(page, id)).openQuestions.map((item) => item.key);
    expect(open).toEqual(
      expect.arrayContaining([`primary-stops@${queue}`, `ready-made-part@${queue}`]),
    );

    // Connect mode: the queue onto the database.
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await dragOnto(page, tile(page, "Message channel"), tile(page, "Database"));
    await page.mouse.up();
    await ready(page);
    await page.getByRole("button", { name: "Pointer", exact: true }).click();
    await expect(lines(page)).toHaveCount(before + 1);
    const link = (await design(page, id)).connections.find(
      (item) => item.from.element === queue && item.to.element === database,
    );
    expect(link).toMatchObject({
      planned: { label: "Kept in", interaction: "Request / response" },
    });

    // Its inspector says what it means.
    await clickLine(page, link?.id ?? "");
    const inspector = page.locator(".studio-inspector");
    await expect(inspector.getByText("Queue → the database it is kept in")).toBeVisible();
    await expect(inspector.getByText(/Message channel is a table in Database/)).toBeVisible();

    // The queue's questions about losing it and its product are answered by the link.
    await expect
      .poll(async () => (await served(page, id)).openQuestions.map((item) => item.key))
      .not.toContain(`primary-stops@${queue}`);
    const after = (await served(page, id)).openQuestions.map((item) => item.key);
    expect(after).not.toContain(`ready-made-part@${queue}`);
    await tile(page, "Message channel").click({ position: { x: 20, y: 12 } });
    const stops = inspector.locator(`[data-question="primary-stops@${queue}"]`);
    await expect(stops).toHaveAttribute("data-state", "answered");
    await stops.locator("summary").click();
    await expect(
      stops.getByText(/Message channel is kept in Database: it has the copies/),
    ).toBeVisible();

    // Undo takes the line back, and the questions with it.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(lines(page)).toHaveCount(before);
    await expect
      .poll(async () => (await served(page, id)).openQuestions.map((item) => item.key))
      .toContain(`primary-stops@${queue}`);
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
