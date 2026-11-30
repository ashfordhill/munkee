// A database's Split, Copies, When the primary stops and Backups: design settings, unset until
// chosen, clearable, and checked against each other; the questions about growing writes, losing
// the primary, splitting the data and backups quote them, and they answer those questions.
import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import { installedSupport } from "./installed-support.ts";
import { designBlueprint, designQuestions } from "./studio-blueprint.ts";
import { studioSettingsClearedBy } from "./studio-definitions.ts";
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
/** The settings the inspector sends: the tile's own, with `change` (undefined clears one). */
const edit = (design: DesignDocument, element: string, change: Record<string, unknown>) => {
  const settings: Record<string, unknown> = { ...settingsOf(design, element), ...change };
  for (const key of Object.keys(settings)) if (settings[key] === undefined) delete settings[key];
  return run(design, { type: "edit", element, settings } as StudioCommand);
};
const add = (design: DesignDocument, from: string | null, id: string, name: string, kind: string) =>
  run(design, {
    type: "addTile",
    from: from ? { tile: from } : { lane: "upload" },
    side: "after",
    tile: { id, name, kind },
    linkId: `${from ?? "upload"}-${id}`,
    ...(!from && { system: { name: "Shop" } }),
  } as StudioCommand);
/** Orders (a service) writes Orders DB; that is all. */
function shop(): DesignDocument {
  const design = add(emptyDesign(), null, "orders", "Orders", "service");
  return add(design, "orders", "orders-db", "Orders DB", "database");
}
const question = (design: DesignDocument, key: string) =>
  designQuestions(design).find((item) => item.key === key);

describe("a database's settings", () => {
  it("are unset until chosen, each a normal control", () => {
    const design = shop();
    expect(settingsOf(design, "orders-db")).toEqual({
      kind: "database",
      engine: "unspecified",
      provider: "unspecified",
    });
    const controls = normalSettingFields(design, installedSupport, { element: "orders-db" });
    const of = (key: string) => controls.find((item) => item.sourcePaths[0]?.at(-1) === key);
    for (const key of ["split", "copies", "primaryStops", "backups", "promotedBy", "partitionKey"])
      expect(of(key), key).toMatchObject({ origin: "missing", canClear: true });
    expect(of("partitionKey")?.userNeed).toMatch(/Goes with Split: Split by a key\.$/);
    expect(of("promotedBy")?.userNeed).toMatch(
      /Goes with When the primary stops: A copy is promoted\.$/,
    );
  });

  it("split a store by a key into a number of stores, and clear again", () => {
    let design = edit(shop(), "orders-db", { split: "by-key" });
    design = edit(design, "orders-db", { partitionKey: "customer_id", splitStores: 4 });
    expect(settingsOf(design, "orders-db")).toMatchObject({
      split: "by-key",
      partitionKey: "customer_id",
      splitStores: 4,
    });
    // Back to one store: the inspector and chat clear what went with the split.
    expect(studioSettingsClearedBy("database", "split", "one-store")).toEqual([
      "partitionKey",
      "splitStores",
    ]);
    design = edit(design, "orders-db", {
      split: "one-store",
      partitionKey: undefined,
      splitStores: undefined,
    });
    expect(settingsOf(design, "orders-db")).toEqual({
      kind: "database",
      engine: "unspecified",
      provider: "unspecified",
      split: "one-store",
    });
    design = edit(design, "orders-db", { split: undefined });
    expect(settingsOf(design, "orders-db")).not.toHaveProperty("split");
  });

  it("refuse values that contradict each other, in plain words", () => {
    const design = shop();
    expect(() => edit(design, "orders-db", { splitStores: 3 })).toThrow(
      "A number of stores goes with Split: Split by a key.",
    );
    // A key alone is what older designs held, so the schema reads it; an edit waits for Split.
    expect(() => edit(design, "orders-db", { partitionKey: "customer_id" })).toThrow(
      "Split key goes with Split: Split by a key: choose that first.",
    );
    expect(() => edit(design, "orders-db", { split: "by-key", splitStores: 1 })).toThrow();
    expect(() => edit(design, "orders-db", { split: "one-store", partitionKey: "id" })).toThrow(
      "A split key goes with Split: Split by a key.",
    );
    expect(() =>
      edit(design, "orders-db", { split: "by-key", partitionKey: "customer id" }),
    ).toThrow("Use one column name");
    expect(() => edit(design, "orders-db", { copies: "none", readReplicas: 2 })).toThrow(
      "Read replicas are copies: with 2 read replicas, Copies can't be None.",
    );
    expect(() =>
      edit(design, "orders-db", { copies: "none", primaryStops: "copy-promoted" }),
    ).toThrow("A copy can be promoted only when there are copies: Copies is None.");
    expect(() => edit(design, "orders-db", { confirmingCopies: 1 })).toThrow(
      "Copies that must confirm goes with Copies: Synchronous.",
    );
    expect(() => edit(design, "orders-db", { promotedBy: "Patroni" })).toThrow(
      "Promoted by goes with When the primary stops: A copy is promoted.",
    );
    expect(() =>
      edit(design, "orders-db", { primaryStops: "copy-promoted", promotedBy: "one\ntwo" }),
    ).toThrow("Say it in one line.");
    expect(() => edit(design, "orders-db", { backups: "weekly" })).toThrow();
  });

  it("keep the copies, what takes over and the backups the designer chose", () => {
    let design = edit(shop(), "orders-db", {
      copies: "synchronous",
      confirmingCopies: 1,
      primaryStops: "copy-promoted",
      promotedBy: "  Patroni  ",
      backups: "point-in-time",
    });
    expect(settingsOf(design, "orders-db")).toMatchObject({
      copies: "synchronous",
      confirmingCopies: 1,
      primaryStops: "copy-promoted",
      promotedBy: "Patroni",
      backups: "point-in-time",
    });
    // The blueprint serves them as they are, with the tile's other settings.
    const served = designBlueprint(design).resources.find((item) => item.id === "orders-db");
    expect(served?.settings).toMatchObject({ copies: "synchronous", promotedBy: "Patroni" });
    design = edit(design, "orders-db", { confirmingCopies: undefined, backups: undefined });
    expect(settingsOf(design, "orders-db")).not.toHaveProperty("backups");
  });
});

describe("the questions a database's settings answer", () => {
  it("leave them open, and say nothing, while the settings are unset", () => {
    const design = shop();
    for (const key of ["write-growth@orders-db", "primary-stops@orders-db", "backups"])
      expect(question(design, key), key).toMatchObject({ state: "open", known: [] });
    expect(question(design, "data-split@orders-db")?.state).toBe("open");
  });

  it("answer what carries more writes when the data is split, or has no single primary", () => {
    let design = edit(shop(), "orders-db", { split: "by-key" });
    expect(question(design, "write-growth@orders-db")).toMatchObject({
      state: "answered",
      settingsAnswer:
        "The data split by a key across several stores: Orders DB is split by a key not named yet into a number of stores not given yet (its settings).",
      known: ["Split of Orders DB: Split by a key"],
    });
    design = edit(design, "orders-db", { partitionKey: "customer_id", splitStores: 4 });
    expect(question(design, "write-growth@orders-db")?.settingsAnswer).toBe(
      "The data split by a key across several stores: Orders DB is split by customer_id into 4 stores (its settings).",
    );
    // How the data is split stays the designer's to say; the settings are quoted.
    expect(question(design, "data-split@orders-db")).toMatchObject({
      state: "open",
      known: [
        "Split of Orders DB: Split by a key",
        "Split key of Orders DB: customer_id",
        "Number of stores of Orders DB: 4",
      ],
    });
    expect(question(design, "data-split@orders-db")).not.toHaveProperty("settingsAnswer");
    const grows = edit(shop(), "orders-db", { primaryStops: "no-single-primary" });
    expect(question(grows, "write-growth@orders-db")?.settingsAnswer).toBe(
      "A store that grows by itself: Orders DB has no single primary (its settings).",
    );
  });

  it("leave the growth of writes to the designer's reckoning when the store is one", () => {
    const design = edit(shop(), "orders-db", {
      split: "one-store",
      primaryStops: "writes-refused",
    });
    expect(question(design, "write-growth@orders-db")).toMatchObject({
      state: "open",
      known: [
        "Split of Orders DB: One store",
        "When the primary of Orders DB stops: Writes refused until it is back",
      ],
    });
    // One store: the question about splitting its data is not asked.
    expect(question(design, "data-split@orders-db")).toBeUndefined();
  });

  it("answer what happens when the primary stops, once the copies are chosen too", () => {
    const answered = (change: Record<string, unknown>) =>
      question(edit(shop(), "orders-db", change), "primary-stops@orders-db");
    expect(answered({ primaryStops: "writes-refused" })).toMatchObject({ state: "open" });
    expect(answered({ primaryStops: "writes-refused", copies: "none" })?.settingsAnswer).toBe(
      "One copy: writes and reads wait until Orders DB is back (its settings).",
    );
    expect(
      answered({ primaryStops: "writes-refused", copies: "asynchronous" })?.settingsAnswer,
    ).toBe(
      "Asynchronous copies, none promoted: writes wait until the primary of Orders DB is back (its settings).",
    );
    // A promoted copy needs what promotes it.
    expect(answered({ primaryStops: "copy-promoted", copies: "asynchronous" })).toMatchObject({
      state: "open",
      known: [
        "Copies of Orders DB: Asynchronous",
        "When the primary of Orders DB stops: A copy is promoted",
      ],
    });
    expect(
      answered({ primaryStops: "copy-promoted", copies: "asynchronous", promotedBy: "Patroni" })
        ?.settingsAnswer,
    ).toBe(
      "Asynchronous copies, one promoted by Patroni when the primary of Orders DB stops (its settings).",
    );
    expect(
      answered({
        primaryStops: "copy-promoted",
        copies: "synchronous",
        confirmingCopies: 2,
        promotedBy: "the provider's failover",
      })?.settingsAnswer,
    ).toBe(
      "Synchronous copies, one promoted by the provider's failover when the primary of Orders DB stops; copies that must confirm a write: 2 (its settings).",
    );
    expect(answered({ primaryStops: "no-single-primary" })).toMatchObject({
      state: "answered",
      settingsAnswer:
        "No single one in charge: several nodes of Orders DB agree on each write (its settings).",
    });
  });

  it("answer the backups question only when every store it lists has its Backups", () => {
    let design = edit(shop(), "orders-db", { backups: "snapshots" });
    expect(question(design, "backups")).toMatchObject({
      state: "answered",
      settingsAnswer: "Backups of Orders DB: Snapshots (its settings).",
    });
    // Object storage has no Backups setting: the question stays open, quoting the database.
    design = add(design, "orders", "files", "Files", "object-store");
    expect(question(design, "backups")).toMatchObject({
      state: "open",
      known: ["Backups of Orders DB: Snapshots"],
    });
  });

  it("put an answer written in words first", () => {
    let design = edit(shop(), "orders-db", { primaryStops: "no-single-primary" });
    design = run(design, {
      type: "answerQuestion",
      key: "primary-stops@orders-db",
      answer: "CockroachDB across three zones; a zone may be lost.",
    });
    expect(question(design, "primary-stops@orders-db")).toMatchObject({
      state: "answered",
      answer: "CockroachDB across three zones; a zone may be lost.",
      settingsAnswer:
        "No single one in charge: several nodes of Orders DB agree on each write (its settings).",
    });
    const served = designBlueprint(design).resources.find((item) => item.id === "orders-db");
    expect(served?.questions?.find((item) => item.question === "primary-stops")).toMatchObject({
      state: "answered",
      answer: "CockroachDB across three zones; a zone may be lost.",
      settingsAnswer:
        "No single one in charge: several nodes of Orders DB agree on each write (its settings).",
    });
    // An answered question is not among the open ones.
    expect(
      designBlueprint(design).openQuestions.some((item) => item.key === "primary-stops@orders-db"),
    ).toBe(false);
  });
});
