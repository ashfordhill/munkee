import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import type { DesignDocument } from "./design.ts";
import { emptyDesign } from "./design.ts";
import {
  favoritesStackDesign,
  favoritesStackModuleCommands,
  favoritesStackTileCommands,
} from "./fixtures/favorites-stack.ts";
import { buildGenerationPresetCommand } from "./fixtures/generation-presets.ts";
import { studioArchitectureExample } from "./fixtures/studies/index.ts";
import {
  addV2Module as add,
  connectModule as connect,
  runStudioCommand as run,
  runStudioCommands as runAll,
  frozenV2Design as v2,
  v2Modules,
  v2Tiles,
} from "./fixtures/v2-modules.ts";
import { designGeneration, type GenerationSelection } from "./generation.ts";
import {
  generationExtensionApi,
  generationPolicies,
  generationRuntime,
  generationTemplates,
} from "./generation-catalog.ts";
import { resolveGeneration } from "./generation-resolver.ts";
import { generationCapabilities } from "./generation-support.ts";
import { planModules } from "./module-generation.ts";
import { moduleStatus, moduleStatuses } from "./module-status.ts";
import type { OperationInput } from "./operations.ts";
import { designOwnership, type Ownership } from "./ownership.ts";
import { designBlueprintV3 } from "./studio-blueprint.ts";
import { moduleKinds } from "./studio-modules.ts";
import {
  buildStudioCommand,
  moduleConnectOptions,
  type StudioCommand,
} from "./studio-operations.ts";
import { buildSupportedAuthoringCommand, normalSettingFields } from "./supported-authoring.ts";

const refusal = (design: DesignDocument, command: StudioCommand) => {
  try {
    buildStudioCommand(design, command);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`${command.type} was accepted`);
};

/** v2's seven installed selections, keyed by host and template, with v2's upload selection named
 * by its lead. */
const v2Templates = () =>
  Object.fromEntries(
    (designGeneration(v2())?.selections ?? [])
      .filter((item) => !item.binding.kind.startsWith("youtube-"))
      .map((item) => {
        const binding = structuredClone(item.binding);
        if (binding.kind === "asset-lifecycle") binding.upload = "upload-multipart";
        return [
          `${item.target.kind === "element" ? item.target.element : ""}/${binding.kind}`,
          binding,
        ];
      }),
  );
const moduleTemplates = (design: DesignDocument) =>
  Object.fromEntries(
    (designGeneration(design)?.selections ?? [])
      .filter((item) => item.binding.kind !== "module-stub")
      .map((item) => [
        `${item.target.kind === "component" ? item.target.host : ""}/${item.binding.kind}`,
        item.binding,
      ]),
  );
/** V3-06 (v3 contract, section 2 and question 4): the Creator check leads its own sign-in. */
const creatorCheck = {
  "upload/verified-identity": {
    kind: "verified-identity",
    identity: { element: "identity", guard: "upload-auth" },
  },
};
const sortRows = <T>(rows: readonly T[]) => [...rows].map((row) => JSON.stringify(row)).sort();
/** Ownership with owner IDs replaced by the hosts they hold, so owners compare by membership. */
function byMembers(ownership: Ownership) {
  const members = new Map<string, string>();
  for (const role of ownership.roles)
    members.set(role.owner, [members.get(role.owner), role.element].filter(Boolean).join("+"));
  const owner = (id: string) => members.get(id) ?? id;
  return {
    owners: sortRows(ownership.owners.map((item) => owner(item.id))),
    roles: sortRows(ownership.roles.map((item) => ({ ...item, owner: owner(item.owner) }))),
    resources: sortRows(
      ownership.resources.map((item) => ({ ...item, authority: owner(item.authority) })),
    ),
    grants: sortRows(ownership.grants),
    dependencies: sortRows(ownership.dependencies),
  };
}

describe("module authoring rebuilds YouTube v2", () => {
  const built = runAll(v2Tiles(), v2Modules);

  it("derives v2's seven templates with v2's bindings, the Creator check's sign-in and two stubs", () => {
    expect(moduleTemplates(built)).toEqual({ ...v2Templates(), ...creatorCheck });
    const selections = designGeneration(built)?.selections ?? [];
    expect(selections.every((item) => item.target.kind === "component")).toBe(true);
    expect(
      selections.filter((item) => item.binding.kind === "module-stub").map((item) => item.id),
    ).toEqual(["watch-counts", "watch-views"]);
    expect(selections.map((item) => item.id).sort()).toEqual(
      [
        "watch-cache-reader",
        "watch-counts",
        "watch-views",
        "counter-sum",
        "search-query",
        "upload-auth",
        "upload-multipart",
        "transcoder-encoder",
        "handler-writer",
        "indexer-writer",
      ].sort(),
    );
    const leads = new Map(selections.map((item) => [item.id, item]));
    expect(leads.get("upload-multipart")?.template).toEqual(
      generationTemplates["owned-multipart"].ref,
    );
    expect(leads.get("watch-counts")?.template).toEqual(generationTemplates["module-stub"].ref);
    expect(designGeneration(built)?.preset).toBeUndefined();
  });

  it("derives v2's ownership but the two facts youtube-watch needed", () => {
    const expected = structuredClone(designOwnership(v2()));
    expected.grants = expected.grants.filter(
      (item) => !(item.role === "watch" && item.resource === "view-counts"),
    );
    expected.dependencies = expected.dependencies.filter(
      (item) => item.connection !== "watch-counts-read",
    );
    const shared = expected.roles.find((role) => role.element === "completion-handler");
    if (shared) shared.sharedWith = "upload";
    const database = expected.resources.find((resource) => resource.element === "metadata-db");
    if (database?.kind === "source") database.productNamespace = "owner";
    expect(byMembers(designOwnership(built))).toEqual(byMembers(expected));
    // Owners are named after their group's first host in lane order.
    expect(designOwnership(built).owners).toEqual(
      expect.arrayContaining([
        { id: "upload-owner", name: "Upload API" },
        { id: "search-owner", name: "Search API" },
        { id: "identity-owner", name: "Identity" },
      ]),
    );
  });

  it("gives 20 modules Template and the two others Stub", () => {
    const statuses = moduleStatuses(built);
    expect(statuses).toHaveLength(22);
    expect(
      statuses
        .filter((item) => item.status !== "template")
        .map((item) => [item.module, item.status]),
    ).toEqual([
      ["watch-counts", "stub"],
      ["watch-views", "stub"],
    ]);
  });
});

const settingsOf = (design: DesignDocument, id: string) =>
  (design.architecture?.studio?.elements.find((item) => item.element === id)?.settings ??
    design.architecture?.studio?.components?.find((item) => item.id === id)?.settings) as
    | Record<string, unknown>
    | undefined;
/** A tile setting's source path. */
const settingsPath = (design: DesignDocument, id: string, key: string) => [
  "architecture",
  "studio",
  "elements",
  design.architecture?.studio?.elements.findIndex((item) => item.element === id) ?? -1,
  "settings",
  key,
];
const selectionOf = (design: DesignDocument, id: string): GenerationSelection | undefined =>
  designGeneration(design)?.selections.find((item) => item.id === id);
/** v2's tiles with schema 3 and the given hand-made ownership, before any template. */
function withOwnership(ownership: Ownership): DesignDocument {
  const started = run(v2Tiles(), add("search-indexer", "indexer-limit", "rate-limiter"));
  const result = applyOperations(started, [{ op: "setOwnership", ownership }]);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}
const owners = (...ids: string[]) => ids.map((id) => ({ id, name: id.toUpperCase() }));
const empty: Ownership = { owners: [], roles: [], resources: [], grants: [], dependencies: [] };
/** The Watch API's cache read template, complete. */
const watchCache: StudioCommand[] = v2Modules.slice(0, 7);
/** The View counter's event counter, complete. */
const viewCounter: StudioCommand[] = v2Modules.slice(9, 14);

describe("module catalog records", () => {
  it("adds module-stub and keeps youtube-core pinned", async () => {
    const { generationPresets } = await import("./generation-catalog.ts");
    expect(generationTemplates["module-stub"].ref).toMatchObject({
      id: "module-stub",
      version: "0.1.0",
    });
    expect(generationPresets.youtube.ref.sha256).toBe(
      "d4c66f03133f8f27de09e94b879b5f731dba42c988ef6dddb04a91da25718ad5",
    );
    // Pinned to its six policies (V3-06): a policy added later never changes it.
    const { generationPolicies } = await import("./generation-catalog.ts");
    expect(generationPresets.youtube.definition.policies.map((ref) => ref.id)).toEqual([
      "owned-multipart-policy",
      "asset-lifecycle-policy",
      "video-hls-policy",
      "positive-cache-policy",
      "event-counter-policy",
      "public-video-policy",
    ]);
    // V3-07 added the favorites policy and QL04 the idempotency policy; youtube-core still names
    // the six above.
    expect(Object.keys(generationPolicies)).toHaveLength(8);
    // Every record v2 saved is still the catalog's, byte for byte.
    const saved = designGeneration(v2());
    expect(saved?.runtime).toEqual(generationRuntime.ref);
    for (const selection of saved?.selections ?? [])
      expect(selection.template).toEqual(
        generationTemplates[selection.binding.kind as keyof typeof generationTemplates].ref,
      );
  });

  it("names each template's lead as its only component target", () => {
    expect(
      Object.fromEntries(
        Object.entries(generationCapabilities).map(([kind, item]) => [
          kind,
          kind === "module-stub" ? item.componentTargets.length : item.componentTargets,
        ]),
      ),
    ).toEqual({
      "owned-multipart": ["multipart-uploads"],
      "asset-lifecycle": ["lifecycle-writer"],
      "video-hls": ["video-encoder"],
      "positive-cache-read": ["cache-reader"],
      "event-counter": ["event-counter"],
      "search-projection": ["index-writer"],
      "search-query": ["search-query"],
      "browser-session": ["browser-session"],
      "verified-identity": ["auth-guard"],
      favorites: ["favorites"],
      "rate-limiter": ["rate-limiter"],
      "scheduled-task": ["scheduled-task"],
      "webhook-receiver": ["webhook-receiver"],
      "youtube-upload": ["custom"],
      "youtube-watch": ["custom"],
      "youtube-search": ["custom"],
      "module-stub": 22,
    });
    expect(generationCapabilities["module-stub"].role).toBeUndefined();
    expect(generationCapabilities["module-stub"].resources).toEqual([]);
    expect(generationCapabilities["module-stub"].settings).toEqual([]);
  });
});

describe("module commands", () => {
  it("upgrade a schema-2 design and declare every module in one batch", () => {
    const design = studioArchitectureExample("studio-tinyurl").design;
    expect(design.schemaVersion).toBe(2);
    const command: StudioCommand = { type: "addModule", host: "shorten", kind: "rate-limiter" };
    expect(buildStudioCommand(design, command).ops.map((item) => item.op)).toEqual([
      "upgradeDesign",
      "setStudio",
      "setOwnership",
      "setGeneration",
    ]);
    const next = run(design, command);
    expect(next.revision).toBe(design.revision + 1);
    expect(next.schemaVersion).toBe(3);
    const generation = designGeneration(next);
    expect(generation?.runtime).toEqual(generationRuntime.ref);
    expect(generation?.preset).toBeUndefined();
    // The new module and every older one get a declaration. The Redirect service's cache reader
    // already names its loader, so it leads a cache read; the loader is its part.
    const modules = next.architecture?.studio?.components ?? [];
    expect(modules.find((item) => item.id === "shorten-rate-limiter")?.name).toBe("Rate limiter");
    expect(generation?.selections.map((item) => item.id)).toEqual(
      modules.map((item) => item.id).filter((id) => id !== "redirect-data"),
    );
    expect(
      generation?.selections.filter((item) => item.binding.kind !== "module-stub"),
    ).toMatchObject([{ id: "redirect-cache-reader", binding: { kind: "positive-cache-read" } }]);
    // Its links still hold the study's Service identity, which the command never overwrites.
    expect(moduleStatus(next, "redirect-cache-reader")).toMatchObject({
      status: "refused",
      reason:
        "The link from Redirect service to URL database uses Service identity, which its generated code can't use; 12 other saved values can't be used either.",
    });
    // A design whose modules make no template gets no ownership.
    const marketplace = studioArchitectureExample("studio-marketplace").design;
    const host = marketplace.architecture?.studio?.components?.[0]?.host ?? "";
    expect(
      buildStudioCommand(marketplace, { type: "addModule", host, kind: "custom" }).ops.map(
        (item) => item.op,
      ),
    ).toEqual(["upgradeDesign", "setStudio", "setGeneration"]);
  });

  it("refuse a kind the tile can't hold, in plain words, for the mouse and chat alike", () => {
    const design = v2Tiles();
    const encoder: StudioCommand = { type: "addModule", host: "watch", kind: "video-encoder" };
    expect(refusal(design, encoder)).toBe(
      "Video encoder can't go in Watch API; it goes in a worker.",
    );
    expect(() => buildSupportedAuthoringCommand(design, encoder, { templates: [] })).toThrow(
      "Video encoder can't go in Watch API",
    );
    expect(refusal(design, { type: "addModule", host: "identity", kind: "auth-guard" })).toBe(
      "Identity takes no modules.",
    );
    expect(refusal(design, { type: "addModule", host: "metadata-db", kind: "custom" })).toBe(
      "Metadata database takes no modules.",
    );
    expect(refusal(design, { type: "addModule", host: "nowhere", kind: "custom" })).toBe(
      'There is no tile "nowhere".',
    );
    const named = run(design, add("watch", "watch-details", "data-access"));
    expect(refusal(named, add("upload", "watch-details", "data-access"))).toBe(
      'The ID "watch-details" is already in use.',
    );
    const second = run(named, { type: "addModule", host: "watch", kind: "data-access" });
    expect(second.architecture?.studio?.components?.at(-1)).toMatchObject({
      id: "watch-data-access",
      name: "Data access",
    });
  });

  it("connect through the host's link, or add the lane rules' link, in one Undo step", () => {
    const base = runAll(v2Tiles(), [
      add("watch", "watch-details", "data-access"),
      add("upload", "upload-auth", "auth-guard"),
      add("view-counter", "counter-consumer", "event-consumer"),
    ]);
    const reused = run(base, connect("watch-details", "database", { tile: "metadata-db" }));
    expect(reused.revision).toBe(base.revision + 1);
    expect(reused.connections).toHaveLength(base.connections.length);
    expect(reused.architecture?.studio?.componentConnections?.at(-1)).toEqual({
      id: "watch-details-metadata-db",
      from: "watch-details",
      to: { kind: "element", id: "metadata-db", via: "watch-metadata" },
    });
    // No Upload API → Identity link yet: the guard adds the lane rules' one (a sync call).
    const added = run(reused, connect("upload-auth", "identity", { tile: "identity" }));
    expect(added.revision).toBe(reused.revision + 1);
    const call = added.connections.find(
      (item) => item.from.element === "upload" && item.to.element === "identity",
    );
    expect(call).toMatchObject({
      id: "upload-identity-2",
      kind: "calls",
      planned: { protocol: "HTTP", interaction: "Request / response", security: "Private network" },
    });
    // A consumer's link runs from the queue: Upload jobs → View counter, asynchronous.
    const consumed = run(added, connect("counter-consumer", "channel", { tile: "upload-queue" }));
    const delivery = consumed.connections.find(
      (item) => item.from.element === "upload-queue" && item.to.element === "view-counter",
    );
    expect(delivery?.planned.interaction).toBe("Asynchronous");
    expect(
      consumed.architecture?.studio?.connections.find((item) => item.connection === delivery?.id)
        ?.settings.channelUse,
    ).toBe("consume");
  });

  it("refuse a connection the slot or the lane rules don't allow", () => {
    const base = runAll(v2Tiles(), [
      add("watch", "watch-details", "data-access"),
      add("watch", "watch-cache-reader", "cache-reader"),
      add("watch", "watch-views", "event-publisher"),
      add("watch", "watch-redirect", "redirect-responder"),
      add("search-indexer", "indexer-call", "external-call"),
      connect("watch-details", "database", { tile: "metadata-db" }),
    ]);
    const cases: [StudioCommand, string][] = [
      [
        connect("watch-details", "database", { tile: "originals" }),
        "Details reader's database connects to a database, not Original videos.",
      ],
      [
        connect("watch-details", "database", { tile: "watch" }),
        "Details reader can't connect to its own tile.",
      ],
      [
        connect("watch-details", "index", { tile: "search-index" }),
        "Details reader has no index connection; a Data access connects its database, read, admission or workload.",
      ],
      [
        connect("watch-details", "database", { tile: "metadata-db" }),
        "Details reader already uses Metadata database.",
      ],
      [
        connect("watch-details", "database", { tile: "view-counts" }),
        "Details reader's database already uses Metadata database; disconnect it first.",
      ],
      [
        connect("watch-redirect", "target", { tile: "search" }),
        "Redirect responder has no target connection; a Redirect responder connects its workload.",
      ],
      [
        connect("watch-cache-reader", "loader", { module: "watch-views" }),
        "Details cache's loader must be a Data access in Watch API.",
      ],
      [
        connect("watch-cache-reader", "loader", { tile: "metadata-db" }),
        "Details cache's loader is a Data access in Watch API, not a tile.",
      ],
      [
        connect("watch-details", "database", { module: "watch-views" }),
        "Details reader's database connects to a tile, not to another module.",
      ],
      [
        connect("indexer-call", "target", { tile: "upload" }),
        "Upload API already leads to Search indexer; linking them would make a loop.",
      ],
    ];
    for (const [command, message] of cases) expect(refusal(base, command)).toBe(message);
  });

  it("disconnect a module link and keep the host's link; remove a module with its links", () => {
    const complete = runAll(v2Tiles(), watchCache);
    expect(selectionOf(complete, "watch-cache-reader")?.binding.kind).toBe("positive-cache-read");
    const link = complete.architecture?.studio?.componentConnections?.find(
      (item) => item.from === "watch-cache-reader" && item.to.kind === "component",
    );
    if (!link) throw new Error();
    const cut = run(complete, { type: "disconnectModule", link: link.id });
    expect(cut.revision).toBe(complete.revision + 1);
    expect(cut.connections).toEqual(complete.connections);
    expect(selectionOf(cut, "watch-cache-reader")?.binding.kind).toBe("module-stub");
    expect(moduleStatus(cut, "watch-cache-reader")).toMatchObject({
      status: "stub",
      reason: "Needs a Data access as its loader.",
      unconnected: ["loader", "workload"],
    });
    expect(refusal(cut, { type: "disconnectModule", link: link.id })).toBe(
      `There is no module link "${link.id}".`,
    );
    // Removing the loader's Data access takes the loader link with it.
    const removed = run(complete, { type: "removeModule", module: "watch-details" });
    expect(removed.architecture?.studio?.components?.map((item) => item.id)).not.toContain(
      "watch-details",
    );
    expect(
      removed.architecture?.studio?.componentConnections?.some(
        (item) => item.from === "watch-details" || item.to.id === "watch-details",
      ),
    ).toBe(false);
    expect(selectionOf(removed, "watch-cache-reader")?.binding.kind).toBe("module-stub");
    expect(designOwnership(removed)).toEqual(empty);
  });

  it("refuse removing a module a tile-level binding names", () => {
    expect(refusal(v2(), { type: "removeModule", module: "upload-auth" })).toBe(
      "Creator check guards Upload API's tile-level upload template; it can't be removed.",
    );
  });

  it("offer where a module's link may end, with the command or the reason", () => {
    const base = runAll(v2Tiles(), [
      add("watch", "watch-details", "data-access"),
      add("watch", "watch-cache-reader", "cache-reader"),
    ]);
    const options = moduleConnectOptions(base, "watch-cache-reader");
    expect(
      options.find((item) => "tile" in item.target && item.target.tile === "metadata-cache"),
    ).toEqual({
      target: { tile: "metadata-cache" },
      command: connect("watch-cache-reader", "cache", { tile: "metadata-cache" }),
    });
    expect(options.find((item) => "module" in item.target)).toEqual({
      target: { module: "watch-details" },
      command: connect("watch-cache-reader", "loader", { module: "watch-details" }),
    });
    expect(
      options.find((item) => "tile" in item.target && item.target.tile === "metadata-db"),
    ).toEqual({
      target: { tile: "metadata-db" },
      refusal:
        "Details cache can't use Metadata database; a Cache reader connects to a cache or an identity service.",
    });
    expect(
      moduleConnectOptions(base, "watch-details").find((item) => "module" in item.target),
    ).toEqual({
      target: { module: "watch-cache-reader" },
      refusal:
        "Details reader's read requires a complete callable Details cache: a connection to a cache.",
    });
  });
});

describe("module derivation", () => {
  const built = runAll(v2Tiles(), v2Modules);

  it("writes the values a template fixes and an initial value for each needed setting", () => {
    const fixed = (id: string) => settingsOf(built, id);
    expect(fixed("metadata-db")).toMatchObject({ engine: "postgresql", provider: "self-hosted" });
    expect(fixed("metadata-cache")).toMatchObject({
      engine: "redis-compatible",
      provider: "self-hosted",
      ttlSeconds: 3600,
    });
    expect(fixed("search-index")).toMatchObject({ engine: "opensearch", provider: "self-hosted" });
    expect(fixed("upload-queue")).toMatchObject({ mode: "work-queue", provider: "self-hosted" });
    for (const id of ["completion-events", "view-events", "publication-events"])
      expect(fixed(id)).toMatchObject({ mode: "topic", provider: "self-hosted" });
    expect(fixed("originals")).toMatchObject({ access: "private", provider: "self-hosted" });
    expect(fixed("transcoded")).toMatchObject({ access: "public", provider: "self-hosted" });
    expect(fixed("identity")).toMatchObject({ exposure: "public" });
    for (const id of ["watch", "search", "upload"])
      expect(fixed(id)).toMatchObject({
        exposure: "public",
        requestTimeoutMs: 1000,
        concurrencyLimit: 1000,
      });
    expect(fixed("transcoder")).toMatchObject({ concurrency: 1 });
    for (const id of ["completion-handler", "view-counter", "search-indexer"])
      expect(fixed(id)).toMatchObject({ concurrency: 4 });
    expect(fixed("upload-jobs")).toMatchObject({ outbox: "enabled" });
    expect(fixed("handler-publications")).toMatchObject({ outbox: "enabled" });
    expect(fixed("transcoder-done")).toMatchObject({ outbox: "disabled" });
    expect(fixed("watch-cache-reader")).toMatchObject({
      pattern: "cache-aside",
      stampede: "single-flight",
    });
    for (const id of ["watch-details", "counter-writer", "upload-state-writer", "handler-writer"])
      expect(fixed(id)).toMatchObject({ poolSize: 10, statementTimeoutMs: 2000 });
    // A stub reads nothing, and a tile no template binds keeps its own settings.
    expect(fixed("watch-counts")).toEqual({ kind: "data-access", readRouting: "primary" });
    expect(fixed("video-cdn")).toEqual(settingsOf(v2Tiles(), "video-cdn"));
  });

  it("reads the lifecycle's SQL settings from its Lifecycle writer", () => {
    const installed = {
      runtime: generationRuntime.ref,
      templates: [
        {
          ref: generationTemplates["asset-lifecycle"].ref,
          consumers: generationCapabilities["asset-lifecycle"].settings.map((rule) => ({
            input: rule.input,
            consumer: rule.consumer,
            outputPaths: ["src/features/application-bindings.ts"],
          })),
        },
      ],
    };
    const writer = ["architecture", "studio", "components"];
    const index = built.architecture?.studio?.components?.findIndex(
      (item) => item.id === "handler-writer",
    );
    const sql = resolveGeneration(built, installed).settings.filter(
      (item) => item.selection === "handler-writer" && item.input.startsWith("state."),
    );
    expect(
      sql
        .filter((item) => item.sourcePaths.length)
        .map((item) => [item.input, item.sourcePaths, item.value]),
    ).toEqual([
      ["state.provider", [settingsPath(built, "metadata-db", "provider")], "self-hosted"],
      ["state.engine", [settingsPath(built, "metadata-db", "engine")], "postgresql"],
      ["state.poolSize", [[...writer, index, "settings", "poolSize"]], 10],
      ["state.statementTimeoutMs", [[...writer, index, "settings", "statementTimeoutMs"]], 2000],
    ]);
    // Its page shows Pool size and Statement timeout, which its template runs; a stub's Data
    // access shows its own options as design settings.
    expect(
      normalSettingFields(built, installed, { component: "handler-writer" }).map(
        (item) => item.input,
      ),
    ).toEqual(["state.poolSize", "state.statementTimeoutMs"]);
    expect(
      normalSettingFields(built, installed, { component: "watch-counts" }).map((item) => [
        item.input,
        item.consumer,
      ]),
    ).toEqual([
      ["data-access.poolSize", "design.poolSize"],
      ["data-access.readRouting", "design.readRouting"],
      ["data-access.statementTimeoutMs", "design.statementTimeoutMs"],
    ]);
    // A Data access beside it on the same link stays a stub; the lead alone is the source.
    const beside = runAll(built, [
      add("completion-handler", "handler-extra", "data-access"),
      connect("handler-extra", "database", { tile: "metadata-db" }),
    ]);
    expect(moduleStatus(beside, "handler-writer")).toMatchObject({ status: "template" });
    expect(
      resolveGeneration(beside, installed)
        .settings.filter((item) => item.input === "state.poolSize")
        .find((item) => item.selection === "handler-writer")?.sourcePaths,
    ).toEqual([[...writer, index, "settings", "poolSize"]]);
  });

  it("gives the same result whatever order the modules were connected in", () => {
    const adds = v2Modules.filter((item) => item.type === "addModule");
    const links = v2Modules.filter((item) => item.type === "connectModule").reverse();
    const other = runAll(v2Tiles(), [
      ...adds,
      { type: "shareOwner", worker: "completion-handler", api: "upload" },
      ...links,
    ]);
    expect(designGeneration(other)?.selections).toEqual(designGeneration(built)?.selections);
    expect(byMembers(designOwnership(other))).toEqual(byMembers(designOwnership(built)));
  });

  it("cleans up the facts only module-level selections needed, and derives them again", () => {
    const link = built.architecture?.studio?.componentConnections?.find(
      (item) => item.from === "counter-writer",
    );
    if (!link) throw new Error();
    const cut = run(built, { type: "disconnectModule", link: link.id });
    expect(selectionOf(cut, "counter-sum")?.binding.kind).toBe("module-stub");
    expect(selectionOf(cut, "counter-writer")?.binding.kind).toBe("module-stub");
    const ownership = designOwnership(cut);
    expect(ownership.roles.map((item) => item.element)).not.toContain("view-counter");
    expect(ownership.resources.map((item) => item.element)).not.toContain("view-counts");
    expect(ownership.grants.map((item) => item.role)).not.toContain("view-counter");
    expect(ownership.dependencies.map((item) => item.connection)).not.toContain("counter-write");
    expect(ownership.owners.map((item) => item.id)).not.toContain("view-counter-owner");
    expect(moduleStatus(cut, "counter-sum")?.reason).toBe(
      "Needs a Data access connected to a database.",
    );
    expect(moduleStatus(cut, "counter-consumer")?.reason).toBe(
      "Waits for Receipt and increment, which needs a Data access connected to a database.",
    );
    const again = run(cut, connect("counter-writer", "database", { tile: "view-counts" }));
    expect(designGeneration(again)?.selections).toEqual(designGeneration(built)?.selections);
    expect(designOwnership(again)).toEqual(designOwnership(built));
  });

  it("keeps facts no module-level selection needed, and refuses a contradicting one", () => {
    const kept = withOwnership({ ...empty, owners: owners("ops") });
    expect(designOwnership(runAll(kept, viewCounter)).owners).toEqual([
      { id: "ops", name: "OPS" },
      { id: "view-counter-owner", name: "View counter" },
    ]);
    // A hand-made role joins its host's group: the counter's store takes that owner.
    const role = withOwnership({
      ...empty,
      owners: owners("counts"),
      roles: [{ element: "view-counter", owner: "counts", kind: "worker" }],
    });
    expect(designOwnership(runAll(role, viewCounter)).resources).toEqual([
      { element: "view-counts", authority: "counts", kind: "source" },
    ]);
    const cases: [Ownership, StudioCommand[], string][] = [
      [
        {
          ...empty,
          owners: owners("watchers"),
          roles: [{ element: "watch", owner: "watchers", kind: "worker" }],
        },
        watchCache,
        "Watch API is declared a worker role, but what it generates needs an API role.",
      ],
      [
        {
          ...empty,
          owners: owners("a", "b"),
          roles: [{ element: "watch", owner: "a", kind: "api" }],
          resources: [{ element: "metadata-cache", authority: "b", kind: "source" }],
        },
        watchCache,
        "Watch API would need two owners: A and B.",
      ],
      [
        {
          ...empty,
          owners: owners("watchers"),
          resources: [{ element: "metadata-cache", authority: "watchers", kind: "source" }],
        },
        watchCache,
        "Metadata cache is declared its own source of truth, but Details cache needs it as a copy of Metadata database.",
      ],
    ];
    for (const [ownership, commands, message] of cases) {
      const design = withOwnership(ownership);
      const last = commands.at(-1);
      if (!last) throw new Error();
      const before = runAll(design, commands.slice(0, -1));
      expect(refusal(before, last)).toBe(message);
    }
  });

  it("refuses two writers of one store that already have different owners", () => {
    const design = withOwnership({
      ...empty,
      owners: owners("video", "lifecycle"),
      roles: [
        { element: "upload", owner: "video", kind: "api" },
        { element: "completion-handler", owner: "lifecycle", kind: "worker" },
      ],
    });
    // Both templates complete in the same command: the Creator check's connection, last, which
    // completes the Upload API's sign-in and its multipart at once (a sign-in already derived
    // would replace the hand-declared Upload API role by key, MA05's clean-up).
    const legacyCommands = v2Modules.filter((command) => command.type !== "shareOwner");
    const commands = [
      ...legacyCommands.slice(35, 40),
      ...legacyCommands.slice(16, 20),
      ...legacyCommands.slice(21, 25),
      ...legacyCommands.slice(20, 21),
    ];
    const last = commands.at(-1);
    if (!last) throw new Error();
    expect(refusal(runAll(design, commands.slice(0, -1)), last)).toBe(
      "Metadata database has multiple writers. Under Database ownership, choose the API that owns the worker’s data (shareOwner) before connecting it.",
    );
  });

  it("keeps an old value it may not overwrite and reports the module Refused", () => {
    const mysql = run(v2Tiles(), {
      type: "edit",
      element: "view-counts",
      settings: { kind: "database", engine: "mysql", provider: "unspecified" },
    });
    const done = runAll(mysql, viewCounter);
    expect(settingsOf(done, "view-counts")).toMatchObject({
      engine: "mysql",
      provider: "self-hosted",
    });
    expect(selectionOf(done, "counter-sum")?.binding.kind).toBe("event-counter");
    for (const id of ["counter-sum", "counter-consumer", "counter-writer"])
      expect(moduleStatus(done, id)).toMatchObject({
        status: "refused",
        template: "event-counter",
        reason: "View counts' engine is mysql, which its generated code can't use.",
      });
  });

  it("keeps a search index a stub until a publisher's outbox feeds it", () => {
    const design = runAll(v2Tiles(), [
      ...v2Modules.slice(14, 16),
      ...v2Modules.filter((command) => command.type !== "shareOwner").slice(42),
    ]);
    expect(moduleStatus(design, "indexer-writer")).toMatchObject({
      status: "stub",
      reason: "Needs an Event publisher with an outbox feeding Publication events.",
    });
    expect(moduleStatus(design, "search-query")).toMatchObject({
      status: "stub",
      reason: "Needs an Index writer connected to Search index.",
    });
    expect(moduleStatus(design, "watch-views")).toBeUndefined();
  });

  it("re-derives when a tile or link goes; a tile-level store still can't go", () => {
    const unlinked = run(built, { type: "removeLink", link: "search-read" });
    expect(selectionOf(unlinked, "search-query")?.binding.kind).toBe("module-stub");
    expect(designOwnership(unlinked).roles.map((item) => item.element)).not.toContain("search");
    expect(designOwnership(unlinked).dependencies.map((item) => item.connection)).not.toContain(
      "search-read",
    );
    const removed = run(built, { type: "removeTile", tile: "view-counts" });
    expect(selectionOf(removed, "counter-sum")?.binding.kind).toBe("module-stub");
    expect(designOwnership(removed).resources.map((item) => item.element)).not.toContain(
      "view-counts",
    );
    // The frozen v2 binds its stores at tile level: removing one is still refused.
    const frozen = v2();
    const batch = buildStudioCommand(frozen, { type: "removeLink", link: "upload-state" });
    expect(applyOperations(frozen, batch.ops).ok).toBe(false);
  });

  it("refuses the older removal commands in normal authoring once modules generate", () => {
    // They never derive, so they would leave a stale template: chat is pointed at removeModule
    // and disconnectModule, which the mouse sends. A design with no module-level selections (a
    // study) keeps them.
    const supported = (design: DesignDocument, command: StudioCommand) => {
      try {
        buildSupportedAuthoringCommand(design, command, { templates: [] });
        return "accepted";
      } catch (error) {
        return (error as Error).message;
      }
    };
    expect(supported(built, { type: "removeComponent", components: ["counter-writer"] })).toBe(
      "Remove a module with removeModule; its tile's generation is derived again in the same step.",
    );
    expect(
      supported(built, { type: "disconnectComponent", links: ["counter-writer-view-counts"] }),
    ).toBe(
      "Disconnect a module with disconnectModule; its tile's generation is derived again in the same step.",
    );
    expect(supported(built, { type: "removeModule", module: "counter-writer" })).toBe("accepted");
    const study = studioArchitectureExample("studio-tinyurl").design;
    expect(supported(study, { type: "removeComponent", components: ["redirect-responder"] })).toBe(
      "accepted",
    );
  });
});

describe("module refusals", () => {
  const tiles = v2Tiles();
  const refused = (commands: StudioCommand[]) => {
    const last = commands.at(-1);
    if (!last) throw new Error();
    return refusal(runAll(tiles, commands.slice(0, -1)), last);
  };

  it("a part with two candidates", () => {
    expect(
      refused([
        add("upload", "upload-multipart", "multipart-uploads"),
        add("upload", "upload-state-writer", "data-access"),
        add("upload", "upload-state-2", "data-access"),
        connect("upload-state-writer", "database", { tile: "metadata-db" }),
        connect("upload-state-2", "database", { tile: "metadata-db" }),
      ]),
    ).toBe("Upload API has two Data access modules on databases; Multipart uploads needs one.");
  });

  it("a part that already serves another template", () => {
    expect(
      refused([
        add("completion-handler", "handler-writer", "lifecycle-writer"),
        add("completion-handler", "handler-consumer", "event-consumer"),
        add("completion-handler", "handler-data", "data-access"),
        connect("handler-consumer", "channel", { tile: "completion-events" }),
        connect("handler-data", "database", { tile: "metadata-db" }),
        add("completion-handler", "handler-count", "event-counter"),
      ]),
    ).toBe(
      "Processing consumer already serves Lifecycle writer; Event counter needs its own Event consumer.",
    );
  });

  it("two templates of one kind in a tile, or one both ways", () => {
    expect(
      refused([
        ...watchCache,
        connect("watch-counts", "database", { tile: "view-counts" }),
        add("watch", "watch-cache-2", "cache-reader"),
        connect("watch-cache-2", "cache", { tile: "metadata-cache" }),
        connect("watch-cache-2", "loader", { module: "watch-counts" }),
      ]),
    ).toBe(
      "Watch API can hold one cache read template; Details cache and Cache reader would each make one.",
    );
    const tileLevel = run(tiles, add("watch", "watch-details", "data-access"));
    const selected = applyOperations(tileLevel, [
      {
        op: "setGeneration",
        generation: {
          version: 1,
          runtime: generationRuntime.ref,
          selections: [
            {
              id: "ready-reader",
              target: { kind: "element", element: "watch" },
              template: generationTemplates["positive-cache-read"].ref,
              binding: {
                kind: "positive-cache-read",
                source: { resource: "metadata-db", connection: "watch-metadata" },
                cache: { resource: "metadata-cache", connection: "watch-cache" },
              },
            },
          ],
        },
      },
    ]);
    if (!selected.ok) throw new Error(JSON.stringify(selected.errors));
    const commands = watchCache.filter(
      (item) => !(item.type === "addModule" && item.id === "watch-details"),
    );
    const last = commands.at(-1);
    if (!last) throw new Error();
    expect(refusal(runAll(selected.design, commands.slice(0, -1)), last)).toBe(
      "Watch API already generates a cache read template as a tile; Details cache can't make another.",
    );
  });

  it("a packager and a thumbnailer on different storage", () => {
    expect(
      refused([
        add("transcoder", "transcoder-encoder", "video-encoder"),
        add("transcoder", "transcoder-packager", "video-packager"),
        add("transcoder", "transcoder-thumbnails", "video-thumbnailer"),
        connect("transcoder-packager", "outputs", { tile: "transcoded" }),
        connect("transcoder-thumbnails", "outputs", { tile: "originals" }),
      ]),
    ).toBe("Packager and Thumbnailer write different storage; Segmenter and encoder needs one.");
  });
});

describe("the Auth guard's sign-in (V3-06, v3 contract section 2)", () => {
  /** The composition's support for the sign-in, as the executing registry installs it. */
  const installed = {
    runtime: generationRuntime.ref,
    templates: [
      {
        ref: generationTemplates["verified-identity"].ref,
        consumers: [
          { input: "binding", consumer: "verified-identity" },
          ...generationCapabilities["verified-identity"].settings.map((rule) => ({
            input: rule.input,
            consumer: rule.consumer,
          })),
        ].map((item) => ({ ...item, outputPaths: ["src/features/application-bindings.ts"] })),
      },
    ],
  };
  const guarded = () =>
    runAll(v2Tiles(), [
      add("upload", "upload-auth", "auth-guard"),
      connect("upload-auth", "identity", { tile: "identity" }),
    ]);
  const guard = (design: DesignDocument) =>
    design.architecture?.studio?.components?.find((item) => item.id === "upload-auth");
  const withSignIn = (design: DesignDocument, value: "required" | "optional") =>
    buildSupportedAuthoringCommand(
      design,
      {
        type: "editComponent",
        component: "upload-auth",
        settings: { kind: "auth-guard", credential: "jwt", signIn: value },
      },
      installed,
    );
  const applied = (design: DesignDocument, batch: { ops: OperationInput[] }) => {
    const result = applyOperations(design, batch.ops);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.design;
  };

  it("leads its sign-in once connected to an Identity, with Sign-in Required at first", () => {
    const design = guarded();
    expect(selectionOf(design, "upload-auth")).toMatchObject({
      target: { kind: "component", component: "upload-auth", host: "upload" },
      template: generationTemplates["verified-identity"].ref,
      binding: {
        kind: "verified-identity",
        identity: { element: "identity", guard: "upload-auth" },
      },
    });
    expect(guard(design)?.settings).toEqual({
      kind: "auth-guard",
      credential: "jwt",
      signIn: "required",
    });
    // The Identity runs as Keycloak: public, with an API role of its own; the guard's tile too.
    expect(settingsOf(design, "identity")?.exposure).toBe("public");
    const roles = designOwnership(design).roles.map((item) => [item.element, item.kind]);
    expect(roles).toEqual(
      expect.arrayContaining([
        ["upload", "api"],
        ["identity", "api"],
      ]),
    );
    expect(moduleStatus(design, "upload-auth")).toMatchObject({
      status: "template",
      template: "verified-identity",
    });
    const resolved = resolveGeneration(design, installed);
    expect(resolved.findings).toEqual([]);
    const row = resolved.model?.selections.find((item) => item.id === "upload-auth");
    expect(row?.inputs).toEqual({ "guard.signIn": "required", "guard.credential": "jwt" });
    expect(row?.identity).toMatchObject({ element: "identity", guard: "upload-auth" });
  });

  it("shows Sign-in on the module page, Required or Optional; absent reads as Required", () => {
    const design = guarded();
    const index = design.architecture?.studio?.components?.findIndex(
      (item) => item.id === "upload-auth",
    );
    expect(
      normalSettingFields(design, installed, { component: "upload-auth" }).map((item) => [
        item.input,
        item.value,
        item.supported,
        item.sourcePaths,
      ]),
    ).toEqual([
      [
        "guard.signIn",
        "required",
        { values: ["required", "optional"] },
        [["architecture", "studio", "components", index, "settings", "signIn"]],
      ],
    ]);
    // Credential stays fixed at JWT and is never a control.
    expect(
      resolveGeneration(design, installed).settings.find(
        (item) => item.input === "guard.credential",
      ),
    ).toMatchObject({ status: "fixed", value: "jwt", normalControl: false });
    // An older guard saved with no Sign-in reads as Required.
    const older = structuredClone(design);
    const settings = guard(older)?.settings;
    if (settings?.kind === "auth-guard") delete settings.signIn;
    expect(
      resolveGeneration(older, installed).settings.find((item) => item.input === "guard.signIn"),
    ).toMatchObject({ value: "required", origin: "descriptor-default", status: "supported" });
    // An unsupported credential is refused with the reason, and kept.
    const session = structuredClone(design);
    const kept = guard(session)?.settings;
    if (kept?.kind === "auth-guard") kept.credential = "session";
    expect(
      resolveGeneration(session, installed).findings.map((item) => [item.code, item.message]),
    ).toContainEqual([
      "NEEDS_TEMPLATE",
      'Unsupported guard.credential=session; supported values are {"values":["jwt"]}. Source is preserved.',
    ]);
  });

  it("saves Optional by mouse and chat alike, and Multipart uploads beside it waits for Required", () => {
    const upload = runAll(guarded(), v2Modules.slice(17, 20).concat(v2Modules.slice(21, 25)));
    expect(moduleStatus(upload, "upload-multipart")).toMatchObject({
      status: "template",
      template: "owned-multipart",
    });
    expect(selectionOf(upload, "upload-multipart")?.binding).toMatchObject({
      identity: { element: "identity", guard: "upload-auth" },
    });
    // The guard isn't one of the multipart's parts: it leads its own selection.
    expect(
      planModules(upload)
        .leads.find((item) => item.lead.id === "upload-multipart")
        ?.parts.map((item) => item.id),
    ).toEqual(["upload-state-writer", "upload-jobs"]);
    const batch = withSignIn(upload, "optional");
    // One Undo step: the setting, then the derived generation.
    expect(batch.ops.map((op) => op.op)).toEqual(["setStudio", "setOwnership", "setGeneration"]);
    const optional = applied(upload, batch);
    expect(guard(optional)?.settings).toMatchObject({ signIn: "optional" });
    expect(selectionOf(optional, "upload-auth")?.binding.kind).toBe("verified-identity");
    expect(moduleStatus(optional, "upload-multipart")).toMatchObject({
      status: "stub",
      reason: "Needs an Auth guard set to Required in Upload API.",
    });
    expect(
      resolveGeneration(optional, installed).model?.selections.find(
        (item) => item.id === "upload-auth",
      )?.inputs["guard.signIn"],
    ).toBe("optional");
    // Required again: Multipart uploads is a template again.
    const back = applied(optional, withSignIn(optional, "required"));
    expect(moduleStatus(back, "upload-multipart")).toMatchObject({ status: "template" });
    // A value no control offers is refused.
    expect(() =>
      buildSupportedAuthoringCommand(
        upload,
        {
          type: "editComponent",
          component: "upload-auth",
          settings: { kind: "auth-guard", credential: "session", signIn: "required" },
        },
        installed,
      ),
    ).toThrow("credential has no installed, useful editable consumer");
  });

  it("stays a stub where it can't verify, and two in one tile are refused", () => {
    const design = runAll(v2Tiles(), [
      add("upload", "upload-auth", "auth-guard"),
      add("upload", "upload-multipart", "multipart-uploads"),
      add("transcoder", "worker-guard", "auth-guard"),
    ]);
    const reasons = Object.fromEntries(
      moduleStatuses(design).map((item) => [item.module, [item.status, item.reason]]),
    );
    expect(reasons).toEqual({
      "upload-auth": ["stub", "Needs a connection to an identity service."],
      "upload-multipart": ["stub", "Needs a connection to object storage."],
      "worker-guard": ["stub", "Needs to be in a service or an upload service."],
    });
    // Connected to everything but its guard, Multipart uploads names what it waits for.
    const waiting = runAll(design, [...v2Modules.slice(18, 20), ...v2Modules.slice(21, 25)]);
    expect(moduleStatus(waiting, "upload-multipart")).toMatchObject({
      status: "stub",
      reason: "Needs an Auth guard set to Required in Upload API.",
    });
    const connected = run(waiting, connect("upload-auth", "identity", { tile: "identity" }));
    expect(moduleStatus(connected, "upload-multipart")).toMatchObject({ status: "template" });
    const two = run(connected, add("upload", "second-check", "auth-guard"));
    expect(refusal(two, connect("second-check", "identity", { tile: "identity" }))).toBe(
      "Upload API can hold one sign-in template; Creator check and Auth guard would each make one.",
    );
  });

  it("verifies optional sign-in on v2's Watch API, its fifth link", () => {
    const design = runAll(v2Tiles(), [add("watch", "watch-viewer", "auth-guard")]);
    const before = design.connections.filter((item) => item.from.element === "watch").length;
    expect(before).toBe(4);
    const connected = run(design, connect("watch-viewer", "identity", { tile: "identity" }));
    expect(connected.connections.filter((item) => item.from.element === "watch")).toHaveLength(5);
    const optional = applied(
      connected,
      buildSupportedAuthoringCommand(
        connected,
        {
          type: "editComponent",
          component: "watch-viewer",
          settings: { kind: "auth-guard", credential: "jwt", signIn: "optional" },
        },
        installed,
      ),
    );
    expect(selectionOf(optional, "watch-viewer")?.binding).toEqual({
      kind: "verified-identity",
      identity: { element: "identity", guard: "watch-viewer" },
    });
    expect(
      optional.architecture?.studio?.components?.find((item) => item.id === "watch-viewer")
        ?.settings,
    ).toMatchObject({ signIn: "optional" });
    // A sixth link is refused.
    expect(
      refusal(optional, {
        type: "addTile",
        from: { tile: "watch" },
        side: "after",
        tile: { id: "watch-more", name: "More", kind: "database" },
        linkId: "watch-to-more",
      }),
    ).toBe("Watch API already has 5 links; the most is 5.");
  });
});

describe("Favorites (V3-07, v3 contract section 3)", () => {
  /** The composition's support for the sign-in and Favorites, as the executing registry installs
   * them. */
  const installed = {
    runtime: generationRuntime.ref,
    templates: (["verified-identity", "favorites", "module-stub"] as const).map((kind) => ({
      ref: generationTemplates[kind].ref,
      consumers: [
        { input: "binding", consumer: kind },
        ...generationTemplates[kind].definition.policies.map((ref) => ({
          input: `policy.${ref.id}`,
          consumer: kind,
        })),
        ...generationCapabilities[kind].settings.map((rule) => ({
          input: rule.input,
          consumer: rule.consumer,
        })),
      ].map((item) => ({ ...item, outputPaths: ["src/features/application-bindings.ts"] })),
    })),
  };
  const tiles = () => runAll(emptyDesign(), favoritesStackTileCommands);
  /** The stack's modules up to (not including) command `n`. */
  const upTo = (n: number) => runAll(tiles(), favoritesStackModuleCommands.slice(0, n));
  const reason = (design: DesignDocument, module: string) => {
    const status = moduleStatus(design, module);
    return [status?.status, status?.reason ?? status?.template];
  };
  const applied = (design: DesignDocument, batch: { ops: OperationInput[] }) => {
    const result = applyOperations(design, batch.ops);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.design;
  };
  const signIn = (design: DesignDocument, value: "required" | "optional") =>
    buildSupportedAuthoringCommand(
      design,
      {
        type: "editComponent",
        component: "account-check",
        settings: { kind: "auth-guard", credential: "jwt", signIn: value },
      },
      installed,
    );

  it("is a generic Template in a Service's menu, with its own policy of bounds", () => {
    expect(planModules(tiles()).leads).toEqual([]);
    expect(generationTemplates.favorites.definition.policies).toEqual([
      generationPolicies.favorites.ref,
    ]);
    expect(generationPolicies.favorites.definition).toEqual({
      account: { source: "verified-principal-subject", maxCharacters: 255 },
      item: { minCharacters: 1, maxCharacters: 200, characters: "A-Za-z0-9._:-" },
      perAccount: 1000,
      pageSize: 50,
      order: "newest-first",
      add: "idempotent-eligible-only",
    });
    expect(generationCapabilities.favorites).toMatchObject({
      role: "api",
      hosts: ["service"],
      componentTargets: ["favorites"],
      resources: [
        { field: "state", kind: "database", access: "read-write", pool: "fixed" },
        { field: "items", kind: "database", access: "read", optional: true },
      ],
    });
  });

  it("leads its template beside a Required guard; its items Data access is a part", () => {
    const design = favoritesStackDesign(false);
    expect(selectionOf(design, "favorite-items")).toEqual({
      id: "favorite-items",
      target: { kind: "component", component: "favorite-items", host: "account-api" },
      template: generationTemplates.favorites.ref,
      binding: {
        kind: "favorites",
        state: { resource: "favorites", connection: "account-api-favorites" },
        identity: { element: "sign-in", guard: "account-check" },
        items: { resource: "catalog", connection: "account-api-catalog" },
      },
    });
    expect(
      Object.fromEntries(
        moduleStatuses(design).map((item) => [item.module, reason(design, item.module)]),
      ),
    ).toEqual({
      "account-check": ["template", "verified-identity"],
      "favorite-items": ["template", "favorites"],
      "item-reader": ["template", "favorites"],
      "catalog-writer": ["stub", "Favorite items doesn't use it."],
    });
    // Its own database is written; the items database only read, and the tile owns both.
    expect(designOwnership(design).grants).toEqual([
      { role: "account-api", resource: "favorites", access: "read-write" },
      { role: "account-api", resource: "catalog", access: "read" },
    ]);
    // The values its template needs: the tile's limits, the items Data access's SQL settings.
    expect(settingsOf(design, "account-api")).toMatchObject({
      requestTimeoutMs: 1000,
      concurrencyLimit: 1000,
      exposure: "public",
    });
    expect(settingsOf(design, "item-reader")).toMatchObject({
      poolSize: 10,
      statementTimeoutMs: 2000,
    });
    expect(settingsOf(design, "favorite-items")).toEqual({ kind: "favorites" });
    const resolved = resolveGeneration(design, installed);
    expect(resolved.findings).toEqual([]);
    const row = resolved.model?.selections.find((item) => item.id === "favorite-items");
    expect(row?.policies.map((item) => item.ref)).toEqual([generationPolicies.favorites.ref]);
    expect(row?.inputs).toMatchObject({
      "state.poolSize": 10,
      "state.statementTimeoutMs": 2000,
      "items.poolSize": 10,
      "items.statementTimeoutMs": 2000,
      "host.requestTimeoutMs": 1000,
    });
    expect(row?.resources.map((item) => [item.field, item.element, item.access])).toEqual([
      ["state", "favorites", "read-write"],
      ["items", "catalog", "read"],
    ]);
    // Favorites' own page has no control: its pool is fixed and its bounds are the policy's.
    const fields = (target: { element: string } | { component: string }) =>
      normalSettingFields(design, installed, target).map((item) => item.input);
    expect(fields({ component: "favorite-items" })).toEqual([]);
    expect(
      resolved.settings.find(
        (item) => item.selection === "favorite-items" && item.input === "state.poolSize",
      ),
    ).toMatchObject({ origin: "descriptor-default", status: "fixed", normalControl: false });
    expect(fields({ component: "item-reader" })).toEqual([
      "items.poolSize",
      "items.statementTimeoutMs",
    ]);
    // The tile's limits its template runs, then its optional design settings.
    expect(fields({ element: "account-api" })).toEqual([
      "host.requestTimeoutMs",
      "host.concurrencyLimit",
      "service.minReplicas",
      "service.maxReplicas",
      "service.autoscaleOn",
    ]);
  });

  it("stays a Stub with a plain reason until it has a database and a Required guard", () => {
    // Added alone, then given its database, then its guard.
    expect(reason(upTo(2), "favorite-items")).toEqual([
      "stub",
      "Needs a connection to a database.",
    ]);
    const stated = run(upTo(4), connect("favorite-items", "state", { tile: "favorites" }));
    expect(reason(stated, "favorite-items")).toEqual([
      "stub",
      "Needs an Auth guard set to Required in Account API.",
    ]);
    const guarded = run(stated, connect("account-check", "identity", { tile: "sign-in" }));
    expect(reason(guarded, "favorite-items")).toEqual(["template", "favorites"]);
    // No items: still a Template, with no items in its binding.
    expect(selectionOf(guarded, "favorite-items")?.binding).toEqual({
      kind: "favorites",
      state: { resource: "favorites", connection: "account-api-favorites" },
      identity: { element: "sign-in", guard: "account-check" },
    });
    // Items on a Data access with no database: a Stub naming it.
    const unread = run(guarded, connect("favorite-items", "items", { module: "item-reader" }));
    expect(reason(unread, "favorite-items")).toEqual([
      "stub",
      "Needs Item reader, its items, connected to a database.",
    ]);
    // Optional sign-in, by the module page's command (chat sends the same): a Stub again, then
    // a Template when Required again.
    const design = favoritesStackDesign(false);
    const optional = applied(design, signIn(design, "optional"));
    expect(reason(optional, "favorite-items")).toEqual([
      "stub",
      "Needs an Auth guard set to Required in Account API.",
    ]);
    expect(selectionOf(optional, "favorite-items")?.binding.kind).toBe("module-stub");
    expect(reason(applied(optional, signIn(optional, "required")), "favorite-items")).toEqual([
      "template",
      "favorites",
    ]);
    // The menu offers it only in a Service.
    expect(moduleKinds(v2Tiles(), "watch")).toContain("favorites");
    expect(moduleKinds(v2Tiles(), "transcoder")).not.toContain("favorites");
    expect(refusal(v2Tiles(), add("transcoder", "worker-favorites", "favorites"))).toBe(
      "Favorites can't go in Transcoder; it goes in a service.",
    );
  });

  it("refuses in plain words: items must be a Data access, one template serves a part, one Favorites a tile", () => {
    const design = favoritesStackDesign(false);
    expect(refusal(design, connect("favorite-items", "items", { module: "account-check" }))).toBe(
      "Favorite items' items must be a Data access in Account API.",
    );
    // The row-to-row ends: only a Data access row of its tile takes its items.
    const ends = moduleConnectOptions(design, "favorite-items").filter(
      (item) => "module" in item.target,
    );
    expect(
      ends.map((item) => [
        "module" in item.target ? item.target.module : "",
        "command" in item ? item.command.slot : item.refusal,
      ]),
    ).toEqual([
      ["account-check", "Favorite items' items must be a Data access."],
      ["item-reader", "Favorite items' items already come from Item reader; disconnect it first."],
      [
        "catalog-writer",
        "Favorite items' items already come from Item reader; disconnect it first.",
      ],
    ]);
    const open = moduleConnectOptions(
      runAll(tiles(), favoritesStackModuleCommands.slice(0, 4)),
      "favorite-items",
    ).filter((item) => "module" in item.target);
    expect(open.map((item) => ("command" in item ? item.command : item.refusal))).toEqual([
      "Favorite items' items must be a Data access.",
      {
        type: "connectModule",
        module: "favorite-items",
        slot: "items",
        target: { module: "item-reader" },
      },
      {
        type: "connectModule",
        module: "favorite-items",
        slot: "items",
        target: { module: "catalog-writer" },
      },
    ]);
    // A Cache reader's loader can't share the items Data access.
    const shared = runAll(design, [
      {
        type: "addTile",
        from: { tile: "account-api" },
        side: "after",
        tile: { id: "hot", name: "Hot", kind: "cache" },
        linkId: "account-api-hot",
      },
      add("account-api", "reader-cache", "cache-reader"),
      connect("reader-cache", "cache", { tile: "hot" }),
    ]);
    expect(refusal(shared, connect("reader-cache", "loader", { module: "item-reader" }))).toBe(
      "Item reader already serves Favorite items; Cache reader needs its own Data access.",
    );
    // Two complete Favorites in one tile are refused as two templates of one kind.
    const two = runAll(design, [add("account-api", "more-favorites", "favorites")]);
    expect(refusal(two, connect("more-favorites", "state", { tile: "favorites" }))).toBe(
      "Account API can hold one favorites template; Favorite items and Favorites would each make one.",
    );
  });
});

describe("module status and older designs", () => {
  it("never writes: statuses, plans and blueprints leave the design as it was", () => {
    for (const design of [v2(), runAll(v2Tiles(), v2Modules)]) {
      const before = structuredClone(design);
      moduleStatuses(design);
      planModules(design);
      designBlueprintV3(design);
      expect(design).toEqual(before);
    }
  });

  it("reads the frozen v2 by its tile-level bindings", () => {
    const statuses = new Map(moduleStatuses(v2()).map((item) => [item.module, item]));
    expect(statuses.get("upload-auth")).toMatchObject({
      status: "template",
      template: "owned-multipart",
    });
    expect(statuses.get("watch-counts")).toMatchObject({
      status: "template",
      template: "youtube-watch",
    });
    expect(statuses.get("counter-sum")).toMatchObject({
      status: "custom",
      reason: "Munkee doesn't generate this; you write it.",
    });
  });

  it("explains each stub", () => {
    const design = runAll(v2Tiles(), [
      add("upload", "upload-multipart", "multipart-uploads"),
      add("upload", "upload-limit", "rate-limiter"),
      add("watch", "watch-views", "event-publisher"),
      add("watch", "watch-consumer", "event-consumer"),
      add("transcoder", "transcoder-cache", "cache-reader"),
    ]);
    const reasons = Object.fromEntries(
      moduleStatuses(design).map((item) => [
        item.module,
        [item.status, item.reason, item.unconnected],
      ]),
    );
    expect(reasons).toEqual({
      "upload-multipart": [
        "stub",
        "Needs a connection to object storage.",
        ["objects", "workload"],
      ],
      "upload-limit": ["stub", "Needs a connection to a cache.", ["store", "workload"]],
      // A part no lead beside it uses is a normal stub, never told to add a lead or move.
      "watch-views": [
        "stub",
        "No Generated module in Watch API uses it, so you write it.",
        ["channel", "outbox", "workload"],
      ],
      "watch-consumer": [
        "stub",
        "No Generated module in Watch API uses it, so you write it.",
        ["channel", "state", "workload"],
      ],
      "transcoder-cache": [
        "stub",
        "Needs to be in a service or a redirect service.",
        ["cache", "loader", "workload"],
      ],
    });
  });

  it("leaves tile-level selections and their facts alone in a mixed design", () => {
    const attached = buildGenerationPresetCommand(
      studioArchitectureExample("studio-tinyurl").design,
      { preset: "video" },
    );
    const base = applyOperations(studioArchitectureExample("studio-tinyurl").design, attached.ops);
    if (!base.ok) throw new Error(JSON.stringify(base.errors));
    const before = base.design;
    const next = run(before, { type: "addModule", host: "upload", kind: "rate-limiter" });
    const tileLevel = (design: DesignDocument) =>
      designGeneration(design)?.selections.filter((item) => item.target.kind === "element");
    expect(tileLevel(next)).toEqual(tileLevel(before));
    // Every fact the preset declared stays; the study's cache reader adds its own.
    const kept = designOwnership(before);
    const now = designOwnership(next);
    for (const key of Object.keys(kept) as (keyof Ownership)[])
      expect(now[key] as unknown[]).toEqual(expect.arrayContaining(kept[key] as unknown[]));
    // Modules the tile-level templates trace keep no declaration of their own.
    const own = new Set(
      designGeneration(next)
        ?.selections.filter((item) => item.target.kind === "component")
        .map((item) => item.id),
    );
    expect(own.has("upload-rate-limiter")).toBe(true);
    expect(own.has("upload-auth")).toBe(false);
    expect(moduleStatus(next, "upload-auth")).toMatchObject({ status: "template" });
  });

  it("keeps the frozen v2 resolving to its recorded normalized model", async () => {
    const { resolveGeneration } = await import("./generation-resolver.ts");
    const normalized = await import("./fixtures/youtube-v2-normalized.json", {
      with: { type: "json" },
    });
    const design = v2();
    const { model } = resolveGeneration(design);
    const expected = structuredClone(normalized.default);
    for (const selection of expected.selections) {
      // WD09 display metadata comes from source labels; the historical fixture stays frozen.
      for (const resource of selection.resources)
        Object.assign(resource, {
          name: design.elements.find((e) => e.id === resource.element)?.name ?? resource.element,
        });
      if (selection.binding.kind === "event-counter")
        Object.assign(selection.inputs, { "receipt.deliveryHorizonSeconds": 604800 });
    }
    expect(JSON.parse(JSON.stringify(model))).toEqual({
      ...expected,
      productState: [],
      extensionApi: generationExtensionApi,
      capabilities: [],
    });
  });
});
