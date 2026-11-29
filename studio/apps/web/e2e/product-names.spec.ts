import type { Page } from "@playwright/test";
import { createStudy, design, expect, fanItem, openFan, ready, test, tile } from "./studio.ts";

const settingsOf = async (page: Page, id: string, element: string) =>
  (await design(page, id)).architecture.studio.elements.find((row) => row.element === element)
    ?.settings;

test("types a product that isn't listed, and picks a listed one, by mouse", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Product names", "blank", "Simple");
  try {
    await page.getByRole("button", { name: "Collapse chat", exact: true }).click();
    await openFan(page, "User", "Add action");
    await fanItem(page, "Consume").click();
    await ready(page);
    await openFan(page, "Consume", "Add linked tile");
    await fanItem(page, "Gateway").click();
    await ready(page);
    await openFan(page, "Gateway", "Add linked tile");
    await fanItem(page, "Microservice").click();
    await ready(page);
    await openFan(page, "Microservice", "Add linked tile");
    await fanItem(page, "Database").click();
    await ready(page);
    const inspector = page.locator(".studio-inspector");

    // The Gateway's product: the list stays, and Other… opens a box for the name.
    await tile(page, "Gateway").click({ position: { x: 20, y: 12 } });
    const product = inspector.getByLabel("Gateway product", { exact: true });
    await expect(product).toHaveValue("traefik");
    await expect(tile(page, "Gateway").locator(".lane-tile-product")).toHaveText("Traefik");
    await expect(product.locator("option")).toHaveText([
      "Unspecified",
      "Envoy",
      "Kong",
      "NGINX",
      "Traefik",
      "Amazon API Gateway",
      "External",
      "Other (type its name)…",
    ]);
    await product.selectOption({ label: "Other (type its name)…" });
    const name = inspector.getByLabel("Gateway product name", { exact: true });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("");
    await name.fill("HAProxy");
    await name.blur();
    await expect.poll(() => settingsOf(page, id, "gateway")).toMatchObject({ provider: "HAProxy" });
    await expect(tile(page, "Gateway").locator(".lane-tile-product")).toHaveText("HAProxy");
    await expect(product).toHaveValue("@other");

    // Undo puts the listed product back, Redo the typed one; a listed pick closes the box.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(tile(page, "Gateway").locator(".lane-tile-product")).toHaveText("Traefik");
    await expect(name).toHaveCount(0);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(name).toHaveValue("HAProxy");
    await product.selectOption({ label: "Envoy" });
    await expect.poll(() => settingsOf(page, id, "gateway")).toMatchObject({ provider: "envoy" });
    await expect(name).toHaveCount(0);

    // A database's engine, typed; its provider list then offers every listed provider.
    await tile(page, "Database").click({ position: { x: 20, y: 12 } });
    const engine = inspector.getByLabel("Engine", { exact: true });
    await expect(engine).toHaveValue("unspecified");
    await engine.selectOption({ label: "Other (type its name)…" });
    const engineName = inspector.getByLabel("Engine name", { exact: true });
    await engineName.fill("CockroachDB");
    await engineName.blur();
    await expect
      .poll(() => settingsOf(page, id, "database"))
      .toMatchObject({ engine: "CockroachDB", provider: "unspecified" });
    await expect(tile(page, "Database").locator(".lane-tile-kind")).toHaveText("Database");
    await expect(tile(page, "Database").locator(".lane-tile-product")).toHaveText("CockroachDB");
    const provider = inspector.getByLabel("Provider", { exact: true });
    await provider.selectOption({ label: "Neon" });
    await expect
      .poll(() => settingsOf(page, id, "database"))
      .toMatchObject({ engine: "CockroachDB", provider: "neon" });

    // An empty name is never saved: the field says what it needs.
    await provider.selectOption({ label: "Other (type its name)…" });
    await expect(inspector.getByText("Type the product's name.", { exact: true })).toBeVisible();
    await inspector.getByLabel("Provider name", { exact: true }).fill("PlanetScale");
    await inspector.getByLabel("Provider name", { exact: true }).blur();
    await expect
      .poll(() => settingsOf(page, id, "database"))
      .toMatchObject({ engine: "CockroachDB", provider: "PlanetScale" });

    // The blueprint serves the names as typed.
    const blueprint = await (await page.request.get(`/api/projects/${id}/blueprint`)).json();
    expect(
      blueprint.resources.find((item: { id: string }) => item.id === "database").settings,
    ).toMatchObject({ engine: "CockroachDB", provider: "PlanetScale" });
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
