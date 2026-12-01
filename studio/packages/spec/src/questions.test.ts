import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, designSchema, emptyDesign } from "./design.ts";
import { installedSupport } from "./installed-support.ts";
import { designBlueprint, designBlueprintV3, designQuestions } from "./studio-blueprint.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { openQuestionCounts, questionsInOrder } from "./studio-questions.ts";
import { studioChanges } from "./studio-review.ts";
import { buildSupportedAuthoringCommand } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}
const refusal = (design: DesignDocument, command: StudioCommand) => {
  try {
    run(design, command);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
};
const tile = (from: string, id: string, name: string, kind: string): StudioCommand =>
  ({
    type: "addTile",
    from: { tile: from },
    side: "after",
    tile: { id, name, kind },
    linkId: `${from}-${id}`,
  }) as StudioCommand;

/**
 * Upload → Front door (a gateway) → Orders and Catalog (services); Orders → Orders DB and
 * Payments (an outside API); Catalog → Catalog cache; and a Reports worker from the download lane.
 */
function shop(): DesignDocument {
  let design = run(emptyDesign(), {
    type: "addTile",
    from: { lane: "upload" },
    side: "after",
    tile: { id: "front-door", name: "Front door", kind: "gateway" },
    linkId: "upload-front-door",
    system: { name: "Shop" },
  });
  design = run(design, tile("front-door", "orders", "Orders", "service"));
  design = run(design, tile("front-door", "catalog", "Catalog", "service"));
  design = run(design, tile("orders", "orders-db", "Orders DB", "database"));
  design = run(design, tile("catalog", "catalog-cache", "Catalog cache", "cache"));
  design = run(design, tile("orders", "payments", "Payments", "external-api"));
  return design;
}
const keys = (design: DesignDocument) => designQuestions(design).map((item) => item.key);
const answer = (design: DesignDocument, key: string, text: string) =>
  run(design, { type: "answerQuestion", key, answer: text });

describe("a design's questions", () => {
  it("are worked out from what is drawn, with the names of its pieces", () => {
    expect(keys(shop())).toEqual([
      "stop-time",
      "dead-copy",
      "request-identity-memory",
      "watching",
      "shared-rules",
      "shape-changes",
      "backups",
      "units-and-facts",
      "ready-made-part@front-door",
      "ready-made-part@catalog-cache",
      "ready-made-part@orders-db",
      "way-in-limits@front-door",
      "front-door-copies@front-door",
      "caller-identity@front-door",
      "service-limits@catalog",
      "service-limits@orders",
      "gateway-wait-and-resend@front-door+catalog",
      "gateway-wait-and-resend@front-door+orders",
      "outside-call@orders+payments",
      "outside-repeat@orders+payments",
      "write-growth@orders-db",
      "primary-stops@orders-db",
      "round-trips@orders-db",
      "record-history@orders-db",
      "row-growth@orders-db",
      "data-split@orders-db",
      "cache-contract@catalog-cache",
      "own-logic-waits@orders",
    ]);
    const call = designQuestions(shop()).find(
      (item) => item.key === "outside-call@orders+payments",
    );
    expect(call).toMatchObject({
      question: "outside-call",
      scope: "link",
      place: { link: "orders-payments" },
      about: [
        { id: "orders", name: "Orders", type: "tile" },
        { id: "payments", name: "Payments", type: "tile" },
      ],
      state: "open",
      ask: "How long does Orders wait for Payments, how many calls to it may be waiting at once and how many a second may all copies of Orders make together, and what becomes of the work in hand when Payments does not answer in time?",
    });
    expect(call?.choices.map((item) => item.choice)).toEqual([
      "It fails in a way that can be tried again",
      "It goes on without that part",
      "It is accepted, and the call is made later",
      "It is held for a person to decide",
    ]);
    expect(call?.completeAnswer).toBe(
      "A time in milliseconds, a number of calls at once, a rate for all copies together (and for each destination where they differ), whether the call is made before, inside or after the step that saves the change it belongs to, and one of the choices.",
    );
    // The database's questions, on its tile; a split is asked with its usual reason to decline.
    const split = designQuestions(shop()).find((item) => item.key === "data-split@orders-db");
    expect(split).toMatchObject({
      place: { tile: "orders-db" },
      state: "open",
      notHere: "Orders DB is one store: its data is not split.",
    });
    const growth = designQuestions(shop()).find((item) => item.key === "write-growth@orders-db");
    expect(growth?.concerns.map((piece) => piece.name)).toEqual(["Orders"]);
    expect(growth?.notHere).toBeUndefined();
    const stop = designQuestions(shop()).find((item) => item.key === "stop-time");
    expect(stop?.place).toBe("design");
    expect(stop?.concerns.map((piece) => piece.name).sort()).toEqual(["Catalog", "Orders"]);
  });

  it("follow what is drawn: a module's questions are its own", () => {
    let design = run(shop(), {
      type: "addModule",
      host: "catalog",
      kind: "rate-limiter",
      id: "catalog-limiter",
    });
    design = run(design, {
      type: "connectModule",
      module: "catalog-limiter",
      slot: "store",
      target: { tile: "catalog-cache" },
    });
    const limiter = designQuestions(design).filter(
      (item) => item.about[0]?.id === "catalog-limiter",
    );
    expect(limiter.map((item) => [item.key, item.place])).toEqual([
      ["limit-and-key@catalog-limiter", { module: "catalog-limiter" }],
      ["limiter-store-away@catalog-limiter+catalog-cache", { module: "catalog-limiter" }],
    ]);
    // A new limiter's limit and window are settings Munkee wrote itself: they are shown, in the
    // inspector's words, but the question stays open until someone confirms them or answers.
    expect(limiter[0]).toMatchObject({ state: "open", confirmSettings: true });
    expect(limiter[0]?.known).toEqual([
      "Rate limiter allows 100 requests in a window",
      "the window of Rate limiter is 60 s",
      "Rate limiter tells callers apart by: Signed-in account",
    ]);
    const counts = openQuestionCounts(designQuestions(design));
    expect(counts.get("module:catalog-limiter")).toBe(2);
    expect(counts.get("design")).toBe(8);
    expect(counts.get("link:orders-payments")).toBe(2);
  });
});

describe("answering", () => {
  it("keeps the answer in the design under the question's key, served on its piece", () => {
    const design = answer(shop(), "outside-call@orders+payments", "800 ms, 20 at once.\nIt fails.");
    expect(design.architecture?.studio?.answers).toEqual([
      { key: "outside-call@orders+payments", answer: "800 ms, 20 at once.\nIt fails." },
    ]);
    expect(designSchema.parse(JSON.parse(JSON.stringify(design)))).toEqual(design);
    const call = designQuestions(design).find(
      (item) => item.key === "outside-call@orders+payments",
    );
    expect(call).toMatchObject({ state: "answered", answer: "800 ms, 20 at once.\nIt fails." });

    for (const blueprint of [designBlueprint(design), designBlueprintV3(design)]) {
      const link = blueprint.connections.find((item) => item.id === "orders-payments");
      expect(link?.questions?.map((item) => [item.key, item.state, item.answer])).toEqual([
        ["outside-call@orders+payments", "answered", "800 ms, 20 at once.\nIt fails."],
        ["outside-repeat@orders+payments", "open", undefined],
      ]);
      expect(blueprint.system.questions?.map((item) => item.key)).toEqual([
        "stop-time",
        "dead-copy",
        "request-identity-memory",
        "watching",
        "shared-rules",
        "shape-changes",
        "backups",
        "units-and-facts",
      ]);
      expect(
        blueprint.resources.find((item) => item.id === "orders-db")?.questions?.map((q) => q.key),
      ).toEqual([
        "ready-made-part@orders-db",
        "write-growth@orders-db",
        "primary-stops@orders-db",
        "round-trips@orders-db",
        "record-history@orders-db",
        "row-growth@orders-db",
        "data-split@orders-db",
      ]);
      expect(blueprint.openQuestions.map((item) => item.key)).not.toContain(
        "outside-call@orders+payments",
      );
      expect(blueprint.openQuestions).toHaveLength(27);
      expect(blueprint.openQuestions[0]).toEqual({
        key: "stop-time",
        on: { kind: "system", id: "system" },
        ask: "How long may a copy of each part listed take to finish what it has in hand after it is told to stop, and does it stop being sent new work before it stops?",
      });
      expect(
        blueprint.openQuestions.find((item) => item.key === "round-trips@orders-db")?.on,
      ).toEqual({ kind: "resource", id: "orders-db" });
    }
  });

  it("can mark a question as not applying, with the reason, and take the mark back", () => {
    let design = answer(shop(), "dead-copy", "Within 10 s; failed back.");
    design = run(design, {
      type: "answerQuestion",
      key: "dead-copy",
      doesNotApply: "One copy of each service runs.",
    });
    const question = () => designQuestions(design).find((item) => item.key === "dead-copy");
    expect(question()).toMatchObject({
      state: "does-not-apply",
      doesNotApply: "One copy of each service runs.",
      answer: "Within 10 s; failed back.",
    });
    expect(designBlueprint(design).system.questions?.[1]).toMatchObject({
      key: "dead-copy",
      state: "does-not-apply",
      doesNotApply: "One copy of each service runs.",
    });
    // A blank reason says it applies after all; the answer is still there.
    design = run(design, { type: "answerQuestion", key: "dead-copy", doesNotApply: "  " });
    expect(question()).toMatchObject({ state: "answered", answer: "Within 10 s; failed back." });
    // A blank answer removes it, and the question is open again.
    design = run(design, { type: "answerQuestion", key: "dead-copy", answer: "" });
    expect(question()?.state).toBe("open");
    expect(design.architecture?.studio?.answers).toBeUndefined();
  });

  it("refuses a question the design doesn't raise, and an edit that changes nothing", () => {
    expect(refusal(shop(), { type: "answerQuestion", key: "page-size@orders", answer: "50" })).toBe(
      'This design raises no question "page-size@orders" now. Read the design\'s questions for their keys.',
    );
    const design = answer(shop(), "stop-time", "30 s");
    expect(refusal(design, { type: "answerQuestion", key: "stop-time", answer: "30 s" })).toBe(
      "The question already has that answer.",
    );
    expect(refusal(shop(), { type: "answerQuestion", key: "stop-time", answer: "" })).toBe(
      "The question has no answer to remove.",
    );
    expect(refusal(shop(), { type: "answerQuestion", key: "stop-time" })).toMatch(
      /^Give an answer/,
    );
    expect(refusal(shop(), { type: "answerQuestion", key: "Stop time", answer: "x" })).toMatch(
      /question key/,
    );
  });

  it("keeps an answer whose question no longer arises, and serves it again when it does", () => {
    // Catalog reads Orders DB, which Orders writes: how fresh must Catalog's reads be?
    const linked = run(shop(), {
      type: "linkTiles",
      from: { tile: "catalog" },
      to: "orders-db",
      linkId: "catalog-orders-db",
    } as StudioCommand);
    const key = "read-promise@catalog+orders-db";
    expect(keys(linked)).toContain(key);
    const answered = answer(linked, key, "5 s old at most.");
    const removed = run(answered, {
      type: "removeLink",
      link: "catalog-orders-db",
    } as StudioCommand);
    expect(keys(removed)).not.toContain(key);
    expect(removed.architecture?.studio?.answers).toEqual([{ key, answer: "5 s old at most." }]);
    expect(JSON.stringify(designBlueprintV3(removed))).not.toContain("5 s old at most.");
    expect(refusal(removed, { type: "answerQuestion", key, answer: "x" })).toMatch(
      /raises no question/,
    );

    const back = run(removed, {
      type: "linkTiles",
      from: { tile: "catalog" },
      to: "orders-db",
      linkId: "catalog-orders-db-2",
    } as StudioCommand);
    expect(designQuestions(back).find((item) => item.key === key)).toMatchObject({
      state: "answered",
      answer: "5 s old at most.",
      place: { link: "catalog-orders-db-2" },
    });
  });

  it("forgets the answers about a tile or a module that is removed, so a new one with its ID starts clean", () => {
    let design = answer(shop(), "outside-call@orders+payments", "800 ms; it fails.");
    design = answer(design, "service-limits@catalog", "2 s, 100, 6 copies");
    design = run(design, { type: "removeTile", tile: "payments" } as StudioCommand);
    expect(design.architecture?.studio?.answers?.map((item) => item.key)).toEqual([
      "service-limits@catalog",
    ]);
    const again = run(design, tile("orders", "payments", "Payments", "external-api"));
    expect(
      designQuestions(again).find((item) => item.key === "outside-call@orders+payments"),
    ).toMatchObject({ state: "open" });

    design = run(design, { type: "addModule", host: "catalog", kind: "rate-limiter", id: "lim" });
    design = answer(design, "limit-and-key@lim", "10 a minute for each account.");
    design = run(design, { type: "removeModule", module: "lim" });
    expect(design.architecture?.studio?.answers?.map((item) => item.key)).toEqual([
      "service-limits@catalog",
    ]);
  });

  it("keeps its key when a piece is renamed", () => {
    const design = run(answer(shop(), "service-limits@orders", "2 s, 100, 6 copies"), {
      type: "edit",
      element: "orders",
      name: "Checkout",
    } as StudioCommand);
    const limits = designQuestions(design).find((item) => item.key === "service-limits@orders");
    expect(limits?.ask).toMatch(/^How long may one request to Checkout run/);
    expect(limits?.answer).toBe("2 s, 100, 6 copies");
  });

  it("counts an answer as a change of the design, as chat reports what it saved", () => {
    const before = shop();
    expect(studioChanges(before, answer(before, "stop-time", "30 s"))).toEqual([
      { type: "answer", id: "stop-time", name: "stop-time", change: "added" },
    ]);
  });

  it("lists open questions first", () => {
    const design = answer(shop(), "stop-time", "30 s");
    const order = questionsInOrder(designQuestions(design)).map((item) => item.state);
    expect(order.indexOf("answered")).toBe(order.length - 1);
  });
});
