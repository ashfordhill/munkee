import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import { designNotesMarkdown } from "./design-notes.ts";
import { installedSupport } from "./installed-support.ts";
import { designBlueprint, designQuestions } from "./studio-blueprint.ts";
import { connectOptions, linkFanOptions } from "./studio-lane-commands.ts";
import { laneFindings } from "./studio-lanes.ts";
import { studioQueueHome, studioStoreAccess } from "./studio-links.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { validateStudio } from "./studio-validation.ts";
import { studioWarnings } from "./studio-warnings.ts";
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
const add = (id: string, name: string, kind: string, from: string): StudioCommand =>
  ({
    type: "addTile",
    from: from === "download" || from === "upload" ? { lane: from } : { tile: from },
    side: "after",
    tile: { id, name, kind },
    linkId: `${from}-${id}`,
  }) as StudioCommand;

/**
 * Pay → Payments (a service) writes the Ledger database and publishes to Settlements, a queue kept
 * in the Ledger (an outbox), which the Settler worker drains.
 */
function outbox(): DesignDocument {
  const commands: StudioCommand[] = [
    {
      ...(add("payments", "Payments", "service", "upload") as object),
      system: { name: "Card payments" },
    } as StudioCommand,
    add("ledger", "Ledger", "database", "payments"),
    add("settlements", "Settlements", "queue", "payments"),
    add("settler", "Settler", "worker", "settlements"),
    {
      type: "linkTiles",
      from: { tile: "settlements" },
      to: "ledger",
      linkId: "settlements-ledger",
    } as StudioCommand,
  ];
  return commands.reduce(run, emptyDesign());
}

describe("a queue kept in a database", () => {
  it("is a solid link from the queue to the database, with no channel role and no access", () => {
    const design = outbox();
    const link = design.connections.find((item) => item.id === "settlements-ledger");
    expect(link).toMatchObject({
      kind: "uses-database",
      from: { element: "settlements" },
      to: { element: "ledger" },
      planned: { label: "Kept in", protocol: "SQL", interaction: "Request / response" },
    });
    expect(
      design.architecture?.studio?.connections.find(
        (item) => item.connection === "settlements-ledger",
      )?.settings,
    ).toEqual({});
    expect(studioQueueHome(design, "settlements")).toBe("ledger");
    expect(studioStoreAccess(design, "settlements-ledger")).toBeUndefined();
    expect(validateStudio(design).filter((item) => item.severity !== "warning")).toEqual([]);
    // It is not a consumer: the queue still has the worker that drains it.
    expect(studioWarnings(design).map((item) => item.rule)).not.toContain("queue-without-consumer");
  });

  it("is offered by the queue's link fan and Connect mode, to a database only and only once", () => {
    const before = run(outbox(), { type: "removeLink", link: "settlements-ledger" });
    expect(studioQueueHome(before, "settlements")).toBeUndefined();
    const fan = linkFanOptions(before, { tile: "settlements" });
    expect(fan.find((option) => option.kind === "database")).toEqual({
      kind: "database",
      group: "data",
    });
    expect(fan.find((option) => option.kind === "cache")?.refusal).toBe(
      "Settlements can't link to a cache. A queue feeds only an application, or is kept in a database; not a cache.",
    );
    expect(
      connectOptions(before, "settlements").find((option) => option.tile === "ledger"),
    ).toEqual({
      tile: "ledger",
      link: { from: { tile: "settlements" }, to: "ledger", mode: "sync" },
    });
    // A second database: the queue is kept in one.
    const design = run(outbox(), add("archive", "Archive", "database", "payments"));
    expect(
      refusal(design, {
        type: "linkTiles",
        from: { tile: "settlements" },
        to: "archive",
        linkId: "settlements-archive",
      } as StudioCommand),
    ).toBe("Settlements is already kept in Ledger; a queue is kept in one database.");
    expect(
      linkFanOptions(design, { tile: "settlements" }).find((o) => o.kind === "database"),
    ).toMatchObject({
      refusal: expect.stringContaining("Settlements is already kept in Ledger"),
    });
    // Not asynchronous: it is where the queue lives, not a message.
    expect(
      refusal(before, {
        type: "linkTiles",
        from: { tile: "settlements" },
        to: "ledger",
        link: "async",
        linkId: "settlements-ledger",
      } as StudioCommand),
    ).toContain("drawn solid");
  });

  it("is served in the blueprint and said on the builders' page", () => {
    const blueprint = designBlueprint(outbox());
    expect(blueprint.connections.find((item) => item.id === "settlements-ledger")).toEqual({
      id: "settlements-ledger",
      source: "design",
      from: { kind: "resource", id: "settlements" },
      to: { kind: "resource", id: "ledger" },
      action: "Kept in",
      protocol: "SQL",
      interaction: "Request / response",
      security: "Private network",
    });
    const page = designNotesMarkdown(blueprint);
    expect(page).toContain(
      "Kept in Ledger: its messages are rows there, which Payments writes inside its own transactions and Settler drains.",
    );
    expect(page).toContain("## Settlements → Ledger (Settlements is kept in Ledger)");
    expect(page).toContain("Keeps the messages of Settlements.");
  });

  it("brings the questions of both: the database's count the queue's work, the queue's are answered by the database", () => {
    const design = outbox();
    const questions = new Map(designQuestions(design).map((item) => [item.key, item]));
    // The queue holds nothing of its own: losing the Ledger loses it, and its product is the Ledger's.
    expect(questions.get("primary-stops@settlements")).toMatchObject({
      state: "answered",
      settingsAnswer:
        "Settlements is kept in Ledger: it has the copies of Ledger and stops when Ledger stops (the link between them).",
    });
    expect(questions.get("ready-made-part@settlements")).toMatchObject({
      state: "answered",
      settingsAnswer:
        "Settlements is kept in Ledger: its product and allowance are those of Ledger, which carries its load (the link between them).",
    });
    // Payments writes the Ledger and publishes to a queue kept in it: an outbox.
    expect(questions.get("publish-when-queue-away@payments+settlements")).toMatchObject({
      state: "answered",
      settingsAnswer: expect.stringContaining(
        "Settlements is kept in Ledger, which Payments also writes",
      ),
    });
    // The database's questions count the queue's publishers and consumers among its writers.
    expect(questions.get("write-growth@ledger")?.concerns.map((piece) => piece.name)).toEqual(
      expect.arrayContaining(["Payments", "Settler"]),
    );
    // The database's own questions stay open; the queue's own about its messages do too.
    expect(questions.get("primary-stops@ledger")?.state).toBe("open");
    expect(questions.get("message-order@settlements")?.state).toBe("open");
  });

  it("is marked with the database: its publishers' writes and its consumers' are the database's", () => {
    let design = outbox();
    for (const [tile, max] of [
      ["payments", 4],
      ["settler", 2],
    ] as const) {
      const binding = design.architecture?.studio?.elements.find((row) => row.element === tile);
      design = run(design, {
        type: "edit",
        element: tile,
        settings: { ...binding?.settings, maxReplicas: max },
      } as StudioCommand);
    }
    const marks = designBlueprint(design).resources.find((item) => item.id === "ledger")?.marks;
    expect(marks?.map((mark) => mark.mark)).toEqual(["growth-ceiling", "single-holder"]);
    expect(marks?.[0]?.via).toEqual(["payments", "settler"]);
    expect(marks?.[0]?.copies).toEqual(["payments", "settler"]);
  });
});
