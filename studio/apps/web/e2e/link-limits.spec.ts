// A link's own time limits, by mouse in its inspector: a service's call to an outside API takes
// a Timeout, Tries again and (with tries) a Wait between tries; Undo takes them back. A Gateway's
// link takes Tries again only, and says that its Request timeout is how long it waits.
import type { Page } from "@playwright/test";
import { clickLine, createStudy, design, expect, fanItem, openFan, ready, test } from "./studio.ts";

const settingsOf = async (page: Page, id: string, link: string) =>
  (
    (await design(page, id)).architecture.studio as unknown as {
      connections: { connection: string; settings: Record<string, unknown> }[];
    }
  ).connections.find((item) => item.connection === link)?.settings;
const linkFrom = async (page: Page, id: string, from: string) =>
  (await design(page, id)).connections.find((item) => item.from.element === from)?.id ?? "";

test("sets a link's time limits by mouse", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Link limits", "blank", "Simple");
  try {
    // Produce → Gateway → Microservice → External API.
    await page.getByRole("button", { name: "Collapse chat", exact: true }).click();
    await openFan(page, "User", "Add action");
    await fanItem(page, "Produce").click();
    await ready(page);
    await openFan(page, "Produce", "Add linked tile");
    await fanItem(page, "Gateway").click();
    await ready(page);
    await openFan(page, "Gateway", "Add linked tile");
    await fanItem(page, "Microservice").click();
    await ready(page);
    await openFan(page, "Microservice", "Add linked tile");
    await fanItem(page, "External API").click();
    await ready(page);
    await expect.poll(async () => (await design(page, id)).connections.length).toBe(2);
    const call = await linkFrom(page, id, "microservice");
    const front = await linkFrom(page, id, "gateway");

    // The service's call: Timeout, then Tries again, which brings Wait between tries.
    await clickLine(page, call);
    const inspector = page.locator(".studio-inspector");
    await expect(inspector.getByRole("heading", { name: "Time limits" })).toBeVisible();
    const timeout = inspector.getByLabel("Timeout (milliseconds)", { exact: true });
    await expect(timeout).toHaveValue("");
    await expect(inspector.getByLabel("Wait between tries (milliseconds)")).toHaveCount(0);
    await timeout.fill("2000");
    await timeout.blur();
    await expect.poll(() => settingsOf(page, id, call)).toEqual({ timeoutMs: 2000 });
    const tries = inspector.getByLabel("Tries again (times)", { exact: true });
    await tries.fill("2");
    await tries.blur();
    const wait = inspector.getByLabel("Wait between tries (milliseconds)", { exact: true });
    await wait.fill("250");
    await wait.blur();
    await expect
      .poll(() => settingsOf(page, id, call))
      .toEqual({ timeoutMs: 2000, retry: { mode: "fixed", attempts: 2, delayMs: 250 } });

    // Undo takes the last one back.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect
      .poll(() => settingsOf(page, id, call))
      .toEqual({ timeoutMs: 2000, retry: { mode: "fixed", attempts: 2 } });
    await expect(wait).toHaveValue("");

    // The front door's link: its Request timeout is how long it waits; Tries again 0 is never.
    await clickLine(page, front);
    await expect(
      inspector.getByText("How long it waits is Gateway's Request timeout, not set yet."),
    ).toBeVisible();
    await expect(inspector.getByLabel("Timeout (milliseconds)")).toHaveCount(0);
    const gatewayTries = inspector.getByLabel("Tries again (times)", { exact: true });
    await gatewayTries.fill("0");
    await gatewayTries.blur();
    await expect.poll(() => settingsOf(page, id, front)).toEqual({ retry: { mode: "none" } });

    // Served for builders.
    const blueprint = await (await page.request.get(`/api/projects/${id}/blueprint`)).json();
    expect(blueprint.connections.find((item: { id: string }) => item.id === call)).toMatchObject({
      timeoutMs: 2000,
      retry: { mode: "fixed", attempts: 2 },
    });
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
