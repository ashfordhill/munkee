import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, designSchema, emptyDesign } from "./design.ts";
import { stubStackWithCacheRead } from "./fixtures/stub-stack.ts";
import { installedSupport } from "./installed-support.ts";
import { designBlueprint } from "./studio-blueprint.ts";
import {
  studioProductSettings,
  studioTileLabel,
  studioTileProducts,
} from "./studio-definitions.ts";
import { type StudioKind, studioProductNameLimit } from "./studio-model.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { studioLinkFanKinds } from "./studio-tiles.ts";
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
const tile = (id: string, kind: StudioKind, from: string): StudioCommand => ({
  type: "addTile",
  from: from === "download" || from === "upload" ? { lane: from } : { tile: from },
  side: "after",
  tile: { id, name: id, kind },
  linkId: `${from}-${id}`,
});

/** One tile of every kind the link fan offers, each where the lane rules allow it. */
function everyKind(): DesignDocument {
  const commands: StudioCommand[] = [
    { ...tile("api", "service", "download"), system: { name: "Every product" } } as StudioCommand,
    tile("gateway", "gateway", "download"),
    tile("identity", "identity", "download"),
    tile("uploads", "uploads", "upload"),
    tile("cdn", "cdn", "download"),
    tile("database", "database", "api"),
    tile("cache", "cache", "api"),
    tile("search", "search", "api"),
    tile("object-store", "object-store", "api"),
    tile("queue", "queue", "uploads"),
    tile("external-api", "external-api", "uploads"),
    tile("worker", "worker", "queue"),
  ];
  return commands.reduce(run, emptyDesign());
}
const named = (design: DesignDocument, element: string) =>
  normalSettingFields(design, installedSupport, { element })
    .filter((control) => control.named)
    .map((control) => control.sourcePaths[0]?.at(-1));

describe("product, engine and provider names", () => {
  it("are normal settings on every kind that names one, and take a typed name", () => {
    let design = everyKind();
    expect(new Set(design.architecture?.studio?.elements.map((row) => row.settings.kind))).toEqual(
      new Set(studioLinkFanKinds),
    );
    for (const kind of studioLinkFanKinds) {
      // A Host is a product setting only while execution is managed.
      const keys = (studioProductSettings[kind] ?? []).filter((key) => key !== "host");
      expect(named(design, kind), kind).toEqual(keys);
    }
    const typed: [string, string, string][] = [
      ["gateway", "provider", "HAProxy"],
      ["database", "engine", "CockroachDB"],
      ["database", "provider", "PlanetScale"],
      ["cache", "engine", "Valkey"],
      ["cache", "provider", "Aiven"],
      ["queue", "provider", "Apache Kafka"],
      ["object-store", "provider", "MinIO"],
      ["search", "engine", "Typesense"],
      ["search", "provider", "Typesense Cloud"],
      ["cdn", "provider", "Fastly"],
      ["external-api", "provider", "Twilio"],
      ["identity", "provider", "Okta"],
    ];
    for (const [element, key, name] of typed) design = edit(design, element, { [key]: name });
    for (const [element, key, name] of typed)
      expect(settingsOf(design, element)?.[key], `${element}.${key}`).toBe(name);
    // Saved, read back and served by the blueprint as typed.
    expect(designSchema.parse(JSON.parse(JSON.stringify(design)))).toEqual(design);
    const blueprint = designBlueprint(design);
    expect(blueprint.services.find((item) => item.id === "gateway")?.settings).toMatchObject({
      provider: "HAProxy",
    });
    expect(blueprint.resources.find((item) => item.id === "database")?.settings).toMatchObject({
      engine: "CockroachDB",
      provider: "PlanetScale",
    });
    expect(blueprint.externals.find((item) => item.id === "external-api")).toMatchObject({
      provider: "Twilio",
    });
  });

  it("keep the name as typed, apart from surrounding spaces, and match a listed one by its label", () => {
    const design = everyKind();
    expect(
      settingsOf(edit(design, "gateway", { provider: "  HAProxy 2.8 " }), "gateway"),
    ).toMatchObject({ provider: "HAProxy 2.8" });
    expect(settingsOf(edit(design, "gateway", { provider: "Envoy" }), "gateway")).toMatchObject({
      provider: "envoy",
    });
    expect(
      settingsOf(edit(design, "object-store", { provider: "amazon s3" }), "object-store"),
    ).toMatchObject({ provider: "aws-s3" });
    expect(() => edit(design, "gateway", { provider: "" })).toThrow();
    expect(() => edit(design, "gateway", { provider: "Ha\nProxy" })).toThrow();
    expect(() =>
      edit(design, "gateway", { provider: "x".repeat(studioProductNameLimit + 1) }),
    ).toThrow();
  });

  it("still pair listed engines and providers by the table, but a typed one goes with any", () => {
    const design = everyKind();
    expect(() => edit(design, "database", { engine: "mysql", provider: "neon" })).toThrow(
      "Provider neon is incompatible with database engine mysql.",
    );
    expect(
      settingsOf(edit(design, "database", { engine: "CockroachDB", provider: "neon" }), "database"),
    ).toMatchObject({ engine: "CockroachDB", provider: "neon" });
    expect(
      settingsOf(
        edit(design, "database", { engine: "mysql", provider: "PlanetScale" }),
        "database",
      ),
    ).toMatchObject({ engine: "mysql", provider: "PlanetScale" });
    // The provider control lists the engine's row, or every listed provider for a typed engine.
    const providers = (next: DesignDocument) =>
      normalSettingFields(next, installedSupport, { element: "database" }).find(
        (control) => control.sourcePaths[0]?.at(-1) === "provider",
      )?.supported;
    expect(providers(edit(design, "database", { engine: "mysql" }))).toEqual({
      values: ["unspecified", "self-hosted", "aws", "google-cloud", "external"],
    });
    expect(providers(edit(design, "database", { engine: "CockroachDB" }))).toMatchObject({
      values: expect.arrayContaining(["neon", "supabase", "cloudflare-d1", "aws"]),
    });
  });

  it("give an application a managed host, listed or typed", () => {
    let design = edit(everyKind(), "api", { execution: "managed", host: "unspecified" });
    expect(named(design, "api")).toEqual(["host"]);
    design = edit(design, "api", { host: "Fly.io" });
    expect(settingsOf(design, "api")).toMatchObject({ execution: "managed", host: "Fly.io" });
    const { host: _host, ...rest } = settingsOf(design, "api") ?? {};
    design = run(design, {
      type: "edit",
      element: "api",
      settings: { ...rest, execution: "docker" },
    } as StudioCommand);
    expect(settingsOf(design, "api")).not.toHaveProperty("host");
  });

  it("show on the tile the way a listed one does", () => {
    const design = everyKind();
    const label = (next: DesignDocument, element: string) =>
      studioTileLabel(
        next.architecture?.studio?.elements.find((row) => row.element === element)
          ?.settings as never,
      );
    expect(label(design, "gateway")).toBe("Gateway · Traefik");
    expect(label(edit(design, "gateway", { provider: "HAProxy" }), "gateway")).toBe(
      "Gateway · HAProxy",
    );
    expect(label(design, "database")).toBe("Database");
    expect(
      label(edit(design, "database", { engine: "postgresql", provider: "neon" }), "database"),
    ).toBe("Database · PostgreSQL · Neon");
    expect(label(edit(design, "database", { engine: "CockroachDB" }), "database")).toBe(
      "Database · CockroachDB",
    );
    expect(
      studioTileProducts(
        edit(design, "gateway", { provider: "HAProxy" }).architecture?.studio?.elements.find(
          (row) => row.element === "gateway",
        )?.settings as never,
      ),
    ).toEqual(["HAProxy"]);
    // Unspecified, External and Self-hosted name no product.
    expect(label(edit(design, "queue", { provider: "self-hosted" }), "queue")).toBe("Queue");
  });

  it("stay what a template consumes, where one does", () => {
    const design = stubStackWithCacheRead();
    // The cache reader's template runs a self-hosted Redis-compatible cache and a PostgreSQL
    // database: those are its decisions, not the designer's.
    for (const element of ["previews-cache", "previews-db"])
      expect(named(design, element), element).toEqual([]);
    expect(() => edit(design, "previews-cache", { provider: "Upstash" })).toThrow(
      "has no installed, useful editable consumer",
    );
    expect(() => edit(design, "previews-db", { engine: "mysql" })).toThrow(
      "has no installed, useful editable consumer",
    );
  });
});
