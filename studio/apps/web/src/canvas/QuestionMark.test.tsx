// A piece with open questions carries a small count: a tile, the user (the design's own
// questions), a container's header and a module's row. None when nothing is open.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ActorTile } from "./tiles/ActorTile.tsx";
import { ContainerTile } from "./tiles/ContainerTile.tsx";
import { Tile } from "./tiles/Tile.tsx";

afterEach(cleanup);

describe("an open-question count", () => {
  it("shows on a tile and the user only while questions are open", () => {
    render(<Tile kind="service" name="Orders" label="Service" questions={0} />);
    render(<ActorTile />);
    expect(screen.queryAllByRole("img", { name: /open question/ })).toHaveLength(0);
    cleanup();
    render(<Tile kind="service" name="Orders" label="Service" questions={2} />);
    render(<ActorTile questions={1} />);
    expect(screen.getByRole("img", { name: "2 open questions" }).textContent).toBe("2");
    expect(screen.getByRole("img", { name: "1 open question" }).textContent).toBe("1");
  });

  it("shows on a container and after a module's name on its row", () => {
    render(
      <ContainerTile
        kind="service"
        name="Orders"
        label="Service"
        rows={[
          {
            module: "orders-limiter",
            host: "orders",
            name: "Limiter",
            kind: "rate-limiter",
            index: 0,
            y: 64,
            connects: false,
            connected: false,
          },
        ]}
        questions={3}
        moduleQuestions={(module) => (module === "orders-limiter" ? 1 : undefined)}
      />,
    );
    expect(screen.getByRole("img", { name: "3 open questions" })).toBeTruthy();
    const row = screen.getByRole("img", { name: "1 open question" });
    expect(row.dataset.inline).toBe("true");
  });
});
