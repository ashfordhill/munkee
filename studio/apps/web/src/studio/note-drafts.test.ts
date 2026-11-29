import {
  applyOperations,
  buildSupportedAuthoringCommand,
  type DesignDocument,
  emptyDesign,
  installedSupport,
} from "@munkee/spec";
import { describe, expect, it } from "vitest";
import { noteSpec } from "./note-drafts.ts";

const apply = (design: DesignDocument, ops: Parameters<typeof applyOperations>[1]) => {
  const result = applyOperations(design, ops, { baseRevision: design.revision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
};
function orders(): DesignDocument {
  const batch = buildSupportedAuthoringCommand(
    emptyDesign(),
    {
      type: "addTile",
      from: { lane: "upload" },
      side: "after",
      tile: { id: "orders", name: "Orders", kind: "service" },
      linkId: "upload-orders",
      system: { name: "Shop" },
    },
    installedSupport,
  );
  return apply(emptyDesign(), batch.ops);
}

describe("a Note field's draft", () => {
  it("reads and saves a tile's note with setNote, keeping its line breaks", () => {
    const design = orders();
    const spec = noteSpec("p", { tile: "orders" }, design, "Orders");
    expect(spec?.read(design)).toEqual({ note: "" });
    const text = "Line one\n\nLine three";
    const saved = apply(design, spec?.build(design, { note: text }, ["note"]) ?? []);
    expect(spec?.read(saved)).toEqual({ note: text });
    // Clearing it removes the note; blank text where there is none is no edit.
    const cleared = apply(saved, spec?.build(saved, { note: "" }, ["note"]) ?? []);
    expect(cleared.architecture?.studio?.elements[0]).not.toHaveProperty("note");
    expect(spec?.build(cleared, { note: "  \n" }, ["note"])).toEqual([]);
  });

  it("names the system first when the design has none, in the same edit", () => {
    const design = emptyDesign();
    const spec = noteSpec("p", "design", design, "My project");
    const ops = spec?.build(design, { note: "Start small." }, ["note"]) ?? [];
    const saved = apply(design, ops);
    expect(saved.architecture?.system).toMatchObject({ name: "My project", note: "Start small." });
  });

  it("refuses a note past the limit and has no draft for a piece that isn't there", () => {
    const design = orders();
    const spec = noteSpec("p", { link: "upload-orders" }, design, "Entry");
    expect(spec?.validate({ note: "x".repeat(10_001) }).note).toContain("characters or fewer");
    expect(spec?.validate({ note: "fine" })).toEqual({});
    expect(noteSpec("p", { module: "nowhere" }, design, "Gone")).toBeUndefined();
  });
});
