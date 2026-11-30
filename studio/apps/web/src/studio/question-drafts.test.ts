import {
  applyOperations,
  buildSupportedAuthoringCommand,
  type DesignDocument,
  emptyDesign,
  installedSupport,
  type StudioCommand,
} from "@munkee/spec";
import { describe, expect, it } from "vitest";
import { answerSpec, openCounts, questionsAt } from "./question-drafts.ts";

const run = (design: DesignDocument, command: StudioCommand) => {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: design.revision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
};
/** Upload → Orders → Payments (an outside API). */
function shop(): DesignDocument {
  const orders = run(emptyDesign(), {
    type: "addTile",
    from: { lane: "upload" },
    side: "after",
    tile: { id: "orders", name: "Orders", kind: "service" },
    linkId: "upload-orders",
    system: { name: "Shop" },
  });
  return run(orders, {
    type: "addTile",
    from: { tile: "orders" },
    side: "after",
    tile: { id: "payments", name: "Payments", kind: "external-api" },
    linkId: "orders-payments",
  });
}
const apply = (design: DesignDocument, ops: Parameters<typeof applyOperations>[1]) => {
  const result = applyOperations(design, ops, { baseRevision: design.revision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
};
const key = "outside-call@orders+payments";

describe("a question's draft", () => {
  it("saves the answer with answerQuestion, and only the fields that changed", () => {
    const design = shop();
    const spec = answerSpec("p", key, design);
    expect(spec?.read(design)).toEqual({ answer: "", doesNotApply: "" });
    const saved = apply(
      design,
      spec?.build(design, { answer: "800 ms\nfails", doesNotApply: "" }, ["answer"]) ?? [],
    );
    expect(spec?.read(saved)).toEqual({ answer: "800 ms\nfails", doesNotApply: "" });
    const marked = apply(
      saved,
      spec?.build(saved, { answer: "800 ms\nfails", doesNotApply: "Not here." }, [
        "doesNotApply",
      ]) ?? [],
    );
    expect(spec?.read(marked)).toEqual({ answer: "800 ms\nfails", doesNotApply: "Not here." });
    // The same text again is no edit.
    expect(spec?.build(marked, { answer: "800 ms\nfails", doesNotApply: "Not here." }, [])).toEqual(
      [],
    );
  });

  it("is absent for a question the design doesn't raise, and refuses an over-long answer", () => {
    expect(answerSpec("p", "page-size@orders", shop())).toBeUndefined();
    const spec = answerSpec("p", key, shop());
    expect(spec?.validate({ answer: "x".repeat(10_001), doesNotApply: "" }).answer).toMatch(
      /10,000/,
    );
  });

  it("lists a place's questions open first, and counts the open ones by place", () => {
    const design = run(shop(), { type: "answerQuestion", key, answer: "800 ms" });
    expect(questionsAt(design, { link: "orders-payments" }).map((item) => item.state)).toEqual([
      "open",
      "answered",
    ]);
    expect(openCounts(design).get("link:orders-payments")).toBe(1);
    // stop-time, dead-copy, watching and shared-rules.
    expect(openCounts(design).get("design")).toBe(4);
  });
});
