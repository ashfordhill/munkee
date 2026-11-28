// The canvas view preference: Detailed by default, and a view saved as "overview" reads as Simple.
import { afterEach, describe, expect, it } from "vitest";
import { canvasViews, readPreferences } from "./preferences.ts";

const save = (project: string, value: object) =>
  localStorage.setItem(`munkee.studio.ui.v1:${project}`, JSON.stringify(value));

describe("readPreferences", () => {
  afterEach(() => localStorage.clear());

  it("lists Detailed first and opens a project with no saved choice in Detailed", () => {
    expect(canvasViews).toEqual(["detailed", "simple"]);
    expect(readPreferences("fresh").view).toBe("detailed");
    save("rails-only", { chatOpen: false });
    expect(readPreferences("rails-only")).toMatchObject({ chatOpen: false, view: "detailed" });
  });

  it("keeps a saved choice, reads the old Overview as Simple and ignores anything else", () => {
    save("simple", { view: "simple" });
    expect(readPreferences("simple").view).toBe("simple");
    save("detailed", { view: "detailed" });
    expect(readPreferences("detailed").view).toBe("detailed");
    save("old", { view: "overview", inspectorOpen: true });
    expect(readPreferences("old")).toMatchObject({ view: "simple", inspectorOpen: true });
    save("unknown", { view: "hand" });
    expect(readPreferences("unknown").view).toBe("detailed");
    localStorage.setItem("munkee.studio.ui.v1:broken", "{");
    expect(readPreferences("broken").view).toBe("detailed");
  });
});

describe("readPreferences wire slots", () => {
  afterEach(() => localStorage.clear());

  it("defaults to an empty wire-slot record when nothing is saved", () => {
    expect(readPreferences("fresh").wires).toEqual({});
  });

  it("keeps a saved wire slot", () => {
    save("saved", { wires: { a: 2 } });
    expect(readPreferences("saved").wires).toEqual({ a: 2 });
  });

  it.each([-1, 1.5, "x"])("drops an invalid saved wire slot: %s", (slot) => {
    save("invalid", { wires: { a: slot } });
    expect(readPreferences("invalid").wires).toEqual({});
  });
});
