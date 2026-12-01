// Connection sentences follow the actual direction of each action. Clicking a row opens its other endpoint.
import {
  applyOperations,
  buildSupportedAuthoringCommand,
  designBlueprint,
  installedSupport,
  laneGraph,
} from "@munkee/spec";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { studioArchitectureExample } from "../../../../packages/spec/src/fixtures/studies/index.ts";
import { laneNodeName } from "./LaneCanvas.tsx";
import { ConnectionList, connectionUses } from "./TileInspector.tsx";

afterEach(cleanup);

const design = studioArchitectureExample("studio-tinyurl").design;
const graph = laneGraph(design);
const name = (id: string) => laneNodeName(design, graph, id);
const rows = () =>
  within(screen.getByRole("list", { name: "Connections" }))
    .getAllByRole("button")
    .map((row) => row.getAttribute("aria-label"));

describe("ConnectionList", () => {
  it("lists a tile's lines, incoming first, each with the blueprint's word", () => {
    render(
      <ConnectionList design={design} graph={graph} id="redirect" name={name} onJump={vi.fn()} />,
    );
    expect(rows()).toEqual([
      "Open link calls Redirect service",
      "Redirect service reads and refills URL cache",
      "Redirect service reads from URL database when the cache has no fresh copy",
      "Redirect service publishes to Click events",
    ]);
    expect(screen.getAllByRole("button")[0]?.querySelector("strong")?.textContent).toBe(
      "Open link",
    );
  });

  it("a click on a row calls jump with the other tile's ID", () => {
    const jump = vi.fn();
    render(<ConnectionList design={design} graph={graph} id="shorten" name={name} onJump={jump} />);
    expect(rows()).toEqual([
      "Shorten calls Shorten service",
      "Shorten service writes to URL database",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Shorten service writes to URL database" }));
    expect(jump).toHaveBeenCalledExactlyOnceWith("url-db");
    fireEvent.click(screen.getByRole("button", { name: "Shorten calls Shorten service" }));
    expect(jump).toHaveBeenLastCalledWith("@upload");
  });

  it("lists an action's lines: the user's, then its entries; a consumer's word", () => {
    render(
      <ConnectionList design={design} graph={graph} id="@download" name={name} onJump={vi.fn()} />,
    );
    expect(rows()).toEqual([
      "User chooses Open link",
      "Open link calls Stats API",
      "Open link calls Redirect service",
    ]);
    cleanup();
    render(
      <ConnectionList design={design} graph={graph} id="analytics" name={name} onJump={vi.fn()} />,
    );
    expect(rows()).toEqual([
      "Analytics worker receives messages from Click events",
      "Analytics worker writes to Analytics store",
    ]);
  });
});

describe("connectionUses", () => {
  it("describes a database as a cache fallback only when all its callers are loaders", () => {
    const shared = structuredClone(design);
    shared.architecture?.studio?.componentConnections?.push({
      id: "another-lookup",
      from: "redirect-responder",
      to: { kind: "element", id: "url-db", via: "redirect-db" },
    });
    expect(connectionUses(shared).get("redirect-cache")).toBe("cache");
    expect(connectionUses(shared).get("redirect-db")).toBe("read");
  });

  it("says a queue's line into a database keeps the queue there, not a call", () => {
    const batch = buildSupportedAuthoringCommand(
      design,
      { type: "linkTiles", from: { tile: "click-events" }, to: "analytics-store", linkId: "kept" },
      installedSupport,
    );
    const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(connectionUses(result.design).get("kept")).toBe("kept-in");
    const kept = laneGraph(result.design);
    render(
      <ConnectionList
        design={result.design}
        graph={kept}
        id="click-events"
        name={(id) => laneNodeName(result.design, kept, id)}
        onJump={vi.fn()}
      />,
    );
    expect(rows()).toContain("Click events is kept in Analytics store");
  });

  it("reads a schema-3 design's words too, which blueprint v2 refuses", () => {
    const foundation = studioArchitectureExample("studio-tinyurl-foundation").design;
    expect(() => designBlueprint(foundation)).toThrow(/Blueprint v2 cannot represent/);
    expect(connectionUses(foundation).get("resolve-cache")).toBe("read-write");
    // Worked out once per design.
    expect(connectionUses(foundation)).toBe(connectionUses(foundation));
  });
});
