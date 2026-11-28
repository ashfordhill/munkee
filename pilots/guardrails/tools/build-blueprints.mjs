#!/usr/bin/env node
// Rebuilds the blueprints in this folder with Munkee's own code. Each design is drawn with the
// commands the Studio's mouse and chat send, projected with Munkee's blueprint functions and
// checked against Munkee's strict blueprint schemas, so the files are in the real format by
// construction, not by copying. Reads the Munkee repository; writes only:
//
//   sample/blueprint.json      the sample, as blueprint version 3
//   sample/blueprint-v2.json   the same drawing, as blueprint version 2
//   test/wide-blueprint.json   a wide design that gives every guardrail somewhere to apply
//
//   node --experimental-transform-types tools/build-blueprints.mjs [path-to-munkee]   (Node 24)
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const munkee = resolve(process.argv[2] ?? join(here, "../../../munkee"));
const spec = (file) => import(join(munkee, "studio/packages/spec/src", file));
const { emptyDesign } = await spec("design.ts");
const { applyOperations } = await spec("apply.ts");
const { buildStudioCommand } = await spec("studio-operations.ts");
const { createStudioComponentSettings } = await spec("studio-components.ts");
const { designBlueprint, designBlueprintSchema, designBlueprintV3, designBlueprintV3Schema } =
  await spec("studio-blueprint.ts");

// ---- Commands, in the Studio's own vocabulary -----------------------------------------------

const from = (start) => (start === "download" || start === "upload" ? { lane: start } : { tile: start });
const tile = (start, id, name, kind) => ({
  type: "addTile",
  from: from(start),
  side: "after",
  tile: { id, name, kind },
  linkId: `${start}-${id}`,
});
const link = (start, to) => ({ type: "linkTiles", from: from(start), to, linkId: `${start}-${to}` });
const module = (host, id, name, kind, description) => ({
  type: "addModule",
  host,
  id,
  name,
  kind,
  ...(description && { description }),
});
const connect = (id, slot, target) => ({ type: "connectModule", module: id, slot, target });
const access = (role, database, product) => ({ type: "setDatabaseAccess", role, database, product });
// Settings a designer chose, laid over whatever the tile or module holds at that point.
const setTile = (id, chosen) => (design) => ({
  type: "edit",
  element: id,
  settings: { ...design.architecture.studio.elements.find((item) => item.element === id).settings, ...chosen },
});
const setModule = (id, chosen) => (design) => ({
  type: "editComponent",
  component: id,
  settings: { ...design.architecture.studio.components.find((item) => item.id === id).settings, ...chosen },
});
const setLink = (id, settings) => ({ type: "editConnection", connection: id, settings });

/**
 * The same step with the older component commands, which keep a design at schema 2: Munkee serves
 * that as blueprint version 2, its default. Declared database access exists only in schema 3.
 */
function older(design, command) {
  if (command.type === "setDatabaseAccess") return [];
  if (command.type === "addModule") {
    const { type: _type, kind, ...component } = command;
    return [{ type: "createComponent", component: { ...component, settings: createStudioComponentSettings(kind) } }];
  }
  if (command.type !== "connectModule") return [command];
  const module = command.module;
  if ("module" in command.target)
    return [
      {
        type: "connectComponent",
        links: [{ link: { id: `${module}-${command.target.module}`, from: module, to: { kind: "component", id: command.target.module } } }],
      },
    ];
  // connectModule adds the service's own link when there is none; here that is a step of its own.
  const host = design.architecture.studio.components.find((item) => item.id === module).host;
  const target = command.target.tile;
  const ends = command.slot === "consume" ? [target, host] : [host, target];
  const existing = design.connections.find((item) => ends.includes(item.from.element) && ends.includes(item.to.element));
  const via = existing?.id ?? `${ends[0]}-${ends[1]}`;
  return [
    ...(existing ? [] : [link(ends[0], ends[1])]),
    { type: "connectComponent", links: [{ link: { id: `${module}-${target}`, from: module, to: { kind: "element", id: target, via } } }] },
  ];
}

function draw(commands, translate = (_design, command) => [command]) {
  let design = emptyDesign();
  for (const step of commands)
    for (const command of translate(design, typeof step === "function" ? step(design) : step)) {
      const batch = buildStudioCommand(design, command);
      const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
      if (!result.ok) throw new Error(`${JSON.stringify(command)}\n${JSON.stringify(result.errors, null, 2)}`);
      design = result.design;
    }
  return design;
}

function write(file, blueprint) {
  writeFileSync(join(here, "..", file), `${JSON.stringify(blueprint, null, 2)}\n`);
  const counts = new Map();
  for (const item of blueprint.findings) counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  console.log(
    `wrote ${file}: blueprint ${blueprint.blueprint}, ${blueprint.services.length} services, ` +
      `${blueprint.resources.length} resources, ${blueprint.externals.length} externals, ` +
      `${blueprint.connections.length} links, ${blueprint.componentLinks.length} module links; findings: ` +
      ([...counts].map(([code, count]) => `${count} ${code}`).join(", ") || "none"),
  );
}

// ---- The sample: two flows, four services ------------------------------------------------------

const sample = [
  { type: "addAction", lane: "download", name: "Read", system: { name: "Sample System" } },
  { type: "addAction", lane: "upload", name: "Write" },

  // The write flow: Service A changes Database A, announces it on Queue A and calls External A.
  tile("upload", "service-a", "Service A", "service"),
  tile("service-a", "identity-a", "Identity A", "identity"),
  tile("service-a", "database-a", "Database A", "database"),
  tile("service-a", "queue-a", "Queue A", "queue"),
  tile("service-a", "external-a", "External A", "external-api"),
  module("service-a", "guard-a", "Guard A", "auth-guard"),
  connect("guard-a", "identity", { tile: "identity-a" }),
  module("service-a", "store-a", "Store A", "data-access"),
  connect("store-a", "database", { tile: "database-a" }),
  access("service-a", "database-a", { tables: [{ name: "items", operations: ["SELECT", "INSERT", "UPDATE"] }], views: [] }),
  module("service-a", "publisher-a", "Publisher A", "event-publisher"),
  connect("publisher-a", "channel", { tile: "queue-a" }),
  connect("publisher-a", "outbox", { tile: "database-a" }),
  module("service-a", "caller-a", "Caller A", "external-call"),
  connect("caller-a", "target", { tile: "external-a" }),
  module("service-a", "rules-a", "Rules A", "custom", "Decides whether a change is allowed."),

  // Worker A consumes Queue A into Database B and runs a timer.
  tile("queue-a", "worker-a", "Worker A", "worker"),
  tile("worker-a", "database-b", "Database B", "database"),
  module("worker-a", "consumer-a", "Consumer A", "event-consumer"),
  connect("consumer-a", "channel", { tile: "queue-a" }),
  module("worker-a", "store-b", "Store B", "data-access"),
  connect("store-b", "database", { tile: "database-b" }),
  access("worker-a", "database-b", { tables: [{ name: "totals", operations: ["SELECT", "INSERT", "UPDATE"] }], views: [] }),
  module("worker-a", "task-a", "Task A", "scheduled-task"),
  connect("task-a", "state", { tile: "database-b" }),

  // The read flow: Service B reads Database A through Cache A, and Database B directly.
  tile("download", "service-b", "Service B", "service"),
  tile("service-b", "cache-a", "Cache A", "cache"),
  module("service-b", "reader-a", "Reader A", "cache-reader"),
  connect("reader-a", "cache", { tile: "cache-a" }),
  module("service-b", "loader-a", "Loader A", "data-access"),
  connect("loader-a", "database", { tile: "database-a" }),
  connect("reader-a", "loader", { module: "loader-a" }),
  module("service-b", "loader-b", "Loader B", "data-access"),
  connect("loader-b", "database", { tile: "database-b" }),
  access("service-b", "database-a", { tables: [], views: ["published_items"] }),
  access("service-b", "database-b", { tables: [], views: ["published_totals"] }),

  // What the designer chose. Everything left out stays unspecified in the blueprint.
  setTile("service-a", { exposure: "public", minReplicas: 2, maxReplicas: 4, requestTimeoutMs: 3000, concurrencyLimit: 200 }),
  setTile("service-b", { exposure: "public", requestTimeoutMs: 1000 }),
  setTile("worker-a", { concurrency: 8, maxReplicas: 3 }),
  setTile("database-a", { readReplicas: 1 }),
  setTile("cache-a", { ttlSeconds: 300 }),
  setTile("queue-a", { mode: "topic", retentionSeconds: 86400 }),
  setLink("service-a-external-a", { timeoutMs: 800, retry: { mode: "fixed", attempts: 2, delayMs: 200 } }),
  setModule("publisher-a", { outbox: "enabled" }),
  setModule("caller-a", { circuitBreaker: "enabled" }),
  setModule("consumer-a", { concurrency: 4, retryLimit: 5 }),
  setModule("store-a", { poolSize: 20, statementTimeoutMs: 1500 }),
  setModule("loader-a", { readRouting: "replica" }),
  setModule("reader-a", {
    freshness: "versioned",
    transport: "in-process",
    stampede: "single-flight",
    l2TtlSeconds: 300,
    negativeTtlSeconds: 30,
  }),
  setModule("task-a", { intervalSeconds: 600 }),
];

// ---- The wide design: the pieces and patterns the sample leaves out ----------------------------
// A test fixture only. It is drawn to touch the rest of the catalogue, not to make sense as a
// system, so Munkee reports design warnings for it (a queue nobody consumes, for one).

const wide = [
  { type: "addAction", lane: "download", name: "Read", system: { name: "Wide Design" } },
  { type: "addAction", lane: "upload", name: "Write" },

  // An edge and a front door before Service C, which searches, limits, guards and redirects.
  tile("download", "cdn-a", "CDN A", "cdn"),
  tile("cdn-a", "service-c", "Service C", "service"),
  tile("cdn-a", "object-a", "Object Store A", "object-store"),
  tile("download", "gateway-a", "Gateway A", "gateway"),
  link("gateway-a", "service-c"),
  tile("service-c", "search-a", "Search A", "search"),
  tile("service-c", "cache-b", "Cache B", "cache"),
  tile("service-c", "identity-b", "Identity B", "identity"),
  tile("service-c", "queue-b", "Queue B", "queue"),
  tile("service-c", "external-b", "External B", "external-api"),
  module("service-c", "query-a", "Query A", "search-query"),
  connect("query-a", "index", { tile: "search-a" }),
  module("service-c", "limiter-a", "Limiter A", "rate-limiter"),
  connect("limiter-a", "store", { tile: "cache-b" }),
  module("service-c", "guard-b", "Guard B", "auth-guard"),
  connect("guard-b", "identity", { tile: "identity-b" }),
  setModule("guard-b", { signIn: "optional" }),
  module("service-c", "numbers-a", "Numbers A", "id-generator"),
  setModule("numbers-a", { strategy: "snowflake" }),
  module("service-c", "responder-a", "Responder A", "redirect-responder"),
  setModule("responder-a", { status: "301", edgeMaxAgeSeconds: 120 }),
  module("service-c", "publisher-b", "Publisher B", "event-publisher"),
  connect("publisher-b", "channel", { tile: "queue-b" }),
  setLink("gateway-a-service-c", { retry: { mode: "fixed", attempts: 1, delayMs: 50 } }),
  setLink("service-c-external-b", { retry: { mode: "fixed", attempts: 3, delayMs: 100 } }),

  // External B calls Service D, which keeps sessions, favourites and a counter in a cache.
  tile("external-b", "service-d", "Service D", "service"),
  link("download", "service-d"),
  link("service-d", "identity-b"),
  tile("service-d", "database-c", "Database C", "database"),
  tile("service-d", "cache-c", "Cache C", "cache"),
  module("service-d", "session-a", "Session A", "browser-session"),
  connect("session-a", "identity", { tile: "identity-b" }),
  connect("session-a", "state", { tile: "database-c" }),
  setModule("session-a", { offlineAccess: "enabled" }),
  module("service-d", "receiver-a", "Receiver A", "webhook-receiver"),
  connect("receiver-a", "state", { tile: "database-c" }),
  module("service-d", "kept-a", "Kept A", "favorites"),
  connect("kept-a", "state", { tile: "database-c" }),
  module("service-d", "numbers-b", "Numbers B", "id-generator"),
  setModule("numbers-b", { strategy: "redis-counter" }),
  connect("numbers-b", "store", { tile: "cache-c" }),
  module("service-d", "reader-b", "Reader B", "cache-reader"),
  connect("reader-b", "cache", { tile: "cache-c" }),
  module("service-d", "loader-c", "Loader C", "data-access"),
  connect("loader-c", "database", { tile: "database-c" }),
  connect("reader-b", "loader", { module: "loader-c" }),
  setModule("reader-b", { freshness: "immutable-positive", l1MaxEntries: 5000, l1TtlSeconds: 10 }),

  // Uploads A stores objects and records, and announces them to two subscribers.
  tile("upload", "uploads-a", "Uploads A", "uploads"),
  tile("uploads-a", "object-b", "Object Store B", "object-store"),
  tile("uploads-a", "database-d", "Database D", "database"),
  tile("uploads-a", "queue-c", "Queue C", "queue"),
  tile("uploads-a", "external-c", "External C", "external-api"),
  setTile("queue-c", { mode: "topic" }),
  module("uploads-a", "parts-a", "Parts A", "multipart-uploads"),
  connect("parts-a", "objects", { tile: "object-b" }),
  module("uploads-a", "store-c", "Store C", "data-access"),
  connect("store-c", "database", { tile: "database-d" }),
  module("uploads-a", "publisher-c", "Publisher C", "event-publisher"),
  connect("publisher-c", "channel", { tile: "queue-c" }),
  setModule("publisher-c", { batchSize: 50, lingerMs: 20 }),

  // Worker B turns messages into outputs; a failing message goes to Queue E.
  tile("queue-c", "worker-b", "Worker B", "worker"),
  tile("worker-b", "object-c", "Object Store C", "object-store"),
  tile("worker-b", "queue-d", "Queue D", "queue"),
  tile("worker-b", "queue-e", "Queue E", "queue"),
  module("worker-b", "consumer-b", "Consumer B", "event-consumer"),
  connect("consumer-b", "channel", { tile: "queue-c" }),
  setModule("consumer-b", { retryLimit: 3, deadLetterQueue: "queue-e", replayDays: 7, receiptDays: 35 }),

  // Worker C counts, records states and fills the search index that Service C reads.
  tile("queue-c", "worker-c", "Worker C", "worker"),
  link("queue-d", "worker-c"),
  link("worker-c", "database-d"),
  link("worker-c", "search-a"),
  module("worker-c", "counter-a", "Counter A", "event-counter"),
  module("worker-c", "states-a", "States A", "lifecycle-writer"),
  connect("states-a", "state", { tile: "database-d" }),
  module("worker-c", "indexer-a", "Indexer A", "index-writer"),
  connect("indexer-a", "index", { tile: "search-a" }),
  (design) => ({ type: "edit", element: "search-a", owner: { kind: "element", id: "worker-c" } }),

  // Own logic on each pattern a custom module's links can form: an outside call from a service
  // that writes a database, one from a service that consumes a queue, a read through a cache
  // reader, and a question to a rate limiter.
  module("uploads-a", "logic-a", "Logic A", "custom", "Tells External C about a finished upload."),
  connect("logic-a", "uses", { tile: "external-c" }),
  module("worker-b", "logic-b", "Logic B", "custom", "Tells External C about a finished output."),
  connect("logic-b", "uses", { tile: "external-c" }),
  module("service-d", "logic-c", "Logic C", "custom", "Answers from cached records."),
  connect("logic-c", "read", { module: "reader-b" }),
  module("service-c", "logic-d", "Logic D", "custom", "Starts new work when the limit allows."),
  connect("logic-d", "admission", { module: "limiter-a" }),

  // The kinds only older designs hold, and an outside party that calls in with no receiver module.
  tile("external-c", "billing-a", "Billing A", "billing"),
  link("upload", "billing-a"),
  tile("queue-e", "notification-a", "Notification A", "notification"),
];

// Module commands save a schema-3 design, which Munkee serves only as blueprint version 3
// (GET /projects/:id/blueprint?version=3). Both schemas are strict: an unknown field is refused.
write("sample/blueprint.json", designBlueprintV3Schema.parse(designBlueprintV3(draw(sample), "Sample System")));
write("sample/blueprint-v2.json", designBlueprintSchema.parse(designBlueprint(draw(sample, older), "Sample System")));
write("test/wide-blueprint.json", designBlueprintSchema.parse(designBlueprint(draw(wide, older), "Wide Design")));
