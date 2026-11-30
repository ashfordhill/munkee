import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import { stubStackDesign } from "./fixtures/stub-stack.ts";
import { runStudioCommands } from "./fixtures/v2-modules.ts";
import { installedSupport } from "./installed-support.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { buildSupportedAuthoringCommand, normalSettingFields } from "./supported-authoring.ts";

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
const edit = (design: DesignDocument, element: string, change: Record<string, unknown>) =>
  run(design, {
    type: "edit",
    element,
    settings: { ...settingsOf(design, element), ...change },
  } as StudioCommand);
const add = (design: DesignDocument, from: string | null, id: string, kind: string) =>
  run(design, {
    type: "addTile",
    from: from ? { tile: from } : { lane: "upload" },
    side: "after",
    tile: { id, name: id, kind },
    linkId: `${from ?? "upload"}-${id}`,
    ...(!from && { system: { name: "Shop" } }),
  } as StudioCommand);
/** A service with a database, a cache and a queue that a worker consumes. */
function shop(): DesignDocument {
  let design = add(emptyDesign(), null, "orders", "service");
  design = add(design, "orders", "records", "database");
  design = add(design, "orders", "copies", "cache");
  design = add(design, "orders", "jobs", "queue");
  return add(design, "jobs", "mailer", "worker");
}
/** A tile's optional design settings: each setting, its value and what it takes. */
const optional = (design: DesignDocument, element: string) =>
  normalSettingFields(design, installedSupport, { element })
    .filter((control) => control.canClear)
    .map((control) => [control.sourcePaths[0]?.at(-1), control.value, control.supported]);

describe("a tile's optional numbers and choices (copies, read replicas, limits)", () => {
  it("are normal settings on every kind that lists them, unset until chosen", () => {
    const design = shop();
    expect(optional(design, "orders")).toEqual([
      ["minReplicas", undefined, { integer: { min: 0, max: 1000 } }],
      ["maxReplicas", undefined, { integer: { min: 1, max: 1000 } }],
      ["autoscaleOn", undefined, { values: ["cpu", "requests-per-second", "queue-lag"] }],
      ["requestTimeoutMs", undefined, { integer: { min: 1, max: 300000 } }],
      ["concurrencyLimit", undefined, { integer: { min: 1, max: 100000 } }],
    ]);
    expect(optional(design, "mailer").map(([key]) => key)).toEqual([
      "concurrency",
      "minReplicas",
      "maxReplicas",
      "autoscaleOn",
    ]);
    expect(optional(design, "records")).toEqual([
      ["split", undefined, { values: ["one-store", "by-key"] }],
      ["partitionKey", undefined, { text: { max: 63 } }],
      ["splitStores", undefined, { integer: { min: 2, max: 1024 } }],
      ["readReplicas", undefined, { integer: { min: 0, max: 15 } }],
      ["copies", undefined, { values: ["none", "asynchronous", "synchronous"] }],
      ["confirmingCopies", undefined, { integer: { min: 1, max: 15 } }],
      [
        "primaryStops",
        undefined,
        { values: ["writes-refused", "copy-promoted", "no-single-primary"] },
      ],
      ["promotedBy", undefined, { text: { max: 80 } }],
      ["backups", undefined, { values: ["none", "point-in-time", "snapshots"] }],
    ]);
    expect(optional(design, "copies").map(([key]) => key)).toEqual([
      "ttlSeconds",
      "topology",
      "eviction",
    ]);
    expect(optional(design, "jobs").map(([key]) => key)).toEqual([
      "retentionSeconds",
      "partitions",
    ]);
    // Nothing is filled in: the settings stay as the tiles were made.
    expect(settingsOf(design, "records")).toEqual({
      kind: "database",
      engine: "unspecified",
      provider: "unspecified",
    });
  });

  it("are set, changed and cleared by the edit the Options form and chat send", () => {
    let design = edit(shop(), "records", { readReplicas: 1 });
    design = edit(design, "orders", { maxReplicas: 4, requestTimeoutMs: 250 });
    design = edit(design, "mailer", { concurrency: 32 });
    design = edit(design, "copies", { topology: "cluster" });
    expect(settingsOf(design, "records")).toMatchObject({ readReplicas: 1 });
    expect(settingsOf(design, "orders")).toMatchObject({ maxReplicas: 4, requestTimeoutMs: 250 });
    expect(settingsOf(design, "mailer")).toMatchObject({ concurrency: 32 });
    expect(settingsOf(design, "copies")).toMatchObject({ topology: "cluster" });
    expect(optional(design, "records").find(([key]) => key === "readReplicas")).toEqual([
      "readReplicas",
      1,
      { integer: { min: 0, max: 15 } },
    ]);
    // Cleared, the setting is gone, not zero.
    const { readReplicas: _cleared, ...rest } = settingsOf(design, "records") ?? {};
    const cleared = run(design, {
      type: "edit",
      element: "records",
      settings: rest,
    } as StudioCommand);
    expect(settingsOf(cleared, "records")).toEqual({
      kind: "database",
      engine: "unspecified",
      provider: "unspecified",
    });
  });

  it("refuse a value outside the range or the list, and a setting the kind doesn't list", () => {
    const design = shop();
    expect(() => edit(design, "records", { readReplicas: 16 })).toThrow("Too big");
    expect(() => edit(design, "records", { readReplicas: 1.5 })).toThrow();
    expect(() => edit(design, "copies", { topology: "ring" })).toThrow("Invalid option");
    expect(() => edit(design, "orders", { readReplicas: 1 })).toThrow();
    // A setting that goes with another's value waits for it (database-settings.test.ts).
    expect(() => edit(design, "records", { partitionKey: "card_id" })).toThrow(
      "Split key goes with Split: Split by a key: choose that first.",
    );
    expect(() => edit(design, "orders", { split: "by-key" })).toThrow("Unrecognized key");
    // The settings schema still checks what goes together.
    expect(() => edit(design, "orders", { minReplicas: 4, maxReplicas: 2 })).toThrow(
      "Maximum replicas must be at least the minimum",
    );
  });

  it("leave a setting its process runs to that process", () => {
    // With Runnable processes on, a service's request timeout and concurrency limit are its
    // process's settings (with the values the process runs); copies stay design settings.
    const design = runStudioCommands(stubStackDesign(), [
      { type: "setRunnableProcesses", on: true },
    ]);
    const controls = normalSettingFields(design, installedSupport, { element: "links-api" });
    const of = (key: string) => controls.filter((item) => item.sourcePaths[0]?.at(-1) === key);
    expect(of("requestTimeoutMs")).toMatchObject([{ process: "links-api", value: 1000 }]);
    expect(of("concurrencyLimit")).toMatchObject([{ process: "links-api", value: 1000 }]);
    expect(of("maxReplicas")).toMatchObject([{ consumer: "design.maxReplicas", canClear: true }]);
    expect(of("maxReplicas")[0]).not.toHaveProperty("value");
  });
});
