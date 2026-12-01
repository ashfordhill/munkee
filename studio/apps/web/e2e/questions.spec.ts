import type { Page } from "@playwright/test";
import {
  addModuleFrom,
  clickLine,
  createStudy,
  expect,
  pickFrom,
  ready,
  stillBoard,
  test,
  tile,
} from "./studio.ts";

type Saved = {
  architecture: { studio: { answers?: { key: string; answer?: string; doesNotApply?: string }[] } };
};
async function answers(page: Page, id: string) {
  const res = await page.request.get(`/api/projects/${id}/design`);
  expect(res.ok()).toBe(true);
  return ((await res.json()).design as Saved).architecture.studio.answers ?? [];
}
/** Selects tile `from`, then adds `kind` after it from its fan. */
async function add(page: Page, from: string, tab: string, kind: string) {
  await stillBoard(page);
  await tile(page, from).click();
  await expect(tile(page, from)).toHaveClass(/selected/);
  await pickFrom(page, from, tab, kind);
  await ready(page);
}
/** Renames the selected tile in its inspector. */
async function rename(page: Page, name: string) {
  const field = page.locator(".studio-inspector").getByLabel("Name", { exact: true });
  await field.fill(name);
  await field.blur();
  await ready(page);
}
const count = (page: Page, name: string) => tile(page, name).locator(".lane-question-mark");

test("asks a design's questions on its pieces and takes their answers by mouse", async ({
  page,
}) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const id = await createStudy(page, "E2E Questions", "blank", "Simple");
  try {
    await page.getByRole("button", { name: "Collapse chat", exact: true }).click();
    // Produce → Front door (a gateway) → Orders and Catalog; Orders → a database and an outside
    // API; Catalog → a cache; Consume → a worker.
    await add(page, "User", "Add action", "Produce");
    await add(page, "Produce", "Add linked tile", "Gateway");
    // The second takes the next free default name: IDs, which names start from, stay on rename.
    for (const [made, name] of [
      ["Microservice", "Orders"],
      ["Microservice 2", "Catalog"],
    ] as const) {
      await add(page, "Gateway", "Add linked tile", "Microservice");
      await tile(page, made).click();
      await expect(
        page.locator(".studio-inspector").getByLabel("Name", { exact: true }),
      ).toHaveValue(made);
      await rename(page, name);
    }
    await add(page, "Orders", "Add linked tile", "Database");
    await add(page, "Orders", "Add linked tile", "External API");
    await add(page, "Catalog", "Add linked tile", "Cache");
    await add(page, "User", "Add action", "Consume");
    await add(page, "Consume", "Add linked tile", "Worker service");

    // Counts on the canvas: the design's own on the user, each tile's on it, a link's on its line.
    // The design's 8 include running and watching it (backups, shared rules, changes to tables);
    // the gateway's 4 how many copies of it run and who is calling; Orders, which writes the
    // database, is also asked what changes as time passes.
    await expect(count(page, "User")).toHaveText("8");
    await expect(count(page, "Gateway")).toHaveText("4");
    await expect(count(page, "Orders")).toHaveText("2");
    await expect(count(page, "Database")).toHaveText("7");
    await expect(page.locator(".board .board-line-mark .lane-question-mark")).not.toHaveCount(0);

    // The panel: every open question, with a count; a click selects its piece.
    const header = page.getByRole("button", { name: /open questions: list them/ });
    await header.click();
    const panel = page.locator("[data-open-questions]");
    // The count settles once the last tile's save is in: read it when the header and the panel
    // agree.
    let total = 0;
    await expect(async () => {
      total = Number(await header.textContent());
      await expect(panel.getByRole("heading")).toHaveText(`Open questions · ${total}`, {
        timeout: 1000,
      });
    }).toPass();
    expect(total).toBeGreaterThan(10);
    await panel.getByRole("button", { name: /^How long may one request to Orders run/ }).click();
    const inspector = page.locator(".studio-inspector");
    await expect(inspector.getByLabel("Name", { exact: true })).toHaveValue("Orders");
    // Orders keeps the ID it was made with ("microservice"): renames keep IDs, so keys hold.
    const limits = inspector.locator('[data-question="service-limits@microservice"]');
    await expect(limits).toContainText("How long may one request to Orders run");
    await expect(limits).toContainText("Why it matters");
    await expect(limits).toContainText("A complete answer");

    // Answer it by typing.
    const box = limits.getByLabel("Answer", { exact: true });
    await box.fill("2 s; 100 at once for one copy; up to 6 copies.");
    await box.blur();
    await expect
      .poll(async () => (await answers(page, id)).map((item) => item.key))
      .toEqual(["service-limits@microservice"]);
    await expect(count(page, "Orders")).toHaveText("1");
    await expect(limits.locator(".studio-question-state")).toHaveText("Answered");

    // A link's questions in its inspector; a choice fills the answer, which stays editable.
    const link = (
      await page.request.get(`/api/projects/${id}/design`).then((res) => res.json())
    ).design.connections.find(
      (item: { from: { element: string }; to: { element: string } }) =>
        item.from.element === "microservice" && item.to.element === "external-api",
    ).id as string;
    await clickLine(page, link);
    const call = inspector.locator('[data-question="outside-call@microservice+external-api"]');
    await expect(call).toContainText("How long does Orders wait for External API");
    await call.getByRole("button", { name: /It fails in a way that can be tried again/ }).click();
    const callBox = call.getByLabel("Answer", { exact: true });
    await expect(callBox).toHaveValue("It fails in a way that can be tried again");
    await callBox.fill("800 ms, 20 at once. It fails in a way that can be tried again.");
    await callBox.blur();
    await expect
      .poll(
        async () =>
          (await answers(page, id)).find((item) => item.key.startsWith("outside-call"))?.answer,
      )
      .toBe("800 ms, 20 at once. It fails in a way that can be tried again.");

    // Marked as not applying, with a reason.
    const repeat = inspector.locator('[data-question="outside-repeat@microservice+external-api"]');
    await repeat.getByRole("button", { name: "Doesn't apply here…" }).click();
    const reason = repeat.getByLabel("Why it doesn't apply here", { exact: true });
    await reason.fill("Orders never retries a call to it.");
    await reason.blur();
    await expect(repeat.locator(".studio-question-state")).toHaveText("Doesn't apply");

    // Undo takes the mark back, Redo puts it again.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect
      .poll(async () => (await answers(page, id)).some((item) => item.doesNotApply))
      .toBe(false);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect
      .poll(async () => (await answers(page, id)).some((item) => item.doesNotApply))
      .toBe(true);

    // A question about something a design often lacks offers its usual reason as one click,
    // which stays editable; Undo takes it back.
    await stillBoard(page);
    await tile(page, "Database").click();
    const split = inspector.locator('[data-question="data-split@database"]');
    await expect(split).toContainText("If the data of Database is split across several stores");
    await split
      .getByRole("button", { name: "Doesn't apply: Database is one store: its data is not split." })
      .click();
    await expect(split.getByLabel("Why it doesn't apply here", { exact: true })).toHaveValue(
      "Database is one store: its data is not split.",
    );
    await expect(split.locator(".studio-question-state")).toHaveText("Doesn't apply");
    await expect(count(page, "Database")).toHaveText("6");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect
      .poll(async () =>
        (await answers(page, id)).some((item) => item.key === "data-split@database"),
      )
      .toBe(false);
    await expect(count(page, "Database")).toHaveText("7");
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await answers(page, id)).find((item) => item.key === "data-split@database")
            ?.doesNotApply,
      )
      .toBe("Database is one store: its data is not split.");

    // The blueprint serves both, and lists the open ones.
    const blueprint = await (
      await page.request.get(`/api/projects/${id}/blueprint?version=3`)
    ).json();
    const served = blueprint.connections.find((item: { id: string }) => item.id === link).questions;
    expect(served.map((item: { state: string }) => item.state)).toEqual([
      "answered",
      "does-not-apply",
    ]);
    expect(blueprint.openQuestions).toHaveLength(total - 4);

    // A new Rate limiter's limit and window are settings Munkee wrote: its question stays open
    // until they are confirmed, which one click does.
    await stillBoard(page);
    await tile(page, "Catalog").click();
    await addModuleFrom(page, tile(page, "Catalog"), "Rate limiter");
    const limit = inspector.locator('li[data-question^="limit-and-key@"]');
    await expect(limit.locator(".studio-question-state")).toHaveText("Open");
    await expect(limit).toContainText("Munkee may have filled these in itself");
    await limit.getByRole("button", { name: /^Confirm the settings/ }).click();
    await expect(limit.getByLabel("Answer", { exact: true })).toHaveValue(
      /^As the settings say: Rate limiter allows 100 requests in a window; the window of Rate limiter is 60 s/,
    );
    await expect
      .poll(async () =>
        (await answers(page, id)).some(
          (item) => item.key.startsWith("limit-and-key@") && item.answer?.startsWith("As the"),
        ),
      )
      .toBe(true);
    await expect(limit.locator(".studio-question-state")).toHaveText("Answered");
    expect(errors).toEqual([]);
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
});
