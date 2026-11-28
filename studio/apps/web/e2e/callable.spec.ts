/** RG05 mouse connection/refusal uses the same installed call contract as chat/export. */

import { callableDesign } from "../../../packages/spec/src/fixtures/callable.ts";
import { studioStudySeedOperations } from "../../../packages/spec/src/fixtures/studies/index.ts";
import { runStudioCommands } from "../../../packages/spec/src/fixtures/v2-modules.ts";
import { createStudy, design, dragOnto, expect, ready, stillBoard, test, tile } from "./studio.ts";

test("Custom call connects only to complete Favorites by mouse and adds no capability endpoint", async ({
  page,
}) => {
  const id = await createStudy(page, "E2E RG05 callable", "blank");
  try {
    const fixture = callableDesign();
    const link = fixture.architecture?.studio?.componentConnections?.find(
      (item) => item.from === "favorite-summary",
    );
    if (!link) throw Error("No call link");
    const seed = runStudioCommands(fixture, [{ type: "disconnectModule", link: link.id }]);
    const response = await page.request.post(`/api/projects/${id}/operations`, {
      data: { baseRevision: 0, source: "api", ops: studioStudySeedOperations(seed) },
    });
    expect(response.ok(), await response.text()).toBe(true);
    await page.reload();
    await ready(page);
    await page.getByRole("button", { name: "Collapse chat", exact: true }).click();
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await stillBoard(page);
    const row = (module: string) =>
      page.locator(`.board .lane-container-row[data-module="${module}"]`);
    const dot = row("favorite-summary").locator(".lane-container-row-dot");
    const before = await design(page, id);
    await dragOnto(page, dot, row("item-reader"));
    await expect(page.locator(".board-connect-tip")).toHaveText(
      "Favorite summary's call must be a Favorites.",
    );
    await page.mouse.up();
    await expect(page.locator(".studio-notice")).toHaveText(
      "Favorite summary's call must be a Favorites.",
    );
    await page.getByRole("button", { name: "Dismiss notice" }).click();
    expect((await design(page, id)).revision).toBe(before.revision);
    await dragOnto(page, dot, row("favorite-items"));
    await page.mouse.up();
    const arrow = tile(page, "Account API").locator(".lane-container-loader");
    await expect(
      arrow.getByRole("img", { name: "Favorite summary to Favorite items", exact: true }),
    ).toBeVisible();
    const saved = await design(page, id);
    expect(saved.revision).toBe(before.revision + 1);
    const blueprint = await (
      await page.request.get(`/api/projects/${id}/blueprint?version=3`)
    ).json();
    expect(blueprint.componentLinks).toContainEqual({
      id: "favorite-summary-favorite-items",
      service: "account-api",
      from: "favorite-summary",
      to: { kind: "component", id: "favorite-items" },
    });
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
});
