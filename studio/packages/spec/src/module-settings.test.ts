import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import { designQuestions } from "./index.ts";
import { installedSupport } from "./installed-support.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { buildSupportedAuthoringCommand, normalSettingFields } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}
const runAll = (design: DesignDocument, commands: StudioCommand[]) => commands.reduce(run, design);
const add = (from: string | null, id: string, kind: string) =>
  ({
    type: "addTile",
    from: from ? { tile: from } : { lane: "upload" },
    side: "after",
    tile: { id, name: id, kind },
    linkId: `${from ?? "upload"}-${id}`,
    ...(!from && { system: { name: "Shop" } }),
  }) as StudioCommand;
const module = (host: string, id: string, kind: string) =>
  ({ type: "addModule", host, kind, id, name: id }) as StudioCommand;
const connect = (id: string, slot: string, tile: string) =>
  ({ type: "connectModule", module: id, slot, target: { tile } }) as StudioCommand;
const settingsOf = (design: DesignDocument, id: string) =>
  design.architecture?.studio?.components?.find((row) => row.id === id)?.settings as
    | Record<string, unknown>
    | undefined;
const edit = (design: DesignDocument, id: string, change: Record<string, unknown>) =>
  run(design, {
    type: "editComponent",
    component: id,
    settings: { ...settingsOf(design, id), ...change },
  } as StudioCommand);
const controls = (design: DesignDocument, id: string) =>
  normalSettingFields(design, installedSupport, { component: id }).map((control) => [
    control.sourcePaths[0]?.at(-1),
    control.value,
    control.supported,
    control.canClear ?? false,
  ]);

/** Orders writes a database and an outbox for a queue; a worker consumes it and calls a bank. */
function shop(): DesignDocument {
  return runAll(emptyDesign(), [
    add(null, "orders", "service"),
    add("orders", "records", "database"),
    add("orders", "jobs", "queue"),
    add("jobs", "mailer", "worker"),
    add("mailer", "bank", "external-api"),
    module("orders", "reads", "data-access"),
    connect("reads", "database", "records"),
    module("orders", "sender", "event-publisher"),
    connect("sender", "channel", "jobs"),
    connect("sender", "outbox", "records"),
    module("mailer", "taker", "event-consumer"),
    connect("taker", "channel", "jobs"),
    module("mailer", "caller", "external-call"),
    connect("caller", "target", "bank"),
  ]);
}

describe("a module's own options, where no template consumes them", () => {
  it("are normal settings: numbers unset and clearable, choices at their value", () => {
    const design = shop();
    expect(controls(design, "reads")).toEqual([
      ["poolSize", undefined, { integer: { min: 1, max: 1000 } }, true],
      ["readRouting", "primary", { values: ["primary", "replica"] }, false],
      ["statementTimeoutMs", undefined, { integer: { min: 1, max: 300000 } }, true],
    ]);
    expect(controls(design, "sender").map(([key, value]) => [key, value])).toEqual([
      ["batchSize", undefined],
      ["lingerMs", undefined],
      ["outbox", "disabled"],
    ]);
    // A consumer's Dead-letter queue is a reference, so it is not one of them.
    expect(controls(design, "taker").map(([key]) => key)).toEqual([
      "concurrency",
      "batchSize",
      "retryLimit",
      "replayDays",
      "receiptDays",
    ]);
    expect(controls(design, "caller")).toEqual([
      ["circuitBreaker", "disabled", { values: ["disabled", "enabled"] }, false],
    ]);
  });

  it("are set by the edit the module page and chat send, and the questions follow them", () => {
    const before = shop();
    const keys = (design: DesignDocument) => designQuestions(design).map((item) => item.key);
    expect(keys(before)).not.toContain("breaker-numbers@caller+bank");
    expect(keys(before)).not.toContain("saved-message-delay@sender");
    expect(keys(before)).toContain("publish-when-queue-away@orders+jobs");
    let design = edit(before, "reads", { readRouting: "replica", poolSize: 8 });
    design = edit(design, "sender", { outbox: "enabled" });
    design = edit(design, "taker", { concurrency: 32 });
    design = edit(design, "caller", { circuitBreaker: "enabled" });
    expect(settingsOf(design, "reads")).toEqual({
      kind: "data-access",
      readRouting: "replica",
      poolSize: 8,
    });
    expect(settingsOf(design, "sender")).toMatchObject({ outbox: "enabled" });
    expect(settingsOf(design, "taker")).toMatchObject({ concurrency: 32 });
    expect(settingsOf(design, "caller")).toMatchObject({ circuitBreaker: "enabled" });
    // An enabled breaker asks for its numbers; a linked outbox answers what a queue being away
    // would do, and asks how long a saved message may wait.
    expect(keys(design)).toContain("breaker-numbers@caller+bank");
    expect(keys(design)).toContain("saved-message-delay@sender");
    expect(keys(design)).not.toContain("publish-when-queue-away@orders+jobs");
    // A number is cleared by leaving it out.
    const { poolSize: _pool, ...rest } = settingsOf(design, "reads") ?? {};
    const cleared = run(design, {
      type: "editComponent",
      component: "reads",
      settings: rest,
    } as StudioCommand);
    expect(settingsOf(cleared, "reads")).toEqual({ kind: "data-access", readRouting: "replica" });
  });

  it("refuse a value outside the range or the list", () => {
    const design = shop();
    expect(() => edit(design, "reads", { poolSize: 0 })).toThrow();
    expect(() => edit(design, "reads", { readRouting: "nearest" })).toThrow();
    expect(() => edit(design, "caller", { circuitBreaker: "half" })).toThrow();
  });
});
