import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, designSchema, emptyDesign } from "./design.ts";
import { installedSupport } from "./installed-support.ts";
import { noteLimit } from "./note.ts";
import { designBlueprint, designBlueprintV3 } from "./studio-blueprint.ts";
import { designNote, type NoteTarget, notedPieces } from "./studio-notes.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { buildSupportedAuthoringCommand } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}
const note = (design: DesignDocument, on: NoteTarget, text: string) =>
  run(design, { type: "setNote", on, note: text });

/** Upload → Orders (a service) → Orders store. */
function shopWithoutModule(): DesignDocument {
  const design = run(emptyDesign(), {
    type: "addTile",
    from: { lane: "upload" },
    side: "after",
    tile: { id: "orders", name: "Orders", kind: "service" },
    linkId: "upload-orders",
    system: { name: "Shop" },
  });
  return run(design, {
    type: "addTile",
    from: { tile: "orders" },
    side: "after",
    tile: { id: "orders-store", name: "Orders store", kind: "database" },
    linkId: "orders-orders-store",
  });
}
/** The same, with a Data access module in Orders. */
function shop(): DesignDocument {
  return run(shopWithoutModule(), {
    type: "addModule",
    host: "orders",
    kind: "data-access",
    id: "orders-data",
  });
}

const every: [NoteTarget, string][] = [
  ["design", "Peak is 2,000 orders a minute."],
  [{ tile: "orders" }, "Idempotency key on every POST.\nKeep it for 24 hours."],
  [{ module: "orders-data" }, "Use one transaction per order."],
  [{ link: "orders-orders-store" }, "Pool of 20 connections."],
  [{ link: "upload-orders" }, "Mobile clients retry on 503."],
  [{ action: "upload" }, "A customer places an order."],
];

describe("notes", () => {
  it("attach to the design, a tile, a module, a link, an entry and an action", () => {
    let design = shop();
    for (const [on, text] of every) design = note(design, on, text);
    for (const [on, text] of every) expect(designNote(design, on)).toBe(text);
    expect(design.architecture?.system.note).toBe("Peak is 2,000 orders a minute.");
    expect(
      design.architecture?.studio?.elements.find((item) => item.element === "orders")?.note,
    ).toBe("Idempotency key on every POST.\nKeep it for 24 hours.");
    const marks = notedPieces(design);
    expect(marks.design).toBe(true);
    expect([...marks.tiles]).toEqual(["orders"]);
    expect([...marks.modules]).toEqual(["orders-data"]);
    expect([...marks.links].sort()).toEqual(["orders-orders-store", "upload-orders"]);
    expect([...marks.actions]).toEqual(["upload"]);
    // A saved design with notes reads back unchanged.
    expect(designSchema.parse(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("keep their text as written, line breaks and blank lines included", () => {
    const text = "  Indented first line\n\n- step one\n- step two\n\ttabbed\n";
    const design = note(shop(), { tile: "orders" }, text);
    expect(designNote(design, { tile: "orders" })).toBe(text);
    // Windows line endings are stored as line feeds.
    expect(designNote(note(shop(), "design", "a\r\nb\rc"), "design")).toBe("a\nb\nc");
  });

  it("allow long text, up to the limit", () => {
    expect(noteLimit).toBeGreaterThanOrEqual(4000);
    const long = `${"x".repeat(79)}\n`.repeat(noteLimit / 80);
    expect(long).toHaveLength(noteLimit);
    expect(designNote(note(shop(), { tile: "orders" }, long), { tile: "orders" })).toBe(long);
    expect(() => note(shop(), { tile: "orders" }, `${long}x`)).toThrow("characters or fewer");
    expect(() => note(shop(), { tile: "orders" }, "a\u0000b")).toThrow("plain text");
  });

  it("are removed by blank text, and an unchanged note is no edit", () => {
    let design = note(shop(), { module: "orders-data" }, "Keep it simple.");
    expect(() => note(design, { module: "orders-data" }, "Keep it simple.")).toThrow(
      "already reads that way",
    );
    design = note(design, { module: "orders-data" }, "  \n ");
    expect(designNote(design, { module: "orders-data" })).toBeUndefined();
    expect(
      design.architecture?.studio?.components?.find((item) => item.id === "orders-data"),
    ).not.toHaveProperty("note");
    expect(() => note(design, { module: "orders-data" }, "")).toThrow("no note to remove");
    design = note(note(design, "design", "Shop-wide"), "design", "");
    expect(design.architecture?.system).not.toHaveProperty("note");
  });

  it("refuse a piece that isn't there, and a design with no system yet", () => {
    const design = shop();
    expect(() => note(design, { tile: "nowhere" }, "x")).toThrow('There is no tile "nowhere".');
    expect(() => note(design, { module: "nowhere" }, "x")).toThrow('no module "nowhere"');
    expect(() => note(design, { link: "nowhere" }, "x")).toThrow('no link "nowhere"');
    expect(() => note(design, { action: "download" }, "x")).toThrow("no download action");
    expect(() => note(emptyDesign(), "design", "x")).toThrow("Name it first with editSystem");
  });

  it("stay through a rename and go with their piece when it is removed", () => {
    let design = note(shop(), { tile: "orders-store" }, "Postgres 16, one primary.");
    design = run(design, { type: "edit", element: "orders-store", name: "Ledger" });
    expect(designNote(design, { tile: "orders-store" })).toBe("Postgres 16, one primary.");
    design = note(design, { action: "upload" }, "Checkout");
    design = run(design, { type: "renameAction", lane: "upload", name: "Order" });
    expect(designNote(design, { action: "upload" })).toBe("Checkout");
    design = run(design, { type: "removeTile", tile: "orders-store" });
    expect(notedPieces(design).tiles.size).toBe(0);
  });

  it("are served by the blueprint on the piece each belongs to", () => {
    let design = shop();
    for (const [on, text] of every) design = note(design, on, text);
    design = note(design, { tile: "orders-store" }, "Postgres 16.");
    // Blueprint v2 can't hold a design built from modules, so it reads the same notes without one.
    const plain = every
      .filter(([on]) => typeof on === "string" || !("module" in on))
      .reduce(
        (next, [on, text]) => note(next, on, text),
        note(shopWithoutModule(), { tile: "orders-store" }, "Postgres 16."),
      );
    expect(designBlueprint(plain).services[0]?.note).toBe(designNote(plain, { tile: "orders" }));
    for (const blueprint of [designBlueprint(plain), designBlueprintV3(design)]) {
      expect(blueprint.system.note).toBe("Peak is 2,000 orders a minute.");
      const orders = blueprint.services.find((item) => item.id === "orders");
      expect(orders?.note).toBe("Idempotency key on every POST.\nKeep it for 24 hours.");
      if (blueprint.blueprint === 3)
        expect(orders?.components.find((item) => item.id === "orders-data")?.note).toBe(
          "Use one transaction per order.",
        );
      expect(blueprint.resources.find((item) => item.id === "orders-store")?.note).toBe(
        "Postgres 16.",
      );
      expect(blueprint.connections.find((item) => item.id === "orders-orders-store")?.note).toBe(
        "Pool of 20 connections.",
      );
      expect(blueprint.entries).toEqual([
        {
          lane: "upload",
          action: "Produce",
          element: "orders",
          note: "Mobile clients retry on 503.",
        },
      ]);
      expect(blueprint.actions).toEqual([
        { lane: "upload", name: "Produce", note: "A customer places an order." },
      ]);
    }
    // A piece with no note has no note field.
    expect(designBlueprint(shopWithoutModule()).services[0]).not.toHaveProperty("note");
    expect(designBlueprint(shopWithoutModule()).system).not.toHaveProperty("note");
  });
});
