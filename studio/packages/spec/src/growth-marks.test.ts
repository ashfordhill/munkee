// Growth ceilings and single holders: worked out from the graph, the same every time, said as facts
// and cleared only by changing the design.
import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import { growthMarksOfBlueprint } from "./growth-marks.ts";
import { installedSupport } from "./installed-support.ts";
import {
  designBlueprint,
  designBlueprintSchema,
  designBlueprintV3,
  designBlueprintV3Schema,
  designGrowthMarks,
} from "./studio-blueprint.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { buildSupportedAuthoringCommand } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}
const settingsOf = (design: DesignDocument, element: string) =>
  design.architecture?.studio?.elements.find((row) => row.element === element)?.settings as
    | Record<string, unknown>
    | undefined;
const edit = (design: DesignDocument, element: string, change: Record<string, unknown>) => {
  const settings: Record<string, unknown> = { ...settingsOf(design, element), ...change };
  for (const key of Object.keys(settings)) if (settings[key] === undefined) delete settings[key];
  return run(design, { type: "edit", element, settings } as StudioCommand);
};
const add = (
  design: DesignDocument,
  from: string | { lane: "upload" | "download" },
  id: string,
  name: string,
  kind: string,
) =>
  run(design, {
    type: "addTile",
    from: typeof from === "string" ? { tile: from } : from,
    side: "after",
    tile: { id, name, kind },
    linkId: `${typeof from === "string" ? from : from.lane}-${id}`,
    ...(!design.architecture && { system: { name: "Shop" } }),
  } as StudioCommand);
const link = (design: DesignDocument, from: string, to: string) =>
  run(design, {
    type: "linkTiles",
    from: { tile: from },
    to,
    linkId: `${from}-${to}`,
  } as StudioCommand);
const action = (design: DesignDocument, lane: "upload" | "download", name: string) =>
  run(design, { type: "renameAction", lane, name } as StudioCommand);

/**
 * Pay (upload) → Orders → Orders DB, which Orders writes; Look up (download) → Catalog, which
 * reads Orders DB. Orders runs 2 to 6 copies and Catalog 3.
 */
function shop(): DesignDocument {
  let design = add(emptyDesign(), { lane: "upload" }, "orders", "Orders", "service");
  design = add(design, "orders", "orders-db", "Orders DB", "database");
  design = add(design, { lane: "download" }, "catalog", "Catalog", "service");
  design = link(design, "catalog", "orders-db");
  design = action(design, "upload", "Pay");
  design = action(design, "download", "Look up");
  design = edit(design, "orders", { minReplicas: 2, maxReplicas: 6 });
  return edit(design, "catalog", { minReplicas: 3, maxReplicas: 3 });
}
const marks = (design: DesignDocument) => designGrowthMarks(design);
const kinds = (design: DesignDocument) => marks(design).map((item) => `${item.mark}@${item.tile}`);

describe("growth marks", () => {
  it("mark one database behind services with copies as a ceiling and a single holder", () => {
    const design = shop();
    expect(marks(design)).toEqual([
      {
        mark: "growth-ceiling",
        tile: "orders-db",
        work: "reads and writes",
        requests: ["Look up", "Pay"],
        via: [
          { id: "catalog", name: "Catalog" },
          { id: "orders", name: "Orders" },
        ],
        copies: [
          { id: "catalog", name: "Catalog", count: "3 copies" },
          { id: "orders", name: "Orders", count: "2 to 6 copies" },
        ],
        question: "write-growth@orders-db",
        says: "Orders DB is one store with a single primary (Split and When the primary stops not set), so every read and write to it goes to one copy, however many copies of Catalog (3 copies) and Orders (2 to 6 copies) run. Reads and writes come from Catalog and Orders, for Look up and Pay.",
      },
      {
        mark: "single-holder",
        tile: "orders-db",
        work: "data",
        requests: ["Look up", "Pay"],
        via: [
          { id: "catalog", name: "Catalog" },
          { id: "orders", name: "Orders" },
        ],
        copies: [],
        question: "primary-stops@orders-db",
        says: "Orders DB keeps one copy of its data and nothing takes over when it stops (Copies and When the primary stops not set), so while it is stopped what it holds is unreachable to Catalog and Orders, for Look up and Pay.",
      },
    ]);
  });

  it("are worked out the same every time, and served in both blueprint versions", () => {
    const design = shop();
    expect(marks(design)).toEqual(marks(structuredClone(design)));
    for (const blueprint of [designBlueprint(design), designBlueprintV3(design)]) {
      const db = blueprint.resources.find((item) => item.id === "orders-db");
      expect(db?.marks?.map((item) => item.mark)).toEqual(["growth-ceiling", "single-holder"]);
      expect(db?.marks?.[0]).toMatchObject({
        via: ["catalog", "orders"],
        copies: ["catalog", "orders"],
        question: "write-growth@orders-db",
      });
      expect(blueprint.services.every((item) => !item.marks)).toBe(true);
    }
    expect(() => designBlueprintSchema.parse(designBlueprint(design))).not.toThrow();
    expect(() => designBlueprintV3Schema.parse(designBlueprintV3(design))).not.toThrow();
  });

  it("need parts with more copies on the paths: one copy in front caps nothing more", () => {
    let design = edit(shop(), "orders", { minReplicas: undefined, maxReplicas: undefined });
    design = edit(design, "catalog", { minReplicas: undefined, maxReplicas: undefined });
    expect(kinds(design)).toEqual(["single-holder@orders-db"]);
    design = edit(design, "orders", { maxReplicas: 1 });
    expect(kinds(design)).toEqual(["single-holder@orders-db"]);
  });

  it("cap only writes when reads have a replica, and then nothing is held alone", () => {
    const design = edit(shop(), "orders-db", { readReplicas: 1 });
    expect(marks(design)).toMatchObject([
      {
        mark: "growth-ceiling",
        work: "writes",
        requests: ["Pay"],
        via: [{ id: "orders", name: "Orders" }],
        copies: [{ id: "orders", count: "2 to 6 copies" }],
        says: "Orders DB is one store with a single primary (Split and When the primary stops not set), so every write to it goes to one copy, however many copies of Orders (2 to 6 copies) run. Writes come from Orders, for Pay.",
      },
    ]);
  });

  it("change when the store is split and a copy takes over, and go when both are", () => {
    let design = edit(shop(), "orders-db", { split: "by-key" });
    design = edit(design, "orders-db", { partitionKey: "customer_id", splitStores: 4 });
    // Split: no ceiling; each store still holds its share alone.
    expect(marks(design)).toMatchObject([
      {
        mark: "single-holder",
        says: "Each of the 4 stores of Orders DB keeps one copy of its share of the data and nothing takes over when one stops (Copies and When the primary stops not set), so while one is stopped its share is unreachable to Catalog and Orders, for Look up and Pay.",
      },
    ]);
    // A copy that nothing promotes still leaves writes waiting, but the data is not held alone.
    design = edit(design, "orders-db", { copies: "asynchronous", primaryStops: "writes-refused" });
    expect(kinds(design)).toEqual([]);
    // One store again, with a promoted copy: the ceiling is back, the single holder is not.
    design = edit(design, "orders-db", {
      split: "one-store",
      partitionKey: undefined,
      splitStores: undefined,
      primaryStops: "copy-promoted",
      promotedBy: "Patroni",
    });
    expect(kinds(design)).toEqual(["growth-ceiling@orders-db"]);
    // No single primary: a store that grows by itself caps nothing.
    design = edit(design, "orders-db", {
      primaryStops: "no-single-primary",
      promotedBy: undefined,
    });
    expect(kinds(design)).toEqual([]);
  });

  it("hold with copies set to None, whatever the rest says", () => {
    const design = edit(shop(), "orders-db", { copies: "none", primaryStops: "writes-refused" });
    expect(kinds(design)).toEqual(["growth-ceiling@orders-db", "single-holder@orders-db"]);
  });

  it("say why a ceiling is acceptable once its question is answered in words, and stay", () => {
    let design = run(shop(), {
      type: "answerQuestion",
      key: "write-growth@orders-db",
      answer: "One primary is enough: 300 writes a second at the peak, measured at 2,000.",
    });
    expect(marks(design)[0]).toMatchObject({
      mark: "growth-ceiling",
      explained: "One primary is enough: 300 writes a second at the peak, measured at 2,000.",
    });
    expect(marks(design)[1]).not.toHaveProperty("explained");
    expect(
      designBlueprint(design).resources.find((item) => item.id === "orders-db")?.marks?.[0],
    ).toMatchObject({ explained: expect.stringMatching(/^One primary is enough/) });
    // Settings that answer a question explain nothing: the store holds its data alone.
    design = edit(design, "orders-db", { copies: "none", primaryStops: "writes-refused" });
    expect(marks(design)[1]).toMatchObject({ mark: "single-holder" });
    expect(marks(design)[1]).not.toHaveProperty("explained");
    // Marked as not applying, a question explains nothing either.
    design = run(design, {
      type: "answerQuestion",
      key: "primary-stops@orders-db",
      doesNotApply: "We accept it.",
    });
    expect(marks(design)[1]).not.toHaveProperty("explained");
  });

  it("mark a gateway with a fixed count in front of services that run more", () => {
    let design = add(emptyDesign(), { lane: "upload" }, "door", "Front door", "gateway");
    design = add(design, "door", "orders", "Orders", "service");
    design = action(design, "upload", "Pay");
    design = edit(design, "door", { minReplicas: 2, maxReplicas: 2 });
    expect(kinds(design)).toEqual([]);
    design = edit(design, "orders", { maxReplicas: 6 });
    expect(marks(design)).toEqual([
      {
        mark: "growth-ceiling",
        tile: "door",
        work: "requests",
        requests: ["Pay"],
        via: [],
        copies: [{ id: "orders", name: "Orders", count: "up to 6 copies" }],
        question: "front-door-copies@door",
        says: "Front door runs a fixed 2 copies (Minimum and Maximum replicas 2), so every request it handles goes to those 2 copies, however many copies of Orders (up to 6 copies) run. The requests of Pay pass through it.",
      },
    ]);
    // A count that can grow is no ceiling.
    design = edit(design, "door", { maxReplicas: 4 });
    expect(kinds(design)).toEqual([]);
  });

  it("mark a part pinned to one copy behind parts with copies, and a standalone cache", () => {
    let design = add(emptyDesign(), { lane: "upload" }, "door", "Front door", "gateway");
    design = add(design, "door", "orders", "Orders", "service");
    design = add(design, "orders", "hot", "Hot cache", "cache");
    design = edit(design, "door", { minReplicas: 3, maxReplicas: 3 });
    design = edit(design, "orders", { maxReplicas: 1 });
    expect(marks(design)).toMatchObject([
      {
        mark: "growth-ceiling",
        tile: "orders",
        work: "requests",
        requests: ["Produce"],
        via: [{ id: "door" }],
        copies: [{ id: "door", count: "3 copies" }],
        question: "service-limits@orders",
        says: "Orders is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Front door (3 copies) run. Requests come from Front door, for Produce.",
      },
    ]);
    // A fixed count below the copies on its paths is a ceiling too.
    design = edit(design, "orders", { maxReplicas: 2, minReplicas: 2 });
    expect(kinds(design)).toEqual(["growth-ceiling@orders"]);
    design = edit(design, "orders", { maxReplicas: 4 });
    design = edit(design, "door", { maxReplicas: 6 });
    design = edit(design, "hot", { topology: "standalone" });
    expect(marks(design)).toMatchObject([
      {
        tile: "hot",
        question: "ready-made-part@hot",
        copies: [
          { id: "door", count: "3 to 6 copies" },
          { id: "orders", count: "2 to 4 copies" },
        ],
        says: "Hot cache is a standalone cache (one node), so every request it handles goes to that one copy, however many copies of Front door (3 to 6 copies) and Orders (2 to 4 copies) run. Requests come from Orders, for Produce.",
      },
    ]);
    expect(kinds(edit(design, "hot", { topology: "cluster" }))).toEqual([]);
  });

  it("follow work through a queue to the worker that writes the store", () => {
    let design = add(emptyDesign(), { lane: "upload" }, "orders", "Orders", "service");
    design = add(design, "orders", "jobs", "Jobs", "queue");
    design = add(design, "jobs", "writer", "Writer", "worker");
    design = add(design, "writer", "ledger", "Ledger", "database");
    design = edit(design, "writer", { minReplicas: 1, maxReplicas: 8 });
    design = edit(design, "ledger", { readReplicas: 2 });
    expect(marks(design)).toMatchObject([
      {
        mark: "growth-ceiling",
        tile: "ledger",
        work: "writes",
        requests: ["Produce"],
        via: [{ id: "writer" }],
        copies: [{ id: "writer", count: "1 to 8 copies" }],
        question: "write-growth@ledger",
      },
    ]);
  });

  it("read nothing but the blueprint's own fields", () => {
    const blueprint = designBlueprint(shop());
    expect(growthMarksOfBlueprint(blueprint)).toEqual(
      marks(shop()).map(({ question: _question, ...item }) => item),
    );
  });
});
