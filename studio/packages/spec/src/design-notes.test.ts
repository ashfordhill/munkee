import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import {
  databaseSettingsWords,
  designNotesMarkdown,
  designNotesProblem,
  productWords,
} from "./design-notes.ts";
import { installedSupport } from "./installed-support.ts";
import { designBlueprint, designBlueprintV3 } from "./studio-blueprint.ts";
import { studioDefinitions, studioPerformanceFields } from "./studio-definitions.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { buildSupportedAuthoringCommand } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}

/** Upload → Orders → Payments (an outside API), with notes and two answers. */
function shop(): DesignDocument {
  const commands: StudioCommand[] = [
    {
      type: "addTile",
      from: { lane: "upload" },
      side: "after",
      tile: { id: "orders", name: "Orders", kind: "service" },
      linkId: "upload-orders",
      system: { name: "Shop" },
    },
    {
      type: "addTile",
      from: { tile: "orders" },
      side: "after",
      tile: { id: "payments", name: "Payments", kind: "external-api" },
      linkId: "orders-payments",
    },
    { type: "setNote", on: "design", note: "Peak is 2,000 orders a minute." },
    { type: "setNote", on: { tile: "orders" }, note: "Idempotency key on every POST.\nKeep 24 h." },
    {
      type: "answerQuestion",
      key: "outside-call@orders+payments",
      answer: "800 ms, 10 at once.\nIt fails.",
    },
    { type: "answerQuestion", key: "dead-copy", doesNotApply: "One copy of Orders runs." },
  ];
  return commands.reduce(run, emptyDesign());
}

describe("design notes", () => {
  it("put the open questions first, then each piece's note and questions with their answers", () => {
    const page = designNotesMarkdown(designBlueprintV3(shop()));
    const [top, rest = ""] = page.split("\n## The whole design\n");
    expect(top).toMatch(/^# Design notes for Shop\n/);
    expect(top).toContain("- **The whole design**: How long may a copy of each part listed take");
    expect(top).toContain("- **Orders → Payments**: Does Payments recognise a repeated call");
    expect(top).not.toContain("outside-call@orders+payments");
    expect(top).not.toContain("(`dead-copy`)");
    expect(rest).toContain("> Peak is 2,000 orders a minute.");
    expect(rest).toContain(
      "## Orders (service)\n\n> Idempotency key on every POST.\n> Keep 24 h.\n",
    );
    expect(rest).toContain("  - Answer: 800 ms, 10 at once.\n    It fails.");
    expect(rest).toContain(
      "Does not apply. `dead-copy`\n  - Does not apply here: One copy of Orders runs.",
    );
    expect(rest).toContain("## Orders → Payments (link: ");
    expect(rest).toContain("  - Why it matters: ");
    // Version 2 of the same design gives the same page, but for the version it names.
    expect(designNotesMarkdown(designBlueprint(shop())).replace("version 2", "version 3")).toBe(
      page,
    );
  });

  it("point each piece to its questions shown elsewhere, and say what settings nobody confirmed", () => {
    let design = run(shop(), {
      type: "addTile",
      from: { tile: "orders" },
      side: "after",
      tile: { id: "orders-db", name: "Orders DB", kind: "database" },
      linkId: "orders-orders-db",
    });
    design = run(design, {
      type: "setNote",
      on: { link: "orders-orders-db" },
      note: "One transaction per order.",
    });
    design = run(design, {
      type: "addModule",
      host: "orders",
      kind: "rate-limiter",
      id: "limiter",
    });
    const page = designNotesMarkdown(designBlueprintV3(design));
    // Payments' questions are on the link to it; its own section says where.
    expect(page).toContain(
      "## Payments (external API)\n\nNo note and no questions of its own.\n\nAlso asked about it, under **Orders → Payments**.\n",
    );
    expect(page).toMatch(
      /Also asked about it, under \*\*The whole design\*\*, .*\*\*Orders → Payments\*\*/,
    );
    // A link to a store says its access as well as its label.
    expect(page).toContain("## Orders → Orders DB (link: Reads & writes, write access)");
    // Settings Munkee wrote itself leave the question open, in the inspector's words.
    expect(page).toContain("Open. `limit-and-key@limiter`");
    expect(page).toContain(
      "  - The design's settings say: Rate limiter allows 100 requests in a window; the window of Rate limiter is 60 s; Rate limiter tells callers apart by: Signed-in account. Nobody has confirmed them, and Munkee may have filled them in itself.",
    );
  });

  it("name each tile's products in the inspector's words, and a typed name as typed", () => {
    // The page carries only the lists' words, so it must say what the inspector shows.
    for (const [kind, key] of [
      ["gateway", "provider"],
      ["database", "engine"],
      ["database", "provider"],
      ["cache", "engine"],
      ["queue", "provider"],
      ["object-store", "provider"],
      ["search", "engine"],
      ["cdn", "provider"],
      ["identity", "provider"],
      ["notification", "provider"],
      ["billing", "provider"],
      ["browser", "provider"],
    ] as const) {
      const field = studioDefinitions[kind].fields.find((item) => item.path === `settings.${key}`);
      if (field?.control !== "select") throw new Error(`${kind} ${key} is not a choice`);
      for (const choice of field.choices)
        expect(productWords(kind, { [key]: choice.value })).toBe(
          choice.value === "unspecified" ? "" : `${field.label}: ${choice.label}.`,
        );
    }
    expect(productWords("external", { provider: "Sightengine" })).toBe("Provider: Sightengine.");
    expect(productWords("external", { provider: "postmark" })).toBe("Provider: Postmark.");
    expect(productWords("service", { execution: "managed", host: "fly-io" })).toBe("Host: Fly.io.");
    expect(productWords("service", { execution: "docker" })).toBe("");
  });

  it("say a database's settings in the inspector's words, and the answers they give", () => {
    // The page carries no code of the spec's, so its words are its own: they must agree.
    for (const key of ["split", "copies", "primaryStops", "backups"]) {
      const field = studioPerformanceFields.database.find(
        (item) => item.path === `settings.${key}`,
      );
      if (field?.control !== "select") throw new Error(`${key} is not a choice`);
      for (const choice of field.choices)
        expect(databaseSettingsWords({ [key]: choice.value })).toBe(
          `${field.label}: ${choice.label}.`,
        );
    }
    let design = run(shop(), {
      type: "addTile",
      from: { tile: "orders" },
      side: "after",
      tile: { id: "orders-db", name: "Orders DB", kind: "database" },
      linkId: "orders-orders-db",
    });
    const settings = design.architecture?.studio?.elements.find(
      (row) => row.element === "orders-db",
    )?.settings;
    design = run(design, {
      type: "edit",
      element: "orders-db",
      settings: {
        ...settings,
        split: "by-key",
        partitionKey: "customer_id",
        splitStores: 4,
        copies: "synchronous",
        confirmingCopies: 1,
        primaryStops: "copy-promoted",
        promotedBy: "Patroni",
      },
    } as StudioCommand);
    const page = designNotesMarkdown(designBlueprintV3(design));
    expect(page).toContain(
      "## Orders DB (database)\n\nSettings: Split: Split by a key (by customer_id, 4 stores). " +
        "Copies: Synchronous, 1 must confirm each write. When the primary stops: A copy is promoted, by Patroni.\n",
    );
    expect(page).toContain(
      "  - The design answers: Synchronous copies, one promoted by Patroni when the primary of Orders DB stops; copies that must confirm a write: 1 (its settings).",
    );
  });

  it("list the growth marks at the top and under their tile, with the answer that explains one", () => {
    const plain = designNotesMarkdown(designBlueprintV3(shop()));
    expect(plain).toContain(
      "## Growth ceilings and single holders\n\nNone: no part whose count cannot grow caps parts with more copies, and no database holds its data alone.\n",
    );
    let design = run(shop(), {
      type: "addTile",
      from: { tile: "orders" },
      side: "after",
      tile: { id: "orders-db", name: "Orders DB", kind: "database" },
      linkId: "orders-orders-db",
    });
    const settings = design.architecture?.studio?.elements.find(
      (row) => row.element === "orders",
    )?.settings;
    design = run(design, {
      type: "edit",
      element: "orders",
      settings: { ...settings, maxReplicas: 4 },
    } as StudioCommand);
    design = run(design, {
      type: "answerQuestion",
      key: "write-growth@orders-db",
      answer: "One primary is enough:\n300 writes a second at the peak.",
    });
    const page = designNotesMarkdown(designBlueprintV3(design));
    const [top = "", rest = ""] = page.split("\n## Open questions\n");
    expect(top).toContain(
      "- **Orders DB**: Growth ceiling. Orders DB is one store with a single primary (Split and When the primary stops not set), so every read and write to it goes to one copy, however many copies of Orders (up to 4 copies) run. Reads and writes come from Orders, for Produce. (`write-growth@orders-db`, answered)",
    );
    expect(top).toContain(
      "- **Orders DB**: Single holder. Orders DB keeps one copy of its data and nothing takes over when it stops (Copies and When the primary stops not set), so while it is stopped what it holds is unreachable to Orders, for Produce. (`primary-stops@orders-db`, open)",
    );
    expect(rest).toContain(
      "## Orders DB (database)\n\n**Growth ceiling.** Orders DB is one store with a single primary",
    );
    expect(rest).toContain(
      "Answered in its question (`write-growth@orders-db`):\n\n> One primary is enough:\n> 300 writes a second at the peak.\n",
    );
  });

  it("refuse what isn't a blueprint with questions, in plain words", () => {
    expect(designNotesProblem({ code: "UNSUPPORTED_BLUEPRINT_CONTENT" })).toMatch(/\?version=3/);
    expect(designNotesProblem({ blueprint: 1 })).toMatch(/expected 2 or 3/);
    const { openQuestions: _open, ...old } = designBlueprintV3(shop());
    expect(designNotesProblem(old)).toMatch(/from before questions/);
  });

  it("print as a command on plain Node", () => {
    const dir = mkdtempSync(join(tmpdir(), "design-notes-"));
    try {
      const file = join(dir, "blueprint.json");
      writeFileSync(file, JSON.stringify(designBlueprintV3(shop())));
      const printed = execFileSync(
        process.execPath,
        [join(import.meta.dirname, "design-notes-cli.ts"), file],
        {
          encoding: "utf8",
        },
      );
      expect(printed).toBe(designNotesMarkdown(designBlueprintV3(shop())));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
