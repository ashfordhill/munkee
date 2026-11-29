import type { Locator, Page } from "@playwright/test";
import {
  addModuleFrom,
  clickLine,
  createStudy,
  expect,
  fanItem,
  openFan,
  ready,
  test,
  tile,
} from "./studio.ts";

type Saved = {
  architecture: {
    system: { note?: string };
    studio: {
      elements: { element: string; note?: string }[];
      components: { id: string; note?: string }[];
      connections: { connection: string; note?: string }[];
      entries: { id: string; note?: string }[];
      actions: { lane: string; note?: string }[];
    };
  };
};
async function saved(page: Page, id: string): Promise<Saved> {
  const res = await page.request.get(`/api/projects/${id}/design`);
  expect(res.ok()).toBe(true);
  return (await res.json()).design;
}
/** Types the note into the inspector's Note field by mouse and keyboard, then leaves it. */
async function writeNote(page: Page, text: string) {
  const field = page.locator(".studio-inspector").getByLabel("Note", { exact: true });
  await field.click();
  await field.fill(text);
  await field.blur();
}
const mark = (scope: Locator) => scope.locator(".lane-note-mark");

test("writes a note on the design, a tile, a module, a link, an entry and an action by mouse", async ({
  page,
}) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Notes", "blank");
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
    await addModuleFrom(page, tile(page, "Microservice"), "Custom");
    await ready(page);
    const studio = async () => (await saved(page, id)).architecture.studio;
    const service = (await studio()).elements.find((row) => row.element === "microservice");
    expect(service).toBeDefined();
    await expect(mark(page.locator(".board"))).toHaveCount(0);

    // The design's note: the user opens the system's inspector, where its name is edited.
    await tile(page, "User").click();
    await expect(
      page.locator(".studio-inspector").getByLabel("Name", { exact: true }),
    ).toBeVisible();
    const designNote = "Peak: 2,000 requests a second.\n\nKeep p99 under 150 ms.";
    await writeNote(page, designNote);
    await expect
      .poll(async () => (await saved(page, id)).architecture.system.note)
      .toBe(designNote);
    await expect(mark(tile(page, "User"))).toHaveCount(1);

    // A tile's note, in its inspector under its Description.
    await tile(page, "Microservice").locator(".lane-container-header").click();
    const inspector = page.locator(".studio-inspector");
    const labels = await inspector
      .locator("form label")
      .evaluateAll((nodes) => nodes.map((node) => node.textContent));
    expect(labels.slice(0, 3)).toEqual(["Name", "Description", "Note"]);
    const tileNote = "Idempotency key on every POST.\nKeep keys 24 hours.";
    await writeNote(page, tileNote);
    await expect
      .poll(
        async () => (await studio()).elements.find((row) => row.element === "microservice")?.note,
      )
      .toBe(tileNote);
    await expect(mark(tile(page, "Microservice").locator(".lane-container-header"))).toHaveCount(1);

    // A module's note, on its page; its row on the canvas gets the mark.
    await inspector.getByRole("button", { name: /^Open Custom/ }).click();
    await writeNote(page, "Hand-written: retries with jitter.");
    const moduleId = (await studio()).components[0]?.id ?? "";
    await expect
      .poll(async () => (await studio()).components[0]?.note)
      .toBe("Hand-written: retries with jitter.");
    await expect(mark(tile(page, "Microservice").locator(".lane-container-row"))).toHaveCount(1);

    // A link's note, in the connection's inspector; the line gets the mark.
    const link = (await saved(page, id)).architecture.studio.connections[0]?.connection ?? "";
    await clickLine(page, link);
    await writeNote(page, "Pool of 20 connections.");
    await expect
      .poll(async () => (await studio()).connections.find((row) => row.connection === link)?.note)
      .toBe("Pool of 20 connections.");
    await expect(page.locator(`.board-line-mark .lane-note-mark`)).toHaveCount(1);

    // An entry's note and an action's.
    const entry = (await studio()).entries[0]?.id ?? "";
    await clickLine(page, entry);
    await writeNote(page, "Mobile clients retry on 503.");
    await expect
      .poll(async () => (await studio()).entries[0]?.note)
      .toBe("Mobile clients retry on 503.");
    await tile(page, "Consume").click();
    await writeNote(page, "A rider asks for a car.");
    await expect
      .poll(async () => (await studio()).actions.find((row) => row.lane === "download")?.note)
      .toBe("A rider asks for a car.");
    await expect(mark(tile(page, "Consume"))).toHaveCount(1);
    await expect(page.locator(`.board-line-mark .lane-note-mark`)).toHaveCount(2);

    // The blueprint serves each note on its piece.
    const blueprint = await (
      await page.request.get(`/api/projects/${id}/blueprint?version=3`)
    ).json();
    expect(blueprint.system.note).toBe(designNote);
    const served = blueprint.services.find((item: { id: string }) => item.id === "microservice");
    expect(served.note).toBe(tileNote);
    expect(served.components.find((item: { id: string }) => item.id === moduleId).note).toBe(
      "Hand-written: retries with jitter.",
    );
    expect(blueprint.connections.find((item: { id: string }) => item.id === link).note).toBe(
      "Pool of 20 connections.",
    );
    expect(blueprint.entries[0].note).toBe("Mobile clients retry on 503.");
    expect(blueprint.actions[0].note).toBe("A rider asks for a car.");

    // Undo takes the last note back, Redo restores it.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(mark(tile(page, "Consume"))).toHaveCount(0);
    await expect
      .poll(async () => (await studio()).actions.find((row) => row.lane === "download")?.note)
      .toBeUndefined();
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(mark(tile(page, "Consume"))).toHaveCount(1);

    // Clearing the field removes the note and its mark.
    await tile(page, "Microservice").locator(".lane-container-header").click();
    await expect(inspector.getByLabel("Note", { exact: true })).toHaveValue(tileNote);
    await writeNote(page, "");
    await expect
      .poll(async () => (await studio()).elements.find((row) => row.element === "microservice"))
      .not.toHaveProperty("note");
    await expect(mark(tile(page, "Microservice").locator(".lane-container-header"))).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
