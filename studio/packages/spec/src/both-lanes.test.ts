import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, designSchema, emptyDesign } from "./design.ts";
import { designNotesMarkdown } from "./design-notes.ts";
import { installedSupport } from "./installed-support.ts";
import { designBlueprint, designQuestions } from "./studio-blueprint.ts";
import { laneEntryRefusal } from "./studio-lane-commands.ts";
import { laneBands, laneFindings, laneGraph } from "./studio-lanes.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { buildSupportedAuthoringCommand } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  expect(laneFindings(result.design)).toEqual([]);
  return result.design;
}
const refusal = (design: DesignDocument, command: StudioCommand) => {
  try {
    buildSupportedAuthoringCommand(design, command, installedSupport);
  } catch (error) {
    return (error as Error).message;
  }
  return undefined;
};

/** A Gateway both actions enter (Browse and Order), with a service behind it. */
function shop(): DesignDocument {
  const commands: StudioCommand[] = [
    { type: "addAction", lane: "download", name: "Browse", system: { name: "Shop" } },
    { type: "addAction", lane: "upload", name: "Order" },
    {
      type: "addTile",
      from: { lane: "download" },
      side: "after",
      tile: { id: "front-door", name: "Front door", kind: "gateway" },
      linkId: "browse-front-door",
    },
    {
      type: "addTile",
      from: { tile: "front-door" },
      side: "after",
      tile: { id: "orders", name: "Orders", kind: "service" },
      linkId: "front-door-orders",
    },
    {
      type: "linkTiles",
      from: { lane: "upload" },
      to: "front-door",
      link: "sync",
      linkId: "order-front-door",
    },
  ];
  return commands.reduce(run, emptyDesign());
}

describe("a tile both lanes enter", () => {
  it("takes one entry from each action, and sits in the band both lanes share", () => {
    const design = shop();
    expect(design.architecture?.studio?.entries).toEqual([
      { id: "browse-front-door", lane: "download", element: "front-door" },
      { id: "order-front-door", lane: "upload", element: "front-door" },
    ]);
    const graph = laneGraph(design);
    expect(laneBands(graph).nodes.get("front-door")).toBe("shared");
    expect(laneBands(graph).nodes.get("orders")).toBe("shared");
    // Saved and read back unchanged.
    expect(designSchema.parse(JSON.parse(JSON.stringify(design)))).toEqual(design);
  });

  it("refuses a second entry in the same lane, by link and by moving an entry", () => {
    const design = shop();
    expect(
      refusal(design, {
        type: "linkTiles",
        from: { lane: "upload" },
        to: "front-door",
        link: "sync",
        linkId: "order-front-door-2",
      }),
    ).toBe("Front door already starts the upload lane.");
    expect(laneEntryRefusal(design, "browse-front-door", "upload")).toBe(
      "Front door already starts the upload lane.",
    );
    expect(() =>
      run(design, { type: "setEntryLane", entry: "browse-front-door", lane: "upload" }),
    ).toThrow("Front door already starts the upload lane.");
  });

  it("keeps the tile on its other entry when one is removed", () => {
    const design = run(shop(), { type: "removeLink", link: "order-front-door" });
    expect(design.architecture?.studio?.entries).toEqual([
      { id: "browse-front-door", lane: "download", element: "front-door" },
    ]);
    expect(laneBands(laneGraph(design)).nodes.get("front-door")).toBe("download");
  });

  it("is served with both entries, asked once and printed for each action", () => {
    const design = shop();
    const blueprint = designBlueprint(design);
    expect(blueprint.entries).toEqual([
      { lane: "download", action: "Browse", element: "front-door" },
      { lane: "upload", action: "Order", element: "front-door" },
    ]);
    // The questions about a way in are asked once for the tile, whichever action enters it.
    const keys = designQuestions(design).map((item) => item.key);
    expect(keys.filter((key) => key === "way-in-limits@front-door")).toHaveLength(1);
    expect(keys.filter((key) => key === "caller-identity@front-door")).toHaveLength(1);
    const page = designNotesMarkdown(
      designBlueprint(
        run(run(design, { type: "setNote", on: { link: "browse-front-door" }, note: "Reads." }), {
          type: "setNote",
          on: { link: "order-front-door" },
          note: "Writes.",
        }),
      ),
    );
    expect(page).toContain("## Browse → Front door (lane entry)");
    expect(page).toContain("## Order → Front door (lane entry)");
  });

  it("still reads a design stored with a both-lanes entry as one download entry", () => {
    const design = shop();
    const stored = JSON.parse(JSON.stringify(design));
    stored.architecture.studio.entries = [
      { id: "browse-front-door", lane: "both", element: "front-door" },
    ];
    expect(designSchema.parse(stored).architecture?.studio?.entries).toEqual([
      { id: "browse-front-door", lane: "download", element: "front-door" },
    ]);
  });
});
