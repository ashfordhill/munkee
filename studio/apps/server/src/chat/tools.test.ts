import {
  applyOperations,
  buildModulePattern,
  buildStudioCommand,
  buildSupportedAuthoringCommand,
  emptyDesign,
  installedSupport,
  linkFanOptions,
  modulePatternIds,
  newLinkId,
  newTileIdentity,
  type StudioCommand,
  studioLinkRules,
  studioWarningSentence,
} from "@munkee/spec";
import { describe, expect, it } from "vitest";
import {
  favoritesStackModuleCommands,
  favoritesStackTileCommands,
} from "../../../../packages/spec/src/fixtures/favorites-stack.ts";
import {
  signIn,
  signInStackCommands,
} from "../../../../packages/spec/src/fixtures/sign-in-stack.ts";
import { stubStackDesign } from "../../../../packages/spec/src/fixtures/stub-stack.ts";
import { studioArchitectureExample } from "../../../../packages/spec/src/fixtures/studies/index.ts";
import { runStudioCommands } from "../../../../packages/spec/src/fixtures/v2-modules.ts";
import {
  INSTRUCTIONS,
  isWorkspaceMutation,
  linkRuleText,
  toolDefinitions,
  turnContext,
  Workspace,
} from "./tools.ts";

const tinyurl = () => ({ ...studioArchitectureExample("studio-tinyurl").design, revision: 3 });
const description = (name: string) =>
  toolDefinitions().find((tool) => tool.name === name)?.description ?? "";
const run = (workspace: Workspace, name: string, args: unknown = {}) =>
  JSON.parse(workspace.run(name, JSON.stringify(args)));
/**
 * A cache after the Redirect service, as the canvas names it (`redirect-cache` is taken), with
 * the pair's default mode.
 */
const addCache = (baseRevision: number) => ({
  baseRevision,
  commands: [
    {
      type: "addTile",
      from: { tile: "redirect" },
      side: "after",
      tile: { id: "cache", name: "Cache", kind: "cache" },
      linkId: "redirect-cache-2",
    },
  ],
});

describe("studio chat tools", () => {
  it("RG13 chat and mouse select identical cache freshness/exposure and callable contracts", async () => {
    const { cacheReaderDesign } = await import(
      "../../../../packages/spec/src/fixtures/cache-reader.ts"
    );
    const source = cacheReaderDesign(),
      workspace = new Workspace(source);
    const command = {
      type: "editComponent",
      component: "preview-reader",
      settings: {
        kind: "cache-reader",
        pattern: "cache-aside",
        stampede: "single-flight",
        freshness: "versioned",
        transport: "in-process",
      },
    } as const;
    expect(
      run(workspace, "applyStudioCommands", { baseRevision: source.revision, commands: [command] })
        .ok,
    ).toBe(true);
    const mouse = applyOperations(
      source,
      buildSupportedAuthoringCommand(source, command, installedSupport).ops,
    );
    if (!mouse.ok) throw Error("mouse command");
    expect(workspace.working).toEqual(mouse.design);
    const catalog = run(workspace, "listStudioDefinitions").modules as {
      kind: string;
      slots: unknown[];
      fields: unknown[];
    }[];
    expect(catalog.find((m) => m.kind === "custom")?.slots).toContainEqual(
      expect.objectContaining({
        id: "read",
        module: "cache-reader",
        callables: expect.arrayContaining([
          expect.objectContaining({ id: "cache-reader.read", effect: "read" }),
        ]),
      }),
    );
    expect(JSON.stringify(run(workspace, "getDesign"))).toContain("reader.freshness");
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: workspace.working.revision,
        commands: [{ ...command, settings: { ...command.settings, freshness: "eventual" } }],
      }),
    ).toMatchObject({ ok: false });
  });

  it("RG12 chat edits only consumed rolling-window settings and connects the same callable offered by mouse", async () => {
    const { rateLimiterDesign } = await import(
      "../../../../packages/spec/src/fixtures/rate-limiter.ts"
    );
    const source = rateLimiterDesign();
    const workspace = new Workspace(source);
    const command = {
      type: "editComponent",
      component: "create-limit",
      settings: {
        kind: "rate-limiter",
        algorithm: "sliding-window",
        store: "redis",
        key: "policy",
        limit: 5,
        windowSeconds: 120,
      },
    } as const;
    expect(
      run(workspace, "applyStudioCommands", { baseRevision: source.revision, commands: [command] })
        .ok,
    ).toBe(true);
    const mouse = applyOperations(
      source,
      buildSupportedAuthoringCommand(source, command, installedSupport).ops,
    );
    if (!mouse.ok) throw Error();
    expect(workspace.working).toEqual(mouse.design);
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: source.revision,
        commands: [{ ...command, settings: { ...command.settings, store: "memory" } }],
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining('no editable setting "store"') });
    const catalog = run(workspace, "listStudioDefinitions").modules as {
      kind: string;
      slots: unknown[];
      generation: unknown;
    }[];
    expect(catalog.find((m) => m.kind === "rate-limiter")).toMatchObject({
      generation: { kind: "lead", template: "rate-limiter" },
    });
    expect(JSON.stringify(run(workspace, "getDesign"))).toContain("limiter.windowSeconds");
  });

  it("RG09 chat exposes the same missing-workload refusal and fixes it with workload links", async () => {
    const { workloadDesign } = await import("../../../../packages/spec/src/fixtures/workload.ts");
    const { resolveGeneration } = await import("@munkee/spec");
    const source = workloadDesign();
    const studio = source.architecture?.studio;
    if (!studio) throw Error("studio");
    studio.componentConnections = studio.componentConnections?.filter(
      (link) => link.slot !== "workload",
    );
    const workspace = new Workspace(source);
    const before = run(workspace, "reviewDesign");
    expect(JSON.stringify(before)).toContain("Private network does not replace workload identity");
    const fixed = run(workspace, "applyStudioCommands", {
      commands: [
        { type: "connectModule", module: "send", slot: "workload", target: { tile: "issuer" } },
        { type: "connectModule", module: "receive", slot: "workload", target: { tile: "issuer" } },
      ],
    });
    expect(fixed.ok).toBe(true);
    const result = resolveGeneration(workspace.working, installedSupport);
    expect(result.findings).toEqual([]);
    const compact = run(workspace, "getDesign");
    expect(
      compact.tiles
        .find((t: { id: string }) => t.id === "caller")
        .modules.find((m: { id: string }) => m.id === "send").links,
    ).toContainEqual(expect.objectContaining({ slot: "workload", to: { tile: "issuer" } }));
  });
  it("names no strict-contract tool and keeps the retired declarations out of what chat reads", () => {
    const removed = [
      "configureDesignScope",
      "configureOwnership",
      "describeOperation",
      "configureOperations",
      "readReadiness",
    ];
    expect(toolDefinitions().filter((tool) => removed.includes(tool.name))).toEqual([]);
    // The foundation study declares a profile, ownership and operations.
    const design = {
      ...studioArchitectureExample("studio-tinyurl-foundation").design,
      revision: 3,
    };
    const summary = run(new Workspace(design), "getDesign");
    for (const key of ["readiness", "persistentScope", "declaredOperations", "declaredOwnership"])
      expect(summary).not.toHaveProperty(key);
    const review = run(new Workspace(design), "reviewDesign");
    for (const key of ["persistentScope", "operations", "ownership"])
      expect(review).not.toHaveProperty(key);
    const readiness = ["NEEDS_TEMPLATE", "CONFIG_REQUIRED", "ARCHITECTURE_UNBOUND"];
    const checked = run(new Workspace(design), "validateDesign");
    for (const findings of [summary.findings, review.findings, checked.findings])
      expect(findings.filter((item: { code: string }) => readiness.includes(item.code))).toEqual(
        [],
      );
    expect(checked.notSpecified).toMatch(/readiness findings? .*not design errors/);
    expect(turnContext(design, [], [])).not.toContain("Selected operation bindings");
  });
  it("offers exactly the finite studio toolset", () => {
    expect(toolDefinitions().map((t) => t.name)).toEqual([
      "listStudioDefinitions",
      "describeStudioDefinition",
      "listStudioPatterns",
      "describeStudioPattern",
      "getDesign",
      "listQuestions",
      "applyStudioCommands",
      "applyPattern",
      "validateDesign",
      "declareReviewScope",
      "reviewDesign",
      "askUser",
    ]);
  });

  it("bounds pattern lookup and leaves the workspace unchanged", () => {
    const base = tinyurl();
    const workspace = new Workspace(base);
    const listed = run(workspace, "listStudioPatterns");
    // The curated patterns applyPattern builds, and the four reviewed guidance records.
    expect(listed.patterns.map((item: { id: string }) => item.id)).toEqual(modulePatternIds);
    expect(listed.guidance.patterns).toHaveLength(4);
    expect(
      run(workspace, "describeStudioPattern", { id: "pending-order-payment" }).pattern,
    ).toMatchObject({
      support: { topology: "partial", templateAvailability: "none", runtimeVerification: "none" },
      example: { kind: "obligation" },
    });
    for (const args of [
      { id: "unknown" },
      { id: "durable-background-job", version: "latest" },
      { id: ["cache-aside-lookup"] },
    ]) {
      expect(run(workspace, "describeStudioPattern", args).ok).toBe(false);
    }
    expect(run(workspace, "listStudioPatterns", { query: "anything" }).ok).toBe(false);
    expect(workspace.working).toBe(base);
    expect(workspace.pending).toEqual([]);
  });

  it("declares bounded review scope explicitly and keeps previews read-only", () => {
    const base = tinyurl();
    const workspace = new Workspace(base);
    run(workspace, "describeStudioPattern", { id: "cache-aside-lookup" });
    expect(run(workspace, "reviewDesign").obligations).toEqual([]);
    const scope = {
      patterns: [{ id: "cache-aside-lookup", checklistIds: ["cache-loss"] }],
      assumptions: ["Approximate analytics"],
      obligations: [
        {
          id: "custom-behavior",
          requirement: "Define custom visibility",
          element: "redirect",
          connection: "redirect-db",
        },
      ],
    };
    expect(run(workspace, "declareReviewScope", scope).ok).toBe(true);
    const generation = workspace.generation;
    const review = run(workspace, "reviewDesign");
    expect(review.changes).toEqual([]);
    expect(review.obligations).toHaveLength(4);
    expect(
      review.obligations.every((item: { status: string }) => item.status === "not specified"),
    ).toBe(true);
    expect(review.assumptions).toEqual(scope.assumptions);
    expect(review.scope.persistence).toBe("this turn only");
    expect(workspace.generation).toBe(generation);
    expect(workspace.working).toBe(base);
    expect(workspace.pending).toEqual([]);
    for (const invalid of [
      { ...scope, patterns: [{ id: "cache-aside-lookup", checklistIds: ["imaginary"] }] },
      { ...scope, patterns: [...scope.patterns, ...scope.patterns] },
      { ...scope, obligations: [{ id: "missing", requirement: "Something", element: "ghost" }] },
      { ...scope, assumptions: Array(9).fill("Too many") },
      { ...scope, verified: true },
    ])
      expect(run(workspace, "declareReviewScope", invalid).ok).toBe(false);
    expect(workspace.scope).toEqual(scope);
    expect(run(workspace, "reviewDesign", { save: true }).ok).toBe(false);
  });

  it("reads the tile types, a definition and the design in lane order", () => {
    const workspace = new Workspace(tinyurl());
    const catalog = run(workspace, "listStudioDefinitions");
    expect(catalog.tileTypes.map((t: { type: string }) => t.type)).toEqual([
      "service",
      "api",
      "database",
      "cache",
      "queue",
      "storage",
      "external",
    ]);
    // The kinds a new tile can be, as the canvas's link fan offers them.
    expect(catalog.linkFan).toEqual([
      { group: "application", kinds: ["service", "worker", "uploads", "identity"] },
      { group: "data", kinds: ["database", "search", "cache", "object-store"] },
      { group: "messaging", kinds: ["queue"] },
      { group: "edge", kinds: ["cdn", "external-api", "gateway"] },
    ]);
    expect(catalog.caps).toEqual({ linksPerTile: 5, entriesPerLane: 4 });
    expect(run(workspace, "describeStudioDefinition", { kind: "cache" }).settingsSchema).toBeTypeOf(
      "object",
    );
    const design = run(workspace, "getDesign");
    expect(design.baseRevision).toBe(3);
    expect(design.actions).toEqual([
      {
        lane: "download",
        name: "Open link",
        entries: [
          { id: "download-stats-api", tile: "stats-api" },
          { id: "download-redirect", tile: "redirect" },
        ],
        tiles: [
          "stats-api",
          "redirect",
          "analytics-store",
          "click-events",
          "url-cache",
          "url-db",
          "analytics",
        ],
      },
      {
        lane: "upload",
        name: "Shorten",
        entries: [{ id: "upload-shorten", tile: "shorten" }],
        tiles: ["shorten", "url-db"],
      },
    ]);
    expect(design.tiles).toHaveLength(8);
    const redirect = design.tiles.find((t: { id: string }) => t.id === "redirect");
    expect(redirect).toMatchObject({ type: "service", kind: "service" });
    // A link into a store says whether it writes (from the store's owner) or reads.
    expect(
      redirect.links.map(
        (l: { to: string; mode: string; access?: string }) =>
          `${l.to} ${l.mode}${l.access ? ` ${l.access}` : ""}`,
      ),
    ).toEqual(["click-events async", "url-cache sync write", "url-db sync read"]);
    const shorten = design.tiles.find((t: { id: string }) => t.id === "shorten");
    expect(shorten.links).toMatchObject([{ to: "url-db", access: "write" }]);
    expect(redirect.modules).toHaveLength(4);
    expect(design.findings).toEqual([]);
  });

  it("adds a tile through chat with the same batch as the canvas", () => {
    const base = tinyurl();
    // What the canvas sends for Redirect's link tab released on Cache (canvas/creation.tsx).
    const from = { tile: "redirect" };
    const option = linkFanOptions(base, from).find((o) => o.kind === "cache");
    expect(option).toEqual({ kind: "cache", group: "data" });
    const tile = newTileIdentity(base, "cache");
    const canvas = {
      type: "addTile" as const,
      from,
      side: "after" as const,
      tile: { ...tile, kind: "cache" as const },
      linkId: newLinkId(base, from, tile.id, [tile.id]),
    };
    expect(canvas).toEqual(addCache(3).commands[0]);
    const workspace = new Workspace(base);
    expect(run(workspace, "applyStudioCommands", addCache(3))).toMatchObject({ ok: true });
    expect(workspace.pending).toEqual(buildStudioCommand(base, canvas).ops);
  });

  it("adds a tile by its kind, as the link fan does, and inserts nothing before a tile", () => {
    const workspace = new Workspace(tinyurl());
    const add = (command: Record<string, unknown>) =>
      run(workspace, "applyStudioCommands", { baseRevision: 3, commands: [command] });
    // A Service after a queue stays a Service; a Worker is its own kind.
    const after = (id: string, kind: string) => ({
      type: "addTile",
      from: { tile: "click-events" },
      side: "after",
      tile: { id, name: id, kind },
      linkId: `click-events-${id}`,
    });
    expect(add(after("geo", "service")).ok).toBe(true);
    expect(add(after("indexer", "worker")).ok).toBe(true);
    const kinds = new Map(
      workspace.working.architecture?.studio?.elements.map((e) => [e.element, e.settings.kind]),
    );
    expect([kinds.get("geo"), kinds.get("indexer")]).toEqual(["service", "worker"]);
    const pending = workspace.pending.length;
    expect(add({ ...addCache(3).commands[0], side: "before" }).ok).toBe(false);
    expect(workspace.pending).toHaveLength(pending);
  });

  it("adds and connects modules with the canvas's commands and reads their status", () => {
    const base = tinyurl();
    const workspace = new Workspace(base);
    const commands = [
      { type: "addModule", host: "shorten", kind: "rate-limiter", id: "shorten-limit" },
      { type: "addModule", host: "redirect", kind: "data-access", id: "redirect-urls" },
      {
        type: "connectModule",
        module: "redirect-urls",
        slot: "database",
        target: { tile: "url-db" },
      },
    ];
    expect(run(workspace, "applyStudioCommands", { baseRevision: 3, commands }).ok).toBe(true);
    // The same batches the mouse sends, one after another.
    let mouse = base;
    const ops = commands.flatMap((command) => {
      const batch = buildStudioCommand(mouse, command as StudioCommand);
      const result = applyOperations(mouse, batch.ops);
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      mouse = result.design;
      return batch.ops;
    });
    expect(workspace.pending).toEqual(ops);
    const tiles = run(workspace, "getDesign").tiles as {
      id: string;
      modules?: {
        id: string;
        status?: string;
        reason?: string;
        unconnected?: string[];
      }[];
    }[];
    const shorten = tiles.find((tile) => tile.id === "shorten")?.modules;
    expect(shorten?.find((module) => module.id === "shorten-limit")).toMatchObject({
      status: "stub",
      reason: "Needs a connection to a cache.",
      unconnected: ["store", "workload"],
    });
    // A kind its tile can't hold, and a slot it doesn't have, are refused in plain words.
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [{ type: "addModule", host: "shorten", kind: "video-encoder" }],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining(
        "Video encoder can't go in Shorten service; it goes in a worker.",
      ),
    });
    const catalog = run(workspace, "listStudioDefinitions").modules as {
      kind: string;
      hosts: string[];
      generation: { kind: string };
    }[];
    expect(catalog).toHaveLength(22);
    expect(catalog.find((item) => item.kind === "video-encoder")).toMatchObject({
      hosts: ["worker"],
      as: { worker: "Template" },
      generation: { kind: "lead", template: "video-hls" },
      templateNames: ["Video encoding"],
    });
    // What a kind becomes depends on its tile, as the + menu groups it.
    expect(catalog.find((item) => item.kind === "cache-reader")).toMatchObject({
      as: { service: "Template", worker: "Stub" },
    });
  });

  it("sets an Auth guard's Sign-in with the module page's command, and reads it back", () => {
    const base = { ...runStudioCommands(emptyDesign(), signInStackCommands), revision: 3 };
    const workspace = new Workspace(base);
    const editable = (
      run(workspace, "getDesign").editableSettings as {
        input: string;
        selection: string;
        value: string;
        supported: unknown;
      }[]
    ).filter((item) => item.input === "guard.signIn");
    expect(editable.map((item) => [item.selection, item.value, item.supported])).toEqual([
      ["viewer-check", "required", { values: ["required", "optional"] }],
      ["creator-check", "required", { values: ["required", "optional"] }],
    ]);
    const command = signIn(base, "viewer-check", "optional");
    expect(run(workspace, "applyStudioCommands", { baseRevision: 3, commands: [command] }).ok).toBe(
      true,
    );
    // The same batch the module page sends.
    expect(workspace.pending).toEqual(
      buildSupportedAuthoringCommand(base, command, installedSupport).ops,
    );
    const tiles = run(workspace, "getDesign").tiles as {
      id: string;
      modules?: {
        id: string;
        status?: string;
        settings?: { signIn?: string };
      }[];
    }[];
    const viewer = tiles.find((tile) => tile.id === "watch-api")?.modules?.[0];
    expect(viewer).toMatchObject({ id: "viewer-check", status: "template" });
    // Optional on the Creator check leaves Multipart uploads a stub, with the reason.
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [signIn(base, "creator-check", "optional")],
      }).ok,
    ).toBe(true);
    const upload = (run(workspace, "getDesign").tiles as typeof tiles).find(
      (tile) => tile.id === "upload-api",
    )?.modules;
    expect(upload?.find((module) => module.id === "multipart-uploads")).toMatchObject({
      status: "stub",
      reason: "Needs an Auth guard set to Required in Upload API.",
    });
  });

  it("adds Favorites and connects its items with the canvas's commands; its status follows the guard", () => {
    const base = { ...runStudioCommands(emptyDesign(), favoritesStackTileCommands), revision: 3 };
    const workspace = new Workspace(base);
    const commands = favoritesStackModuleCommands;
    expect(run(workspace, "applyStudioCommands", { baseRevision: 3, commands }).ok).toBe(true);
    // The same batches the mouse sends: the + menu's addModule, the dots' and rows' connectModule.
    let mouse: typeof base = base;
    const ops = commands.flatMap((command) => {
      const batch = buildStudioCommand(mouse, command);
      const result = applyOperations(mouse, batch.ops);
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      mouse = result.design;
      return batch.ops;
    });
    expect(workspace.pending).toEqual(ops);
    type Tiles = {
      id: string;
      modules?: { id: string; status?: string; reason?: string }[];
    }[];
    const account = () =>
      (run(workspace, "getDesign").tiles as Tiles).find((tile) => tile.id === "account-api")
        ?.modules;
    expect(account()?.map((module) => [module.id, module.status])).toEqual([
      ["account-check", "template"],
      ["favorite-items", "template"],
      ["item-reader", "template"],
      ["catalog-writer", "stub"],
    ]);
    // Its items are a Data access: chat is refused as the row drag is.
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [
          {
            type: "connectModule",
            module: "favorite-items",
            slot: "items",
            target: { module: "account-check" },
          },
        ],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Favorite items' items must be a Data access in Account API."),
    });
    // Sign-in Optional, with the module page's command: Favorites waits for Required.
    const settings = { kind: "auth-guard", credential: "jwt", signIn: "optional" };
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [{ type: "editComponent", component: "account-check", settings }],
      }).ok,
    ).toBe(true);
    expect(account()?.find((module) => module.id === "favorite-items")).toMatchObject({
      status: "stub",
      reason: "Needs an Auth guard set to Required in Account API.",
    });
    const catalog = run(workspace, "listStudioDefinitions").modules as {
      kind: string;
      description: string;
      hosts: string[];
      slots: { id: string; module?: string }[];
      generation: unknown;
    }[];
    expect(catalog.find((item) => item.kind === "favorites")).toMatchObject({
      description: "Keeps each signed-in account's favorite items.",
      hosts: ["service"],
      slots: [{ id: "state" }, { id: "items", module: "data-access" }, { id: "workload" }],
      generation: { kind: "lead", template: "favorites" },
    });
  });

  it("matches mouse commands for explicit API/worker ownership and exact product access", () => {
    const base = { ...stubStackDesign(), revision: 3 };
    const workspace = new Workspace(base);
    const commands: StudioCommand[] = [
      { type: "shareOwner", worker: "visit-worker", api: "links-api" },
      {
        type: "setDatabaseAccess",
        role: "links-api",
        database: "links-db",
        product: {
          tables: [{ name: "items", operations: ["SELECT", "INSERT"] }],
          views: [],
        },
      },
      {
        type: "setDatabaseAccess",
        role: "visit-worker",
        database: "links-db",
        product: {
          tables: [{ name: "items", operations: ["UPDATE"] }],
          views: [],
        },
      },
    ];
    let mouse = base;
    const expected = commands.flatMap((command) => {
      const batch = buildStudioCommand(mouse, command);
      const result = applyOperations(mouse, batch.ops);
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      mouse = result.design;
      return batch.ops;
    });
    expect(run(workspace, "applyStudioCommands", { baseRevision: 3, commands }).ok).toBe(true);
    expect(workspace.pending).toEqual(expected);
    const before = structuredClone(workspace.pending);
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [{ type: "shareOwner", worker: "visit-worker", api: "stats-api" }],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("already has data owned elsewhere"),
    });
    expect(workspace.pending).toEqual(before);
    expect(description("applyStudioCommands")).toContain("named published views");
  });

  it("turns Runnable processes on with the dialog's command, and refuses it on a study", () => {
    const study = new Workspace(tinyurl());
    expect(run(study, "getDesign").processes).toBe(false);
    expect(
      run(study, "applyStudioCommands", {
        baseRevision: 3,
        commands: [{ type: "setRunnableProcesses", on: true }],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Runnable processes needs a design built from modules."),
    });
    const workspace = new Workspace(emptyDesign());
    const commands = [
      { type: "addAction", lane: "download", name: "Visit", system: { name: "Links" } },
      {
        type: "addTile",
        from: { lane: "download" },
        side: "after",
        tile: { id: "api", name: "API", kind: "service" },
        linkId: "download-api",
      },
      { type: "addModule", host: "api", kind: "rate-limiter", name: "Limiter" },
      { type: "setRunnableProcesses", on: true },
    ];
    expect(run(workspace, "applyStudioCommands", { baseRevision: 0, commands }).ok).toBe(true);
    let mouse = emptyDesign();
    const ops = commands.flatMap((command) => {
      const batch = buildSupportedAuthoringCommand(
        mouse,
        command as StudioCommand,
        installedSupport,
      );
      const result = applyOperations(mouse, batch.ops);
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      mouse = result.design;
      return batch.ops;
    });
    expect(workspace.pending).toEqual(ops);
    expect(run(workspace, "getDesign").processes).toBe(true);
    expect(description("applyStudioCommands")).toContain("setRunnableProcesses {on: true|false}");
  });

  it("edits a stub tile's process limits with the Options form's command while processes are on (D5)", () => {
    const base = {
      ...runStudioCommands(stubStackDesign(), [{ type: "setRunnableProcesses", on: true }]),
      revision: 3,
    };
    const workspace = new Workspace(base);
    const editable = (
      run(workspace, "getDesign").editableSettings as {
        input: string;
        process?: string;
        value: number;
      }[]
    ).filter((item) => item.process);
    expect(editable.map((item) => [item.process, item.input, item.value])).toEqual([
      ["links-api", "process.requestTimeoutMs", 1000],
      ["links-api", "process.concurrencyLimit", 1000],
      ["stats-api", "process.requestTimeoutMs", 1000],
      ["stats-api", "process.concurrencyLimit", 1000],
      ["upload-api", "process.frontDoor", "none"],
      ["upload-api", "process.requestTimeoutMs", 1000],
      ["upload-api", "process.concurrencyLimit", 1000],
      ["visit-worker", "process.concurrency", 1],
    ]);
    const settings = {
      ...base.architecture?.studio?.elements.find((item) => item.element === "links-api")?.settings,
      requestTimeoutMs: 250,
    };
    const command = { type: "edit", element: "links-api", settings } as StudioCommand;
    expect(run(workspace, "applyStudioCommands", { baseRevision: 3, commands: [command] }).ok).toBe(
      true,
    );
    // The same batch the tile's Options form sends.
    expect(workspace.pending).toEqual(
      buildSupportedAuthoringCommand(base, command, installedSupport).ops,
    );
    // Off, no process runs it: the same edit sets it as a design setting, unset until chosen.
    const off = new Workspace({ ...stubStackDesign(), revision: 3 });
    expect(
      (run(off, "getDesign").editableSettings as { tile?: string; setting: string }[]).some(
        (item) => item.tile === "links-api" && item.setting === "requestTimeoutMs",
      ),
    ).toBe(true);
    expect(run(off, "applyStudioCommands", { baseRevision: 3, commands: [command] })).toMatchObject(
      { ok: true },
    );
  });

  it("prepares accepted commands on the working copy without committing them", () => {
    const base = tinyurl();
    const workspace = new Workspace(base);
    expect(run(workspace, "applyStudioCommands", addCache(3))).toMatchObject({
      ok: true,
      commands: 1,
    });
    expect(workspace.working.elements.map((e) => e.id)).toContain("cache");
    expect(base.elements.map((e) => e.id)).not.toContain("cache");
    expect(workspace.pending.map((op) => op.op)).toEqual(["addElement", "connect", "setStudio"]);
    // A second call builds on the working copy, still against the saved base revision.
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [{ type: "edit", element: "cache", name: "Redirect cache" }],
      }).ok,
    ).toBe(true);
    expect(workspace.pending).toHaveLength(5);
  });

  it("changes nothing for a refused call, and says why in plain words", () => {
    const workspace = new Workspace(tinyurl());
    const before = workspace.working;
    const apply = (...commands: unknown[]) =>
      run(workspace, "applyStudioCommands", { baseRevision: 3, commands });
    // A stale baseRevision is ignored: a turn edits one working copy, and the commit checks for
    // a concurrent edit itself (V3-19).
    expect(run(new Workspace(workspace.base), "applyStudioCommands", addCache(2)).ok).toBe(true);
    expect(apply({ type: "addRoute", path: "/x" }).error).toMatch(/no "addRoute" command/);
    // The old island-making commands are gone; tiles hang off lanes.
    expect(apply({ type: "create", elements: [] }).error).toMatch(
      /no "create" command\. The commands are addAction, renameAction, removeAction, addTile, linkTiles/,
    );
    expect(apply({ type: "edit", element: "ghost", name: "Ghost" }).error).toContain(
      'There is no tile "ghost".',
    );
    // The second command would cut off the click path and the new cache; neither is kept.
    expect(apply(addCache(3).commands[0], { type: "removeTile", tile: "redirect" }).error).toBe(
      "Nothing changed: 1 command needs fixing. Command 2 (removeTile): Removing Redirect service would cut off Click events, URL cache, Cache and Analytics worker; list them in alsoRemove to remove them too. It takes removeTile {tile, alsoRemove?: [tile ids]}.",
    );
    const link = (from: string, to: string) =>
      apply({ type: "linkTiles", from: { tile: from }, to, link: "sync", linkId: `${from}-${to}` });
    expect(link("analytics", "redirect").error).toContain(
      "Redirect service already leads to Analytics worker; linking them would make a loop.",
    );
    expect(link("url-cache", "shorten").error).toContain(
      "URL cache can't link to Shorten service. A cache can't link onward.",
    );
    expect(run(workspace, "editEntity", {}).ok).toBe(false);
    expect(JSON.parse(workspace.run("getDesign", "{not json")).ok).toBe(false);
    expect(workspace.working).toBe(before);
    expect(workspace.pending).toEqual([]);
    expect(workspace.activity.every((a) => !a.ok)).toBe(true);
  });

  it("starts a design from nothing with an action that names the system, then renames it", () => {
    const workspace = new Workspace(emptyDesign());
    const apply = (...commands: unknown[]) =>
      run(workspace, "applyStudioCommands", { baseRevision: 0, commands });
    expect(apply({ type: "addAction", lane: "download" }).error).toMatch(
      /This design has no system yet\. Start it with addAction/,
    );
    expect(
      apply(
        { type: "addAction", lane: "download", system: { name: "Videos" } },
        { type: "renameAction", lane: "download", name: "Watch" },
        { type: "addAction", lane: "upload", name: "Publish" },
      ),
    ).toMatchObject({
      ok: true,
      findings: [],
      // Actions with no entries are warnings, not refusals: the design is being built.
      warnings: [
        "Watch has no entries: nothing handles it yet. Add the service or API that handles it after it, or remove the action.",
        "Publish has no entries: nothing handles it yet. Add the service or API that handles it after it, or remove the action.",
      ],
    });
    const design = run(workspace, "getDesign");
    expect(design.actions).toEqual([
      { lane: "download", name: "Watch", entries: [], tiles: [] },
      { lane: "upload", name: "Publish", entries: [], tiles: [] },
    ]);
    expect(design.findings).toEqual([]);
    expect(design.warnings).toHaveLength(2);
    // One action per lane; the name is a word, not a sentence.
    // An action the lane already has is skipped as already there, not refused (V3-19).
    expect(apply({ type: "addAction", lane: "upload" })).toMatchObject({
      ok: true,
      commands: 0,
      skipped: [{ command: 1, why: "The upload lane already has its Publish action." }],
    });
    expect(
      apply({ type: "renameAction", lane: "upload", name: "Publish a video to the channel" }).ok,
    ).toBe(false);
    expect(apply({ type: "removeAction", lane: "upload" })).toMatchObject({ ok: true });
    expect(run(workspace, "getDesign").actions).toHaveLength(1);
  });

  it("starts a design from nothing with a first tile on a lane that names the system, then moves it", () => {
    const workspace = new Workspace(emptyDesign());
    const first = {
      type: "addTile",
      from: { lane: "upload" },
      side: "after",
      link: "sync",
      tile: { id: "api", name: "API", kind: "service" },
      linkId: "upload-api",
    };
    const apply = (command: unknown) =>
      run(workspace, "applyStudioCommands", { baseRevision: 0, commands: [command] });
    expect(apply(first).error).toMatch(/This design has no system yet\./);
    const result = apply({ ...first, system: { name: "Shortener" } });
    expect(result).toMatchObject({ ok: true, findings: [] });
    expect(workspace.working.architecture?.system.name).toBe("Shortener");
    // The addTile from the lane added its action, with the default name.
    expect(run(workspace, "getDesign").actions).toEqual([
      {
        lane: "upload",
        name: "Produce",
        entries: [{ id: "upload-api", tile: "api" }],
        tiles: ["api"],
      },
    ]);
    // An entry is in one lane: "both" is refused, and setEntryLane moves it to the other lane's
    // action, which must exist.
    expect(apply({ type: "setEntryLane", entry: "upload-api", lane: "both" }).ok).toBe(false);
    expect(apply({ type: "setEntryLane", entry: "upload-api", lane: "download" }).error).toContain(
      "The download lane has no action yet; add its Consume action first.",
    );
    expect(apply({ type: "addAction", lane: "download" }).ok).toBe(true);
    expect(apply({ type: "setEntryLane", entry: "upload-api", lane: "download" }).ok).toBe(true);
    expect(run(workspace, "getDesign").actions).toEqual([
      {
        lane: "download",
        name: "Consume",
        entries: [{ id: "upload-api", tile: "api" }],
        tiles: ["api"],
      },
      { lane: "upload", name: "Produce", entries: [], tiles: [] },
    ]);
  });

  it("states the link table from the rules, and leaves the link mode optional", () => {
    // The catalog's table is generated from studioLinkRules, row by row.
    const catalog = run(new Workspace(tinyurl()), "listStudioDefinitions");
    for (const rule of studioLinkRules) expect(catalog.linkRules).toContain(linkRuleText(rule));
    expect(studioLinkRules.map(linkRuleText)).toEqual(
      expect.arrayContaining([
        "Application -> queue: async (Publishes).",
        "External API -> service, redirect, identity, billing, uploads, gateway: sync (Calls).",
        "User -> action: sync.",
        "Action -> CDN: sync (a lane entry).",
      ]),
    );
    expect(catalog.linkRules.join(" ")).not.toMatch(/User -> (object-store|external|service)/);
    // So is the warnings sentence, from the spec's warning list.
    expect(catalog.warnings).toBe(studioWarningSentence);
    // The prompt stays short: the tools carry the knowledge.
    expect(INSTRUCTIONS.length).toBeLessThan(3000);
    expect(INSTRUCTIONS).toContain("plan, apply, review, fix");

    // Without a link (the schema leaves it optional), each link takes its pair's default.
    const workspace = new Workspace(tinyurl());
    const result = run(workspace, "applyStudioCommands", {
      baseRevision: 3,
      commands: [
        {
          type: "addTile",
          from: { tile: "shorten" },
          side: "after",
          tile: { id: "link-events", name: "Link events", kind: "queue" },
          linkId: "shorten-link-events",
        },
        {
          type: "linkTiles",
          from: { tile: "link-events" },
          to: "analytics",
          linkId: "link-events-analytics",
        },
      ],
    });
    expect(result).toMatchObject({ ok: true, findings: [] });
    const planned = (id: string) =>
      workspace.working.connections.find((item) => item.id === id)?.planned;
    expect(planned("shorten-link-events")).toMatchObject({
      label: "Publishes",
      interaction: "Asynchronous",
    });
    expect(planned("link-events-analytics")).toMatchObject({
      label: "Consumes",
      interaction: "Asynchronous",
    });
  });

  it("adds a Gateway as the front door and sets its product, as the mouse does", () => {
    const workspace = new Workspace({ ...emptyDesign(), revision: 2 });
    const result = run(workspace, "applyStudioCommands", {
      commands: [
        {
          type: "addTile",
          from: { lane: "upload" },
          tile: { id: "front-door", name: "Front door", kind: "gateway" },
          system: { name: "Shop" },
        },
        {
          type: "addTile",
          from: { tile: "front-door" },
          tile: { name: "Orders", kind: "service" },
        },
        { type: "setSetting", tile: "front-door", setting: "provider", value: "Envoy" },
      ],
    });
    expect(result).toMatchObject({ ok: true });
    expect(
      workspace.working.architecture?.studio?.elements.find((row) => row.element === "front-door")
        ?.settings,
    ).toEqual({
      kind: "gateway",
      execution: "docker",
      exposure: "public",
      routing: "path-prefix",
      provider: "envoy",
    });
    // A product the list doesn't have is kept as typed; a listed one's label is that value.
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          { type: "setSetting", tile: "front-door", setting: "provider", value: "Skipper" },
        ],
      }),
    ).toMatchObject({ ok: true });
    const settings = () =>
      workspace.working.architecture?.studio?.elements.find((row) => row.element === "front-door")
        ?.settings;
    expect(settings()).toMatchObject({ provider: "Skipper" });
    run(workspace, "applyStudioCommands", {
      commands: [{ type: "setSetting", tile: "front-door", setting: "provider", value: "HAProxy" }],
    });
    expect(settings()).toMatchObject({ provider: "haproxy" });
    run(workspace, "applyStudioCommands", {
      commands: [
        {
          type: "setSetting",
          tile: "front-door",
          setting: "provider",
          value: "Amazon API Gateway",
        },
      ],
    });
    expect(settings()).toMatchObject({ provider: "aws-api-gateway" });
    // getDesign lists it with its suggestions and says it takes any name; a line break is refused.
    expect(
      run(workspace, "getDesign").editableSettings.find(
        (row: { tile?: string; setting: string }) =>
          row.tile === "front-door" && row.setting === "provider",
      ),
    ).toMatchObject({
      supported: { values: expect.arrayContaining(["envoy", "haproxy", "traefik"]) },
      alsoTakes: "any other product's name, kept as typed",
    });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          { type: "setSetting", tile: "front-door", setting: "provider", value: "Ha\nProxy" },
        ],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("or any other product's name"),
    });
  });

  it("writes notes on the design, a tile, a module, a link and an action, and reads them back", () => {
    const workspace = new Workspace({ ...emptyDesign(), revision: 2 });
    const tileNote = "Idempotency key on every POST.\nKeep keys for 24 hours.";
    const result = run(workspace, "applyStudioCommands", {
      commands: [
        {
          type: "addTile",
          from: { lane: "upload" },
          tile: { id: "orders", name: "Orders", kind: "service" },
          system: { name: "Shop" },
        },
        {
          type: "addTile",
          from: { tile: "orders" },
          tile: { id: "store", name: "Store", kind: "database" },
          linkId: "orders-store",
        },
        { type: "addModule", host: "orders", kind: "data-access", id: "orders-data" },
        { type: "setNote", on: "design", note: "2,000 orders a minute at peak." },
        { type: "setNote", on: { tile: "orders" }, note: tileNote },
        { type: "setNote", on: { module: "orders-data" }, note: "One transaction per order." },
        { type: "setNote", on: { link: "orders-store" }, note: "Pool of 20." },
        { type: "setNote", on: { action: "upload" }, note: "A customer checks out." },
      ],
    });
    expect(result).toMatchObject({ ok: true });
    const design = run(workspace, "getDesign");
    expect(design.system).toMatchObject({ name: "Shop", note: "2,000 orders a minute at peak." });
    expect(design.actions[0]).toMatchObject({ lane: "upload", note: "A customer checks out." });
    const orders = design.tiles.find((tile: { id: string }) => tile.id === "orders");
    expect(orders).toMatchObject({
      note: tileNote,
      links: [{ id: "orders-store", note: "Pool of 20." }],
      modules: [{ id: "orders-data", note: "One transaction per order." }],
    });
    // An empty note removes it; a missing piece is refused in plain words.
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [{ type: "setNote", on: { tile: "orders" }, note: "" }],
      }),
    ).toMatchObject({ ok: true });
    expect(
      run(workspace, "getDesign").tiles.find((tile: { id: string }) => tile.id === "orders"),
    ).not.toHaveProperty("note");
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [{ type: "addNote", on: { tile: "orders" }, note: "x" }],
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("use setNote") });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [{ type: "setNote", on: { tile: "nowhere" }, note: "x" }],
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining('There is no tile "nowhere".') });
    expect(description("applyStudioCommands")).toContain("setNote {on:");
  });

  it("keeps a queue in a database by linking them, and says so in getDesign and listQuestions", () => {
    const workspace = new Workspace({ ...emptyDesign(), revision: 2 });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          {
            type: "addTile",
            from: { lane: "upload" },
            tile: { id: "payments", name: "Payments", kind: "service" },
            system: { name: "Card payments" },
          },
          {
            type: "addTile",
            from: { tile: "payments" },
            tile: { id: "ledger", name: "Ledger", kind: "database" },
          },
          {
            type: "addTile",
            from: { tile: "payments" },
            tile: { id: "settlements", name: "Settlements", kind: "queue" },
          },
          {
            type: "addTile",
            from: { tile: "settlements" },
            tile: { id: "settler", name: "Settler", kind: "worker" },
          },
          { type: "linkTiles", from: { tile: "settlements" }, to: "ledger" },
        ],
      }),
    ).toMatchObject({ ok: true });
    const queue = run(workspace, "getDesign").tiles.find(
      (item: { id: string }) => item.id === "settlements",
    );
    expect(queue.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to: "ledger", mode: "sync", label: "Kept in", keptIn: true }),
      ]),
    );
    const stops = run(workspace, "listQuestions", { on: "tile:settlements" }).questions.find(
      (item: { key: string }) => item.key === "primary-stops@settlements",
    );
    expect(stops).toMatchObject({ state: "answered" });
    expect(JSON.stringify(stops)).toContain("Settlements is kept in Ledger");
    // A second database: the queue is kept in one.
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          {
            type: "addTile",
            from: { tile: "settlements" },
            tile: { id: "archive", name: "Archive", kind: "database" },
          },
        ],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Settlements is already kept in Ledger"),
    });
  });

  it("sets a link's time limits with setSetting, as rows of getDesign.editableSettings", () => {
    const workspace = new Workspace({ ...emptyDesign(), revision: 2 });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          {
            type: "addTile",
            from: { lane: "upload" },
            tile: { id: "front-door", name: "Front door", kind: "gateway" },
            system: { name: "Shop" },
          },
          {
            type: "addTile",
            from: { tile: "front-door" },
            tile: { id: "orders", name: "Orders", kind: "service" },
            linkId: "front-door-orders",
          },
          {
            type: "addTile",
            from: { tile: "orders" },
            tile: { id: "payments", name: "Payments", kind: "external-api" },
            linkId: "orders-payments",
          },
          { type: "setSetting", link: "orders-payments", setting: "timeoutMs", value: 2000 },
          { type: "setSetting", link: "orders-payments", setting: "retries", value: "2" },
          { type: "setSetting", link: "orders-payments", setting: "retryDelayMs", value: 250 },
          { type: "setSetting", link: "front-door-orders", setting: "retries", value: 0 },
        ],
      }),
    ).toMatchObject({ ok: true });
    const settings = (link: string) =>
      workspace.working.architecture?.studio?.connections.find((item) => item.connection === link)
        ?.settings;
    expect(settings("orders-payments")).toEqual({
      timeoutMs: 2000,
      retry: { mode: "fixed", attempts: 2, delayMs: 250 },
    });
    expect(settings("front-door-orders")).toEqual({ retry: { mode: "none" } });
    const design = run(workspace, "getDesign");
    expect(
      design.editableSettings.filter((row: { link?: string }) => row.link === "orders-payments"),
    ).toEqual([
      expect.objectContaining({ setting: "timeoutMs", value: 2000, canClear: true }),
      expect.objectContaining({ setting: "retries", value: 2 }),
      expect.objectContaining({ setting: "retryDelayMs", value: 250 }),
    ]);
    expect(
      design.tiles
        .find((tile: { id: string }) => tile.id === "orders")
        .links.find((link: { id: string }) => link.id === "orders-payments"),
    ).toMatchObject({ timeLimits: { timeoutMs: 2000, retries: 2, retryDelayMs: 250 } });
    // A gateway's wait is its Request timeout; clearing retries clears the wait between them.
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          { type: "setSetting", link: "front-door-orders", setting: "timeoutMs", value: 3000 },
        ],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Front door's Request timeout; set it there"),
    });
    run(workspace, "applyStudioCommands", {
      commands: [{ type: "setSetting", link: "orders-payments", setting: "retries", value: null }],
    });
    expect(settings("orders-payments")).toEqual({ timeoutMs: 2000 });
  });

  it("lists the design's questions and answers them with answerQuestion", () => {
    const workspace = new Workspace({ ...emptyDesign(), revision: 2 });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          {
            type: "addTile",
            from: { lane: "upload" },
            tile: { id: "orders", name: "Orders", kind: "service" },
            system: { name: "Shop" },
          },
          {
            type: "addTile",
            from: { tile: "orders" },
            tile: { id: "payments", name: "Payments", kind: "external-api" },
            linkId: "orders-payments",
          },
        ],
      }),
    ).toMatchObject({ ok: true });
    const listed = run(workspace, "listQuestions");
    expect(listed).toMatchObject({ open: listed.questions.length, answered: 0, doesNotApply: 0 });
    const call = listed.questions.find(
      (item: { key: string }) => item.key === "outside-call@orders+payments",
    );
    expect(call).toMatchObject({
      on: "link:orders-payments",
      about: ["Orders", "Payments"],
      state: "open",
      ask: expect.stringContaining("How long does Orders wait for Payments"),
      choices: expect.arrayContaining([
        expect.objectContaining({ choice: "It fails in a way that can be tried again" }),
      ]),
    });
    expect(run(workspace, "getDesign").questions).toEqual({
      open: listed.questions.length,
      answered: 0,
      doesNotApply: 0,
    });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          { type: "answerQuestion", key: "outside-call@orders+payments", answer: "800 ms; fails." },
          { type: "answerQuestion", key: "dead-copy", doesNotApply: "One copy of Orders runs." },
        ],
      }),
    ).toMatchObject({ ok: true });
    const after = run(workspace, "listQuestions", { on: "link:orders-payments" });
    expect(after.questions.map((item: { key: string; state: string }) => item.state)).toEqual([
      "open",
      "answered",
    ]);
    expect(run(workspace, "listQuestions", { state: "does-not-apply" }).questions).toEqual([
      expect.objectContaining({ key: "dead-copy", doesNotApply: "One copy of Orders runs." }),
    ]);
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [{ type: "answerQuestion", key: "page-size@orders", answer: "50" }],
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("raises no question") });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [{ type: "setAnswer", key: "dead-copy", answer: "x" }],
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("use answerQuestion") });
    expect(description("applyStudioCommands")).toContain("answerQuestion {key");
  });

  it("gives the usual reason a question does not apply, while it is open", () => {
    const workspace = new Workspace({ ...emptyDesign(), revision: 2 });
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          {
            type: "addTile",
            from: { lane: "upload" },
            tile: { id: "orders", name: "Orders", kind: "service" },
            system: { name: "Shop" },
          },
          {
            type: "addTile",
            from: { tile: "orders" },
            tile: { id: "stock-db", name: "Stock DB", kind: "database" },
            linkId: "orders-stock-db",
          },
        ],
      }),
    ).toMatchObject({ ok: true });
    const split = () =>
      run(workspace, "listQuestions", { on: "tile:stock-db" }).questions.find(
        (item: { key: string }) => item.key === "data-split@stock-db",
      );
    expect(split()).toMatchObject({
      state: "open",
      usualReasonItDoesNotApply: "Stock DB is one store: its data is not split.",
    });
    const growth = run(workspace, "listQuestions", { on: "tile:stock-db" }).questions.find(
      (item: { key: string }) => item.key === "write-growth@stock-db",
    );
    expect(growth).toMatchObject({ concerns: ["Orders"] });
    expect(growth).not.toHaveProperty("usualReasonItDoesNotApply");
    expect(
      run(workspace, "applyStudioCommands", {
        commands: [
          {
            type: "answerQuestion",
            key: "data-split@stock-db",
            doesNotApply: "Stock DB is one store: its data is not split.",
          },
        ],
      }),
    ).toMatchObject({ ok: true });
    expect(split()).toMatchObject({ state: "does-not-apply" });
    expect(split()).not.toHaveProperty("usualReasonItDoesNotApply");
    expect(description("listQuestions")).toContain("usualReasonItDoesNotApply");
  });

  it("sets a database's split, copies and failover with setSetting, as the Options form does", () => {
    const workspace = new Workspace({ ...emptyDesign(), revision: 2 });
    const apply = (commands: unknown[]) => run(workspace, "applyStudioCommands", { commands });
    expect(
      apply([
        {
          type: "addTile",
          from: { lane: "upload" },
          tile: { id: "orders", name: "Orders", kind: "service" },
          system: { name: "Shop" },
        },
        {
          type: "addTile",
          from: { tile: "orders" },
          tile: { id: "stock-db", name: "Stock DB", kind: "database" },
          linkId: "orders-stock-db",
        },
      ]),
    ).toMatchObject({ ok: true });
    const settings = () =>
      workspace.working.architecture?.studio?.elements.find((row) => row.element === "stock-db")
        ?.settings;
    const set = (setting: string, value: unknown) => ({
      type: "setSetting",
      tile: "stock-db",
      setting,
      value,
    });
    // A key waits for the split it goes with, and says so.
    expect(apply([set("partitionKey", "sku")])).toMatchObject({
      ok: false,
      error: expect.stringContaining("Split key goes with Split: Split by a key"),
    });
    expect(
      apply([set("split", "by-key"), set("partitionKey", " sku "), set("splitStores", "4")]),
    ).toMatchObject({ ok: true });
    expect(settings()).toMatchObject({ split: "by-key", partitionKey: "sku", splitStores: 4 });
    // Back to one store: what went with the split is cleared, as the inspector clears it.
    expect(apply([set("split", "one-store")])).toMatchObject({ ok: true });
    expect(settings()).toEqual({
      kind: "database",
      engine: "unspecified",
      provider: "unspecified",
      split: "one-store",
    });
    expect(
      apply([
        set("copies", "Asynchronous"),
        set("primaryStops", "copy-promoted"),
        set("promotedBy", "Patroni"),
      ]),
    ).toMatchObject({ ok: true });
    expect(settings()).toMatchObject({
      copies: "asynchronous",
      primaryStops: "copy-promoted",
      promotedBy: "Patroni",
    });
    // The question these settings answer is answered, in their words.
    const stops = run(workspace, "listQuestions", { on: "tile:stock-db" }).questions.find(
      (item: { key: string }) => item.key === "primary-stops@stock-db",
    );
    expect(stops).toMatchObject({
      state: "answered",
      settingsAnswer:
        "Asynchronous copies, one promoted by Patroni when the primary of Stock DB stops (its settings).",
    });
    // Clearing what promotes is a null; a line break is refused.
    expect(apply([set("promotedBy", "two\nlines")])).toMatchObject({ ok: false });
    expect(apply([set("primaryStops", null)])).toMatchObject({ ok: true });
    expect(settings()).not.toHaveProperty("promotedBy");
    expect(
      run(workspace, "getDesign").editableSettings.find(
        (row: { tile?: string; setting: string }) =>
          row.tile === "stock-db" && row.setting === "promotedBy",
      ),
    ).toMatchObject({ supported: { text: { max: 80 } } });
    expect(description("listQuestions")).toContain("settingsAnswer");
    // getDesign carries the tile's growth marks: one store with one copy and nothing promoted.
    expect(apply([set("copies", null)])).toMatchObject({ ok: true });
    const tile = run(workspace, "getDesign").tiles.find(
      (item: { id: string }) => item.id === "stock-db",
    );
    expect(tile.marks).toEqual([
      {
        mark: "single-holder",
        says: "Stock DB keeps one copy of its data and nothing takes over when it stops (Copies and When the primary stops not set), so while it is stopped what it holds is unreachable to Orders, for Produce.",
        question: "primary-stops@stock-db",
      },
    ]);
    expect(description("getDesign")).toContain("never claim to clear one");
  });

  it("refuses a new tile of a legacy kind in plain words, as the link fan never offers one", () => {
    const workspace = new Workspace(tinyurl());
    const add = (kind: string) =>
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [
          {
            type: "addTile",
            from: { tile: "shorten" },
            side: "after",
            tile: { id: `new-${kind}`, name: kind, kind },
            linkId: `shorten-new-${kind}`,
          },
        ],
      });
    expect(add("billing")).toMatchObject({
      ok: false,
      error: expect.stringContaining(
        "A new tile can't be Billing: new tiles are the link fan's kinds (Microservice, Worker service, Uploads, Identity, Database, Search index, Cache, Object storage, Message channel, CDN, External API, Gateway). Existing Billing tiles keep working. For payments, add a Service that owns its payment records and calls the provider as an External API.",
      ),
    });
    for (const kind of ["redirect", "notification"])
      expect(add(kind)).toMatchObject({ ok: false, error: expect.stringContaining("can't be") });
    expect(workspace.pending).toEqual([]);
    // The fan never offers them either; existing Redirect tiles keep their modules.
    expect(linkFanOptions(tinyurl(), { tile: "shorten" }).map((item) => item.kind)).not.toContain(
      "billing",
    );
    expect(
      run(workspace, "applyStudioCommands", {
        baseRevision: 3,
        commands: [{ type: "addModule", host: "redirect", kind: "rate-limiter" }],
      }).ok,
    ).toBe(true);
    expect(run(workspace, "listStudioDefinitions").legacyKinds).toEqual([
      "billing",
      "redirect",
      "notification",
    ]);
  });

  it("applies a pattern as one batch of the mouse's commands, with an automatic review", () => {
    const base = { ...emptyDesign(), revision: 2 };
    const workspace = new Workspace(base);
    const pattern = { id: "upload-pipeline", system: "Media", publication: "Publications" };
    const result = run(workspace, "applyPattern", { baseRevision: 2, pattern });
    expect(result).toMatchObject({
      ok: true,
      pattern: "upload-pipeline",
      commands: 37,
    });
    // The patterns' defaults are neutral role names: a design's names come from its brief.
    expect(result.added.tiles.map((item: { name: string }) => item.name)).toEqual([
      "Ingest API",
      "Login",
      "Records",
      "Originals",
      "Jobs",
      "Processor",
      "Outputs",
      "Results",
      "Lifecycle",
      "Publications",
    ]);
    // The same commands, as the mouse would send them one by one.
    const { commands } = buildModulePattern(base, pattern as never, installedSupport);
    let mouse: typeof base = base;
    const ops = commands.flatMap((command) => {
      const batch = buildSupportedAuthoringCommand(mouse, command, installedSupport);
      const applied = applyOperations(mouse, batch.ops);
      if (!applied.ok) throw new Error(JSON.stringify(applied.errors));
      mouse = applied.design;
      return batch.ops;
    });
    expect(workspace.pending).toEqual(ops);
    expect(workspace.generation).toBe(1);
    // What is left comes back with the call: every module a template, and what to fix or check.
    expect(result.review.modules).toEqual({ template: 12 });
    expect(result.review.notTemplates).toEqual([]);
    expect(
      result.review.left.map((item: { check: string; tile?: string }) => [item.check, item.tile]),
    ).toEqual([
      ["warning", "outputs"],
      ["warning", "publications"],
      ["long-line", "records"],
    ]);
    // A refused pattern changes nothing and says why.
    const refused = run(workspace, "applyPattern", {
      baseRevision: 2,
      pattern: { id: "favorites", service: "Processor" },
    });
    expect(refused).toMatchObject({
      ok: false,
      error: expect.stringContaining(
        "Favorites: Processor is a worker; the account service must be a service. Nothing of the pattern was applied.",
      ),
    });
    expect(workspace.pending).toEqual(ops);
    // Applied again, nothing is added.
    expect(run(workspace, "applyPattern", { baseRevision: 2, pattern })).toMatchObject({
      ok: true,
      commands: 0,
    });
    expect(workspace.pending).toEqual(ops);
    // reviewDesign has every module's status and what is left.
    const review = run(workspace, "reviewDesign");
    expect(review.moduleStatuses).toHaveLength(12);
    expect(review.left).toEqual(result.review.left);
  });

  it("previews commands or a pattern without preparing or saving anything", () => {
    const base = tinyurl();
    const workspace = new Workspace(base);
    const before = {
      working: workspace.working,
      generation: workspace.generation,
      reviewed: workspace.reviewedGeneration,
    };
    const preview = run(workspace, "applyPattern", {
      preview: true,
      pattern: { id: "sign-in", tile: "Shorten service" },
    });
    expect(preview).toMatchObject({
      ok: true,
      preview: true,
      pattern: "sign-in",
      added: {
        tiles: [{ id: "login", name: "Login", kind: "identity" }],
        modules: [{ id: "shorten-auth-guard", name: "Auth guard", kind: "auth-guard" }],
      },
      note: expect.stringContaining("Preview only"),
    });
    expect(
      preview.statuses.find((item: { module: string }) => item.module === "shorten-auth-guard"),
    ).toMatchObject({ status: "template", template: "verified-identity" });
    const commands = run(workspace, "applyStudioCommands", {
      preview: true,
      commands: [{ type: "addModule", host: "shorten", kind: "data-access", id: "shorten-urls" }],
    });
    expect(commands.review.left).toContainEqual(
      expect.objectContaining({
        check: "unconnected-slot",
        module: "shorten-urls",
        commands: [
          {
            type: "connectModule",
            module: "shorten-urls",
            slot: "database",
            target: { tile: "url-db" },
          },
        ],
      }),
    );
    expect(workspace.working).toBe(before.working);
    expect(workspace.pending).toEqual([]);
    expect(workspace.generation).toBe(before.generation);
    expect(workspace.reviewedGeneration).toBe(before.reviewed);
    for (const [tool, args] of [
      ["applyStudioCommands", { preview: true }],
      ["applyStudioCommands", { preview: true, commands: [{ type: "editSystem", name: 3 }] }],
      ["applyPattern", { preview: true, pattern: { id: "search" } }],
    ] as const)
      expect(run(workspace, tool, args).ok).toBe(false);
    expect(workspace.pending).toEqual([]);
    expect(isWorkspaceMutation("applyStudioCommands", '{"preview":true}')).toBe(false);
    expect(isWorkspaceMutation("applyPattern", '{"preview":true,"pattern":{}}')).toBe(false);
    expect(isWorkspaceMutation("applyPattern", "{}")).toBe(true);
  });

  it("names every command to fix in a refused batch, with its shape, and keeps nothing (V3-19)", () => {
    const workspace = new Workspace(tinyurl());
    const refused = run(workspace, "applyStudioCommands", {
      commands: [
        { type: "editTile", tile: "url-db", name: "Links" },
        { type: "setOwner", element: "url-db", owner: "shorten" },
        { type: "addTile", from: { tile: "shorten" }, tile: { name: "Logs" } },
        "not a command",
      ],
    });
    expect(refused.ok).toBe(false);
    expect(refused.problems).toEqual([
      {
        command: 2,
        type: "setOwner",
        problem: 'There is no "setOwner" command; use editTile.',
        takes:
          "editTile {tile, name?, description?, owner?: tile id that writes this store, or null}",
      },
      {
        command: 3,
        type: "addTile",
        problem: expect.stringContaining("tile.kind"),
        takes: expect.stringContaining("addTile {from:"),
      },
      { command: 4, problem: expect.stringContaining("A command is an object with a type") },
    ]);
    expect(refused.error).toMatch(
      /^Nothing changed: 3 commands need fixing\. Command 2 \(setOwner\)/,
    );
    expect(refused.note).toContain("send the whole call again");
    expect(workspace.pending).toEqual([]);
    // Corrected, the same batch goes through, with IDs following the names.
    const accepted = run(workspace, "applyStudioCommands", {
      commands: [
        { type: "editTile", tile: "url-db", name: "Links" },
        { type: "addTile", from: { tile: "shorten" }, tile: { name: "Logs", kind: "database" } },
      ],
    });
    expect(accepted).toMatchObject({ ok: true, commands: 2 });
    expect(workspace.working.elements.map((item) => item.id)).toContain("logs");
    expect(workspace.working.connections.map((item) => item.id)).toContain("shorten-logs");
    // A setting is one setSetting, checked against the tile's own controls.
    const unknown = run(workspace, "applyStudioCommands", {
      commands: [{ type: "setSetting", tile: "logs", setting: "ttlSeconds", value: 5 }],
    });
    expect(unknown.problems[0].problem).toContain('Logs has no editable setting "ttlSeconds".');
    expect(isWorkspaceMutation("applyStudioCommands", "{}")).toBe(true);
    // A batch past the limit is refused in words, with what to do.
    const tooMany = run(workspace, "applyStudioCommands", {
      commands: Array.from({ length: 51 }, () => ({ type: "editSystem", name: "Links" })),
    });
    expect(tooMany.error).toBe(
      "One call takes at most 50 commands, and this one has 51. Split them into two applyStudioCommands calls in the same response: they run in order.",
    );
    // Refusals past the first are still found, each checked without the ones before it.
    const before = workspace.pending.length;
    const several = run(workspace, "applyStudioCommands", {
      commands: [
        { type: "linkTiles", from: { tile: "url-cache" }, to: "shorten" },
        { type: "addTile", from: { tile: "logs" }, tile: { name: "Log reader", kind: "service" } },
        { type: "editTile", tile: "ghost", name: "Ghost" },
        { type: "editSystem", name: "Links" },
      ],
    });
    expect(several.problems.map((item: { command: number }) => item.command)).toEqual([1, 2, 3]);
    expect(several.problems[1].problem).toContain(
      "(Checked without command 1; this may follow from it.)",
    );
    expect(workspace.pending).toHaveLength(before);
    // A command whose effect is already there is skipped, not refused: a resent batch goes through.
    const pending = workspace.pending.length;
    const resent = run(workspace, "applyStudioCommands", {
      commands: [
        { type: "addTile", from: { tile: "shorten" }, tile: { name: "Logs", kind: "database" } },
        { type: "linkTiles", from: { tile: "shorten" }, to: "logs" },
        { type: "editSystem", name: "Short links" },
      ],
    });
    expect(resent).toMatchObject({
      ok: true,
      commands: 1,
      skipped: [
        { command: 1, type: "addTile", why: "Logs (logs) is already there, linked from it." },
        { command: 2, type: "linkTiles", why: "shorten already links to logs." },
      ],
    });
    expect(workspace.pending.length).toBeGreaterThan(pending);
    // Readiness findings are a count with a note, not design errors to chase.
    const built = run(new Workspace(emptyDesign()), "applyPattern", {
      pattern: { id: "owned-store" },
    });
    expect(built.findings).toEqual([]);
    expect(built.notSpecified).toMatch(/readiness findings? .*not design errors/);
  });

  it("reads a compact design: each tile's label, its links and its modules' kinds, slots and status", () => {
    const workspace = new Workspace({
      ...runStudioCommands(emptyDesign(), signInStackCommands),
      revision: 3,
    });
    const design = run(workspace, "getDesign");
    const upload = design.tiles.find((tile: { id: string }) => tile.id === "upload-api");
    expect(upload).toMatchObject({ kind: "uploads", label: "Uploads" });
    expect(upload.links[0]).toEqual({
      id: "upload-api-sign-in",
      to: "sign-in",
      mode: "sync",
      label: "Calls",
    });
    expect(upload.modules[0]).toMatchObject({
      id: "creator-check",
      kind: "auth-guard",
      status: "template",
      template: "verified-identity",
      links: [{ id: "creator-check-sign-in", slot: "identity", to: { tile: "sign-in" } }],
    });
    expect(design.moduleStatuses).toEqual({ template: 7, stub: 1 });
    expect(design.tiles.find((tile: { id: string }) => tile.id === "upload-jobs").label).toBe(
      "Queue",
    );
    // Module-level selections read as statuses, not as raw declarations.
    expect(design.declaredGeneration).toBeUndefined();
    expect(design.editableSettings[0]).toMatchObject({
      input: "guard.signIn",
      module: "viewer-check",
      setting: "signIn",
      value: "required",
    });
  });

  it("records an askUser question for the turn", () => {
    const workspace = new Workspace(tinyurl());
    run(workspace, "askUser", { question: "Accounts?", choices: ["Yes", "No"] });
    expect(workspace.question).toEqual({
      question: "Accounts?",
      choices: ["Yes", "No"],
      allowFreeText: true,
    });
  });
});
