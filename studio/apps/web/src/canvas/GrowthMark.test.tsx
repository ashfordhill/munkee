// A growth mark is a plain glyph on its tile's kind-label line (a container's header), its words
// in its tooltip and in the inspector's lines, drawn hollow once its question says why.
import type { GrowthMark } from "@munkee/spec";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GrowthMarkList } from "./GrowthMark.tsx";
import { ContainerTile } from "./tiles/ContainerTile.tsx";
import { Tile } from "./tiles/Tile.tsx";

afterEach(cleanup);
const ceiling: GrowthMark = {
  mark: "growth-ceiling",
  tile: "orders-db",
  work: "writes",
  requests: ["Pay"],
  via: [{ id: "orders", name: "Orders" }],
  copies: [{ id: "orders", name: "Orders", count: "up to 4 copies" }],
  question: "write-growth@orders-db",
  says: "Orders DB is one store with a single primary (Split and When the primary stops not set), so every write to it goes to one copy.",
};
const holder: GrowthMark = {
  mark: "single-holder",
  tile: "orders-db",
  work: "data",
  requests: ["Pay"],
  via: [{ id: "orders", name: "Orders" }],
  copies: [],
  says: "Orders DB keeps one copy of its data and nothing takes over when it stops.",
};

describe("growth marks", () => {
  it("sit before a tile's kind label, one glyph each, with their words as tooltips", () => {
    const { container } = render(
      <Tile kind="database" name="Orders DB" label="Database" marks={[ceiling, holder]} />,
    );
    const line = container.querySelector(".lane-tile-kind-line");
    expect(line?.textContent).toBe("Database");
    expect(
      screen.getAllByRole("img").map((mark) => [mark.getAttribute("aria-label"), mark.title]),
    ).toEqual([
      ["Growth ceiling", `Growth ceiling: ${ceiling.says}`],
      ["Single holder", `Single holder: ${holder.says}`],
    ]);
  });

  it("are drawn hollow, with the answer, once their question says why", () => {
    render(
      <Tile
        kind="database"
        name="Orders DB"
        label="Database"
        marks={[{ ...ceiling, explained: "300 writes a second at most." }]}
      />,
    );
    const mark = screen.getByRole("img", { name: "Growth ceiling" });
    expect(mark.dataset.explained).toBe("true");
    expect(mark.title).toMatch(/Answered in its question: 300 writes a second at most\.$/);
  });

  it("follow a container's title, and leave a tile without marks as it was", () => {
    const { container } = render(
      <ContainerTile kind="service" name="Orders" label="Service" rows={[]} marks={[ceiling]} />,
    );
    expect(container.querySelector(".lane-container-header .lane-growth-marks")).not.toBeNull();
    cleanup();
    const plain = render(<Tile kind="database" name="Orders DB" label="Database" />);
    expect(plain.container.querySelector(".lane-tile-kind-line")).toBeNull();
    expect(plain.container.querySelector(".lane-tile-kind")?.textContent).toBe("Database");
  });

  it("are listed in the inspector in words, with nothing to dismiss them", () => {
    render(<GrowthMarkList marks={[{ ...ceiling, explained: "Measured." }, holder]} />);
    expect(screen.getByRole("list", { name: "Growth marks" }).textContent).toBe(
      `Growth ceiling. ${ceiling.says} Answered in its question: Measured.Single holder. ${holder.says}`,
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
