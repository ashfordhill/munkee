// A tile both lanes enter: a drag in Connect mode from the Produce action onto a Gateway that the
// Consume action already enters gives it a second entry, drawn from each action, with Undo and
// Redo. Neither entry can move to the lane the other holds.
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

const entriesOf = async (page: Page, id: string) =>
  ((await design(page, id)).architecture.studio.entries ?? []) as {
    id: string;
    lane: string;
    element: string;
  }[];

test("gives a tile an entry from each lane by mouse", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Both lanes", "blank", "Simple");
  try {
    // Consume → Gateway → Microservice, then a Produce action with no entry yet.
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
    await tile(page, "User").click();
    await openFan(page, "User", "Add action");
    await fanItem(page, "Produce").click();
    await ready(page);
    await expect(tile(page, "Produce")).toBeVisible();
    const before = await lines(page).count();

    // Connect mode: Produce onto the Gateway, which Consume already enters.
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await dragOnto(page, tile(page, "Produce"), tile(page, "Gateway"));
    await page.mouse.up();
    await ready(page);
    await page.getByRole("button", { name: "Pointer", exact: true }).click();
    await expect
      .poll(async () => (await entriesOf(page, id)).map((entry) => [entry.lane, entry.element]))
      .toEqual([
        ["download", "gateway"],
        ["upload", "gateway"],
      ]);
    await expect(lines(page)).toHaveCount(before + 1);
    const upload = (await entriesOf(page, id)).find((entry) => entry.lane === "upload");
    if (!upload) throw new Error("No upload entry.");

    // The new entry's inspector: it can't move to the lane the Gateway's other entry holds.
    await clickLine(page, upload.id);
    const inspector = page.locator(".studio-inspector");
    await expect(inspector.getByText("Lane entry, upload lane", { exact: true })).toBeVisible();
    await expect(
      inspector.getByRole("button", { name: "Download lane", exact: true }),
    ).toBeDisabled();
    await expect(
      inspector.getByRole("button", { name: "Download lane", exact: true }),
    ).toHaveAttribute("title", "Gateway already starts the download lane.");

    // A second drag from Produce onto the Gateway is refused: it already starts that lane.
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await dragOnto(page, tile(page, "Produce"), tile(page, "Gateway"));
    await page.mouse.up();
    await page.getByRole("button", { name: "Pointer", exact: true }).click();
    expect(await entriesOf(page, id)).toHaveLength(2);

    // Undo takes the second entry back; Redo restores it.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(async () => (await entriesOf(page, id)).length).toBe(1);
    await expect(lines(page)).toHaveCount(before);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect.poll(async () => (await entriesOf(page, id)).length).toBe(2);
    await expect(lines(page)).toHaveCount(before + 1);

    // The blueprint serves an entry for each action.
    const blueprint = await (await page.request.get(`/api/projects/${id}/blueprint`)).json();
    expect(
      blueprint.entries.map((entry: { action: string; element: string }) => [
        entry.action,
        entry.element,
      ]),
    ).toEqual([
      ["Consume", "gateway"],
      ["Produce", "gateway"],
    ]);
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
