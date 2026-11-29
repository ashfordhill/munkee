// A piece with a note carries one small mark on the canvas and nothing else: a tile, an action,
// the user (the design's note), a container's header and a module's row.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NOTE_MARK_LABEL } from "./NoteMark.tsx";
import { ActionTile } from "./tiles/ActionTile.tsx";
import { ActorTile } from "./tiles/ActorTile.tsx";
import { ContainerTile } from "./tiles/ContainerTile.tsx";
import { Tile } from "./tiles/Tile.tsx";

afterEach(cleanup);
const marks = () => screen.queryAllByRole("img", { name: NOTE_MARK_LABEL });

describe("a note's mark", () => {
  it("shows on a tile, an action and the user only when they have a note", () => {
    render(<Tile kind="service" name="Orders" label="Service" />);
    render(<ActionTile lane="upload" name="Order" />);
    render(<ActorTile />);
    expect(marks()).toHaveLength(0);
    cleanup();
    render(<Tile kind="service" name="Orders" label="Service" noted />);
    render(<ActionTile lane="upload" name="Order" noted />);
    render(<ActorTile noted />);
    expect(marks()).toHaveLength(3);
    // The mark is all there is: no note text on the canvas.
    expect(document.body.textContent?.replace(/\s+/g, "")).toBe("OrdersServiceOrderUser");
  });

  it("sits left of a warning mark, after it in the corner", () => {
    const { container } = render(
      <Tile kind="service" name="Orders" label="Service" warnings={["Check it."]} noted />,
    );
    expect(container.querySelector(".lane-warning-mark + .lane-note-mark")).not.toBeNull();
  });

  it("shows on a container's header and on the rows of modules with a note", () => {
    const row = (module: string, index: number) => ({
      module,
      host: "orders",
      name: module,
      kind: "custom" as const,
      index,
      y: 64 + 32 * index,
      connects: false,
      connected: false,
    });
    const { container } = render(
      <ContainerTile
        kind="service"
        name="Orders"
        label="Service"
        rows={[row("intake", 0), row("ledger", 1)]}
        noted
        notedModules={new Set(["ledger"])}
      />,
    );
    expect(container.querySelector(".lane-container-header .lane-note-mark")).not.toBeNull();
    expect(
      [...container.querySelectorAll("li")].map((li) => [
        li.dataset.module,
        !!li.querySelector(".lane-note-mark"),
      ]),
    ).toEqual([
      ["intake", false],
      ["ledger", true],
    ]);
  });
});
