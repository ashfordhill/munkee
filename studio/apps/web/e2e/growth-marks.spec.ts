// A database behind two services with copies carries a growth ceiling and a single holder on the
// canvas and a line for each in its inspector; splitting it and giving it a promoted copy, by
// mouse in its Options, changes the marks, and Undo brings them back. The settings answer their
// questions and the served blueprint carries the marks.
import type { Page } from "@playwright/test";
import {
  createStudy,
  design,
  dragOnto,
  expect,
  fanItem,
  openFan,
  ready,
  showView,
  test,
  tile,
} from "./studio.ts";

const settingsOf = async (page: Page, id: string, element: string) =>
  (await design(page, id)).architecture.studio.elements.find((row) => row.element === element)
    ?.settings;
const marksOn = (page: Page, name: string) =>
  tile(page, name)
    .locator(".lane-growth-mark")
    .evaluateAll((marks) => marks.map((mark) => mark.getAttribute("data-mark")));
const served = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/projects/${id}/blueprint?version=3`)).json()) as {
    resources: { id: string; marks?: { mark: string; says: string }[] }[];
    connections: { from: { id: string }; to: { id: string }; access?: string }[];
    openQuestions: { key: string }[];
  };

test("marks a database the design can't grow or lose, and follows its settings by mouse", async ({
  page,
}) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Growth marks", "blank", "Simple");
  try {
    // Consume → Microservice → Database, and Consume → Microservice 2 → the same Database.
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
    await tile(page, "Consume").click();
    await openFan(page, "Consume", "Add linked tile");
    await fanItem(page, "Microservice").click();
    await ready(page);
    await expect(tile(page, "Microservice 2")).toBeVisible();
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await dragOnto(page, tile(page, "Microservice 2"), tile(page, "Database"));
    await page.mouse.up();
    await ready(page);
    await page.getByRole("button", { name: "Pointer", exact: true }).click();
    await expect.poll(async () => (await design(page, id)).connections.length).toBe(2);

    // One copy in front of it caps nothing more: only the single holder.
    await expect.poll(() => marksOn(page, "Database")).toEqual(["single-holder"]);
    const inspector = page.locator(".studio-inspector");
    const options = inspector.getByRole("heading", { name: "Options", exact: true });
    for (const name of ["Microservice", "Microservice 2"]) {
      await tile(page, name).click({ position: { x: 20, y: 12 } });
      await inspector.getByLabel("Maximum replicas", { exact: true }).fill("4");
      await options.click();
      await expect
        .poll(async () =>
          (await design(page, id)).architecture.studio.elements.filter(
            (row) => row.settings.maxReplicas === 4,
          ),
        )
        .toHaveLength(name === "Microservice" ? 1 : 2);
    }
    await expect.poll(() => marksOn(page, "Database")).toEqual(["growth-ceiling", "single-holder"]);
    await expect(tile(page, "Database").locator('[data-mark="growth-ceiling"]')).toHaveAttribute(
      "title",
      /^Growth ceiling: Database is one store with a single primary \(Split and When the primary stops not set\), so every read and write to it goes to one copy, however many copies of Microservice \(up to 4 copies\) and Microservice 2 \(up to 4 copies\) run\. .* for Consume\.$/,
    );

    // The inspector says what each mark caps or holds, and why.
    await tile(page, "Database").click({ position: { x: 20, y: 12 } });
    const lines = inspector.getByRole("list", { name: "Growth marks", exact: true });
    await expect(lines.getByRole("listitem")).toHaveText([
      /^Growth ceiling\. Database is one store with a single primary.* for Consume\./,
      /^Single holder\. Database keeps one copy of its data and nothing takes over when it stops/,
    ]);
    // A fact, not a dismissible warning: no button in the lines.
    await expect(lines.getByRole("button")).toHaveCount(0);

    // Which tile writes it is chosen by mouse from the tiles drawn to it; Undo takes it back.
    const writer = inspector.getByLabel("Written by", { exact: true });
    await expect(writer.locator("option")).toHaveText([
      "Unspecified",
      "Microservice",
      "Microservice 2",
    ]);
    await expect(writer).toHaveValue("element:microservice");
    const access = async () =>
      (await served(page, id)).connections
        .filter((link) => link.to.id === "database")
        .map((link) => `${link.from.id} ${link.access}`)
        .sort();
    await expect.poll(access).toEqual(["microservice write", "microservice-2 read"]);
    await writer.selectOption({ label: "Microservice 2" });
    await expect.poll(access).toEqual(["microservice read", "microservice-2 write"]);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(access).toEqual(["microservice write", "microservice-2 read"]);
    await expect(writer).toHaveValue("element:microservice");

    // Split by a key: the ceiling goes, the single holder stays, and the settings answer the
    // question about more writes.
    await inspector.getByLabel("Split", { exact: true }).selectOption({ label: "Split by a key" });
    await inspector.getByLabel("Split key", { exact: true }).fill("customer_id");
    await inspector.getByLabel("Number of stores", { exact: true }).fill("4");
    await options.click();
    await expect
      .poll(() => settingsOf(page, id, "database"))
      .toMatchObject({ split: "by-key", partitionKey: "customer_id", splitStores: 4 });
    await expect.poll(() => marksOn(page, "Database")).toEqual(["single-holder"]);
    await expect(lines.getByRole("listitem")).toHaveText([
      /^Single holder\. Each of the 4 stores of Database keeps one copy of its share/,
    ]);
    await expect(
      inspector.locator('[data-question="write-growth@database"] .studio-question-state'),
    ).toHaveText("Answered");

    // A copy that a named thing promotes: nothing is held alone any more.
    await inspector.getByLabel("Copies", { exact: true }).selectOption({ label: "Asynchronous" });
    await inspector
      .getByLabel("When the primary stops", { exact: true })
      .selectOption({ label: "A copy is promoted" });
    await inspector.getByLabel("Promoted by", { exact: true }).fill("Patroni");
    await options.click();
    await expect
      .poll(() => settingsOf(page, id, "database"))
      .toMatchObject({
        copies: "asynchronous",
        primaryStops: "copy-promoted",
        promotedBy: "Patroni",
      });
    await expect.poll(() => marksOn(page, "Database")).toEqual([]);
    await expect(lines).toHaveCount(0);
    await expect.poll(async () => (await served(page, id)).resources[0]?.marks).toBeUndefined();

    // Undo takes back Promoted by, the promotion and the copies: the single holder is back.
    for (let step = 0; step < 3; step += 1)
      await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(async () => (await settingsOf(page, id, "database"))?.copies).toBeUndefined();
    await expect.poll(() => marksOn(page, "Database")).toEqual(["single-holder"]);
    await expect
      .poll(async () => (await served(page, id)).resources[0]?.marks?.map((item) => item.mark))
      .toEqual(["single-holder"]);

    // Back to one store: the ceiling is back too, in the Detailed view as well.
    await inspector.getByLabel("Split", { exact: true }).selectOption({ label: "One store" });
    await expect
      .poll(() => settingsOf(page, id, "database"))
      .toEqual({
        kind: "database",
        engine: "unspecified",
        provider: "unspecified",
        split: "one-store",
      });
    await showView(page, "Detailed");
    await expect.poll(() => marksOn(page, "Database")).toEqual(["growth-ceiling", "single-holder"]);
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
