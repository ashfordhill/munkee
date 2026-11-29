import type { Page } from "@playwright/test";
import { createStudy, design, expect, fanItem, openFan, ready, test, tile } from "./studio.ts";

const settingsOf = async (page: Page, id: string, element: string) =>
  (await design(page, id)).architecture.studio.elements.find((row) => row.element === element)
    ?.settings;

test("sets a database's read replicas and a service's copies and limits by mouse", async ({
  page,
}) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Optional settings", "blank", "Simple");
  try {
    await page.getByRole("button", { name: "Collapse chat", exact: true }).click();
    await openFan(page, "User", "Add action");
    await fanItem(page, "Consume").click();
    await ready(page);
    await openFan(page, "Consume", "Add linked tile");
    await fanItem(page, "Microservice").click();
    await ready(page);
    await openFan(page, "Microservice", "Add linked tile");
    await fanItem(page, "Database").click();
    await ready(page);
    const inspector = page.locator(".studio-inspector");
    const options = inspector.getByRole("heading", { name: "Options", exact: true });

    // The database: Read replicas is empty until a number is typed, and Undo empties it again.
    await tile(page, "Database").click({ position: { x: 20, y: 12 } });
    const replicas = inspector.getByLabel("Read replicas", { exact: true });
    await expect(replicas).toHaveValue("");
    await replicas.fill("1");
    await options.click();
    await expect.poll(() => settingsOf(page, id, "database")).toMatchObject({ readReplicas: 1 });
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect
      .poll(async () => (await settingsOf(page, id, "database"))?.readReplicas)
      .toBeUndefined();
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect.poll(() => settingsOf(page, id, "database")).toMatchObject({ readReplicas: 1 });

    // The service: its copies and its limits.
    await tile(page, "Microservice").click({ position: { x: 20, y: 12 } });
    await inspector.getByLabel("Maximum replicas", { exact: true }).fill("4");
    await options.click();
    await expect.poll(() => settingsOf(page, id, "microservice")).toMatchObject({ maxReplicas: 4 });
    await inspector.getByLabel("Request timeout (milliseconds)", { exact: true }).fill("250");
    await options.click();
    await expect
      .poll(() => settingsOf(page, id, "microservice"))
      .toMatchObject({ maxReplicas: 4, requestTimeoutMs: 250 });
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
