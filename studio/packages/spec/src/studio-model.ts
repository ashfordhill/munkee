/** Finite, design-only studio settings. Defaults are creation inputs, never read migrations. */
import { z } from "zod";
import { idSchema, versionSchema } from "./ids.ts";
import { noteSchema } from "./note.ts";
import { questionAnswerLimit, questionAnswerSchema } from "./question-answer.ts";
import { relationshipInteractionSchema } from "./relationship-display.ts";
import {
  studioComponentConnectionSchema,
  studioComponentLimits,
  studioComponentSchema,
} from "./studio-components.ts";
import {
  productValues,
  studioBrowserProducts,
  studioCacheEngineProducts,
  studioCacheProviderProducts,
  studioCdnProducts,
  studioDatabaseEngineProducts,
  studioDatabaseProviderProducts,
  studioExternalApiProducts,
  studioGatewayProducts,
  studioHostProducts,
  studioIdentityProducts,
  studioNotificationProducts,
  studioObjectStoreProducts,
  studioPaymentProducts,
  studioQueueProducts,
  studioSearchEngineProducts,
  studioSearchProviderProducts,
} from "./studio-products.ts";

export const studioLimits = {
  elements: 500,
  packages: 50,
  members: { min: 2, max: 50 },
  connections: 500,
  name: 120,
  description: 240,
  action: 60,
  /** A lane action's name: the one large word on its tile. */
  actionName: 24,
  concurrency: { min: 1, max: 1024 },
  ttlSeconds: { min: 1, max: 604800 },
  retentionSeconds: { min: 60, max: 1209600 },
  timeoutMs: { min: 1, max: 300000 },
  attempts: { min: 1, max: 10 },
  delayMs: { min: 1, max: 60000 },
  replicas: { min: 0, max: 1000 },
  requestTimeoutMs: { min: 1, max: 300000 },
  concurrencyLimit: { min: 1, max: 100000 },
  readReplicas: { min: 0, max: 15 },
  partitionKey: 63,
  partitions: { min: 1, max: 1024 },
  /** How many stores a database split by a key spreads its data across. */
  splitStores: { min: 2, max: 1024 },
  /** How many copies of a database with synchronous copies confirm a write. */
  confirmingCopies: { min: 1, max: 15 },
  /** What promotes a database's copy when its primary stops, in words. */
  promotedBy: 80,
} as const;
const boundedInteger = ({ min, max }: { min: number; max: number }) => z.int().min(min).max(max);

export const studioKinds = [
  "service",
  "browser",
  "worker",
  "billing",
  "redirect",
  "notification",
  "identity",
  "uploads",
  "gateway",
  "database",
  "cache",
  "queue",
  "object-store",
  "search",
  "cdn",
  "external-api",
] as const;
export const studioKindSchema = z.enum(studioKinds);
export type StudioKind = z.infer<typeof studioKindSchema>;
export const studioApplicationKinds = [
  "service",
  "browser",
  "worker",
  "billing",
  "redirect",
  "notification",
  "identity",
  "uploads",
  "gateway",
] as const;
export const studioResourceKinds = [
  "database",
  "cache",
  "queue",
  "object-store",
  "search",
] as const;

/** An exact immutable definition identity. */
export const definitionRefSchema = z.strictObject({ id: idSchema, version: versionSchema });
export type DefinitionRef = z.infer<typeof definitionRefSchema>;
export const studioDefinitionVersion = "1.0.0" as const;
export function studioDefinitionRef(kind: StudioKind): DefinitionRef {
  return { id: `studio-${kind}`, version: studioDefinitionVersion };
}
/** Unknown versions remain explicit unresolved intent, with no latest-version substitution. */
export function studioDefinitionStatus(ref: DefinitionRef, kind: StudioKind) {
  const declared = studioKinds.find((candidate) => `studio-${candidate}` === ref.id);
  if (declared && declared !== kind) return "kind-mismatch";
  return declared && ref.version === studioDefinitionVersion ? "known" : "unresolved";
}

/** The longest product name a designer can type. */
export const studioProductNameLimit = 80;
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
const productNameControls = /[\u0000-\u001f\u007f]/;
/**
 * A product, engine or provider the designer names that the list doesn't have ("HAProxy"): one
 * line of plain text, kept as typed apart from surrounding spaces.
 */
export const studioProductNameSchema = z
  .string()
  .trim()
  .min(1, "Type the product's name.")
  .max(studioProductNameLimit, `Use ${studioProductNameLimit} characters or fewer.`)
  .refine((name) => !productNameControls.test(name), "A product name is one line of text.");
/**
 * A setting that names a ready-made product, engine or provider: one of `listed` (the list the
 * inspector and chat suggest) or any other name the designer types (`studioProductNameSchema`).
 * Its type stays the listed values' union, widened by `string & {}` so a typed name fits.
 */
export function studioProductSchema<E extends Readonly<Record<string, string>>>(
  listed: z.ZodEnum<E>,
) {
  type Named = E[keyof E] | (string & {});
  return z.union([listed, studioProductNameSchema], {
    error: `Choose one of ${listed.options.join(", ")}, or type a product's name (${studioProductNameLimit} characters at most, one line).`,
  }) as unknown as z.ZodType<Named, Named>;
}
/** Whether `value` is one of a product setting's listed values, not a typed name. */
export const studioListedProduct = (listed: readonly string[], value: unknown) =>
  typeof value === "string" && listed.includes(value);

export const studioExecutionSchema = z.enum(["docker", "managed"]);
export const studioLanguageSchema = z.enum(["typescript", "go"]);
export type StudioLanguage = z.infer<typeof studioLanguageSchema>;
/**
 * The two languages each coded application kind offers, default first. Gateway and CDN are
 * products, not code, and have no language; the browser app (not on the canvas) has none either.
 */
export const studioKindLanguages = {
  service: ["typescript", "go"],
  worker: ["typescript", "go"],
  redirect: ["go", "typescript"],
  identity: ["typescript", "go"],
  notification: ["typescript", "go"],
  billing: ["typescript", "go"],
  uploads: ["typescript", "go"],
} as const satisfies Partial<Record<StudioKind, readonly [StudioLanguage, StudioLanguage]>>;
export type StudioCodedKind = keyof typeof studioKindLanguages;
const languageNames: Record<StudioLanguage, string> = { typescript: "TypeScript", go: "Go" };
/** A coded kind's language: one of its two, refused in plain words otherwise. */
const kindLanguageSchema = (kind: StudioCodedKind) => {
  const pair = studioKindLanguages[kind];
  return z.enum(pair, {
    error: `Choose ${pair.map((value) => languageNames[value]).join(" or ")}; this kind offers no other language.`,
  });
};
/**
 * The product settings' listed values (`studio-products.ts`), with the entries that name no
 * product: Unspecified, and External (a provider outside the list) where it was listed before.
 */
export const studioHostSchema = z.enum([
  "unspecified",
  ...productValues(studioHostProducts),
  "external",
]);
export const studioExposureSchema = z.enum(["internal", "public"]);
export const studioDeliverySchema = z.enum(["standalone", "bundled"]);
export const studioBrowserProviderSchema = z.enum([
  "unspecified",
  ...productValues(studioBrowserProducts),
  "external",
]);
export const studioBillingProviderSchema = z.enum([
  "unspecified",
  ...productValues(studioPaymentProducts),
  "external",
]);
export const studioNotificationProviderSchema = z.enum([
  "unspecified",
  ...productValues(studioNotificationProducts),
  "external",
]);
export const studioIdentityProviderSchema = z.enum([
  "unspecified",
  ...productValues(studioIdentityProducts),
  "external",
]);
/**
 * How an upload's bytes travel; the diagram is the same either way (the user's action reaches the
 * upload service, which writes the store). `signed-url`: the service starts a multipart upload,
 * signs a URL for each part, and the client sends the parts straight to storage; the service
 * completes it (a generated service with the storage SDK's multipart calls). `tus`: the client
 * sends the bytes to the service with the tus resumable protocol and the service streams them into
 * storage (a ready-made tus server: tusd in Go, @tus/server in TypeScript).
 */
export const studioUploadTransferSchema = z.enum(["signed-url", "tus"]);
/** Gateway routing and product intent. Third-party gateways are the intended implementation. */
export const studioGatewayRoutingSchema = z.enum(["path-prefix", "host-name"]);
export const studioGatewayProviderSchema = z.enum([
  "unspecified",
  ...productValues(studioGatewayProducts),
  "external",
]);

/** Scaling signal. Queue lag only makes sense for an application that consumes a queue. */
export const studioAutoscaleSignalSchema = z.enum(["cpu", "requests-per-second", "queue-lag"]);
/**
 * Performance intent, optional on every common application kind (absent = unspecified).
 * Workers keep their existing `concurrency` as their concurrency limit and have no request timeout.
 */
const scalingFields = {
  minReplicas: boundedInteger(studioLimits.replicas).optional(),
  maxReplicas: boundedInteger({ ...studioLimits.replicas, min: 1 }).optional(),
  autoscaleOn: studioAutoscaleSignalSchema.optional(),
};
const requestFields = {
  requestTimeoutMs: boundedInteger(studioLimits.requestTimeoutMs).optional(),
  concurrencyLimit: boundedInteger(studioLimits.concurrencyLimit).optional(),
};
type Scaling = { minReplicas?: number; maxReplicas?: number; autoscaleOn?: string };
function checkScaling(value: Scaling, ctx: z.RefinementCtx) {
  if (
    value.minReplicas !== undefined &&
    value.maxReplicas !== undefined &&
    value.minReplicas > value.maxReplicas
  )
    ctx.addIssue({
      code: "custom",
      path: ["maxReplicas"],
      message: "Maximum replicas must be at least the minimum.",
    });
  if (
    value.autoscaleOn !== undefined &&
    (value.maxReplicas === undefined || value.maxReplicas <= (value.minReplicas ?? 1))
  )
    ctx.addIssue({
      code: "custom",
      path: ["autoscaleOn"],
      message: "Autoscaling needs a maximum replica count above the minimum (default 1).",
    });
}
function applicationSettings<K extends StudioKind, S extends z.ZodRawShape>(kind: K, fields: S) {
  const common = { kind: z.literal(kind), ...fields };
  return z
    .discriminatedUnion("execution", [
      z.strictObject({ ...common, execution: z.literal(studioExecutionSchema.enum.docker) }),
      z.strictObject({
        ...common,
        execution: z.literal(studioExecutionSchema.enum.managed),
        host: studioProductSchema(studioHostSchema),
      }),
    ])
    .superRefine((value, ctx) => checkScaling(value as Scaling, ctx));
}
export const studioServiceSettingsSchema = applicationSettings("service", {
  language: kindLanguageSchema("service"),
  exposure: studioExposureSchema,
  frontDoor: z.enum(["required", "none"]).optional(),
  ...scalingFields,
  ...requestFields,
});
export const studioWorkerSettingsSchema = applicationSettings("worker", {
  language: kindLanguageSchema("worker"),
  concurrency: boundedInteger(studioLimits.concurrency).optional(),
  ...scalingFields,
});
export const studioBillingSettingsSchema = applicationSettings("billing", {
  language: kindLanguageSchema("billing"),
  exposure: studioExposureSchema,
  frontDoor: z.enum(["required", "none"]).optional(),
  ...scalingFields,
  ...requestFields,
  provider: studioProductSchema(studioBillingProviderSchema),
});
export const studioRedirectSettingsSchema = applicationSettings("redirect", {
  language: kindLanguageSchema("redirect"),
  exposure: studioExposureSchema,
  frontDoor: z.enum(["required", "none"]).optional(),
  ...scalingFields,
  ...requestFields,
  lookupStoreConnection: idSchema.optional(),
  lookupCacheConnection: idSchema.optional(),
});
export const studioNotificationSettingsSchema = applicationSettings("notification", {
  language: kindLanguageSchema("notification"),
  exposure: studioExposureSchema,
  frontDoor: z.enum(["required", "none"]).optional(),
  ...scalingFields,
  ...requestFields,
  provider: studioProductSchema(studioNotificationProviderSchema),
});
export const studioIdentitySettingsSchema = applicationSettings("identity", {
  language: kindLanguageSchema("identity"),
  exposure: studioExposureSchema,
  frontDoor: z.enum(["required", "none"]).optional(),
  ...scalingFields,
  ...requestFields,
  provider: studioProductSchema(studioIdentityProviderSchema).optional(),
});
export const studioUploadsSettingsSchema = applicationSettings("uploads", {
  language: kindLanguageSchema("uploads"),
  exposure: studioExposureSchema,
  frontDoor: z.enum(["required", "none"]).optional(),
  ...scalingFields,
  ...requestFields,
  transfer: studioUploadTransferSchema,
});
export const studioGatewaySettingsSchema = applicationSettings("gateway", {
  exposure: studioExposureSchema,
  frontDoor: z.enum(["required", "none"]).optional(),
  ...scalingFields,
  ...requestFields,
  routing: studioGatewayRoutingSchema,
  provider: studioProductSchema(studioGatewayProviderSchema),
});
export const studioBrowserSettingsSchema = z.discriminatedUnion("delivery", [
  z.strictObject({
    kind: z.literal("browser"),
    delivery: z.literal(studioDeliverySchema.enum.standalone),
    provider: studioProductSchema(studioBrowserProviderSchema),
  }),
  z.strictObject({
    kind: z.literal("browser"),
    delivery: z.literal(studioDeliverySchema.enum.bundled),
    servedBy: idSchema.optional(),
  }),
]);

const undecidedProviders = ["unspecified", "external"] as const;
const hostedProviders = ["unspecified", "self-hosted", "aws", "google-cloud", "external"] as const;
/**
 * Whether a listed engine and a listed provider go together (the compatibility rows below). A
 * typed engine or provider is the designer's own pairing, so it always fits.
 */
export function listedPairFits(
  rows: Readonly<Record<string, readonly string[]>>,
  engine: string,
  provider: string,
): boolean {
  const providers = Object.hasOwn(rows, engine) ? rows[engine] : undefined;
  const listed = new Set(Object.values(rows).flat());
  return !providers || !listed.has(provider) || providers.includes(provider);
}
/** The listed providers that go with an engine: its row, or every listed one for a typed engine. */
export function listedProvidersFor(
  rows: Readonly<Record<string, readonly string[]>>,
  engine: string,
): readonly string[] {
  return Object.hasOwn(rows, engine)
    ? (rows[engine] ?? [])
    : [...new Set(Object.values(rows).flat())];
}
/**
 * The providers that run each listed engine, Unspecified and External in every row and Self-hosted
 * in every row of an engine anyone can run. A cloud's own engine (Amazon DynamoDB, Spanner) goes
 * only with that cloud. A row lists what Munkee is sure of; a provider it lacks can be typed.
 */
const anyHost = ["unspecified", "self-hosted", "external"] as const;
export const studioDatabaseEngineSchema = z.enum([
  "unspecified",
  ...productValues(studioDatabaseEngineProducts),
]);
export const studioDatabaseProviders = {
  unspecified: undecidedProviders,
  postgresql: [
    ...hostedProviders,
    "neon",
    "supabase",
    "aiven",
    "alibaba-cloud",
    "azure",
    "digitalocean",
    "fly-io",
    "heroku",
    "ibm-cloud",
    "instaclustr",
    "oracle-cloud",
    "planetscale",
    "railway",
    "render",
  ],
  mysql: [
    ...hostedProviders,
    "aiven",
    "alibaba-cloud",
    "azure",
    "digitalocean",
    "ibm-cloud",
    "oracle-cloud",
    "planetscale",
    "railway",
  ],
  sqlite: ["unspecified", "self-hosted", "cloudflare-d1", "external", "turso"],
  mongodb: [...anyHost, "alibaba-cloud", "digitalocean", "ibm-cloud", "mongodb-atlas", "railway"],
  /** Analytical column store (TinyURL analytics). */
  clickhouse: [
    ...hostedProviders,
    "aiven",
    "alibaba-cloud",
    "altinity",
    "clickhouse-cloud",
    "instaclustr",
  ],
  aerospike: anyHost,
  alloydb: ["unspecified", "google-cloud"],
  "amazon-aurora": ["unspecified", "aws"],
  "amazon-documentdb": ["unspecified", "aws"],
  "amazon-dynamodb": ["unspecified", "aws"],
  "amazon-neptune": ["unspecified", "aws"],
  "apache-cassandra": [...anyHost, "aws", "azure", "datastax-astra-db", "instaclustr"],
  "apache-couchdb": anyHost,
  "apache-druid": anyHost,
  "apache-hbase": anyHost,
  "apache-pinot": anyHost,
  arangodb: anyHost,
  "azure-cosmos-db": ["unspecified", "azure"],
  bigtable: ["unspecified", "google-cloud"],
  cockroachdb: [...anyHost, "cockroachdb-cloud"],
  couchbase: [...anyHost, "couchbase-capella"],
  firestore: ["unspecified", "google-cloud"],
  foundationdb: anyHost,
  "ibm-db2": [...anyHost, "aws", "ibm-cloud"],
  influxdb: [...anyHost, "aws", "influxdb-cloud"],
  mariadb: [...anyHost, "alibaba-cloud", "aws"],
  "sql-server": [...anyHost, "alibaba-cloud", "aws", "azure", "google-cloud"],
  neo4j: [...anyHost, "neo4j-auradb"],
  "oracle-database": [...anyHost, "aws", "azure", "google-cloud", "oracle-cloud"],
  questdb: anyHost,
  ravendb: anyHost,
  scylladb: [...anyHost, "scylladb-cloud"],
  singlestore: anyHost,
  spanner: ["unspecified", "google-cloud"],
  surrealdb: anyHost,
  tidb: [...anyHost, "tidb-cloud"],
  timescaledb: anyHost,
  vitess: [...anyHost, "planetscale"],
  yugabytedb: anyHost,
} as const satisfies Record<z.infer<typeof studioDatabaseEngineSchema>, readonly string[]>;
export const studioDatabaseProviderSchema = z.enum([
  ...hostedProviders,
  ...productValues(studioDatabaseProviderProducts).filter(
    (value) => value !== "aws" && value !== "google-cloud",
  ),
]);
export const studioCacheEngineSchema = z.enum([
  "unspecified",
  ...productValues(studioCacheEngineProducts),
]);
export const studioCacheProviders = {
  unspecified: undecidedProviders,
  "redis-compatible": [
    ...hostedProviders,
    "upstash",
    "aiven",
    "azure",
    "digitalocean",
    "dragonfly-cloud",
    "heroku",
    "railway",
    "redis-cloud",
    "render",
  ],
  memcached: hostedProviders,
  "apache-ignite": anyHost,
  dragonfly: [...anyHost, "dragonfly-cloud"],
  garnet: anyHost,
  hazelcast: anyHost,
  infinispan: anyHost,
  keydb: anyHost,
  redis: [...anyHost, "aws", "azure", "google-cloud", "heroku", "railway", "redis-cloud"],
  valkey: [...anyHost, "aiven", "aws", "digitalocean", "google-cloud"],
} as const satisfies Record<z.infer<typeof studioCacheEngineSchema>, readonly string[]>;
export const studioCacheProviderSchema = z.enum([
  ...hostedProviders,
  ...productValues(studioCacheProviderProducts).filter(
    (value) => value !== "aws" && value !== "google-cloud",
  ),
]);
export const studioQueueModeSchema = z.enum(["work-queue", "topic"]);
export const studioQueueProviderSchema = z.enum([
  ...hostedProviders,
  ...productValues(studioQueueProducts).filter(
    (value) => value !== "aws" && value !== "google-cloud",
  ),
]);
export const studioObjectStoreProviderSchema = z.enum([
  "unspecified",
  "self-hosted",
  ...productValues(studioObjectStoreProducts),
  "external",
]);
export const studioObjectAccessSchema = z.enum(["private", "public"]);
export const studioSearchEngineSchema = z.enum([
  "unspecified",
  ...productValues(studioSearchEngineProducts),
  "external",
]);
export const studioSearchProviders = {
  unspecified: undecidedProviders,
  opensearch: [...hostedProviders, "aiven", "bonsai"],
  elasticsearch: [...hostedProviders, "bonsai", "elastic-cloud"],
  meilisearch: [...hostedProviders, "meilisearch-cloud"],
  external: hostedProviders,
  algolia: ["unspecified", "algolia"],
  "apache-solr": anyHost,
  "azure-ai-search": ["unspecified", "azure"],
  chroma: anyHost,
  "manticore-search": anyHost,
  milvus: [...anyHost, "zilliz-cloud"],
  pinecone: ["unspecified", "pinecone"],
  qdrant: [...anyHost, "qdrant-cloud"],
  quickwit: anyHost,
  typesense: [...anyHost, "typesense-cloud"],
  vespa: [...anyHost, "vespa-cloud"],
  weaviate: [...anyHost, "weaviate-cloud"],
} as const satisfies Record<z.infer<typeof studioSearchEngineSchema>, readonly string[]>;
export const studioSearchProviderSchema = z.enum([
  ...hostedProviders,
  ...productValues(studioSearchProviderProducts).filter(
    (value) => value !== "aws" && value !== "google-cloud",
  ),
]);
export const studioCdnProviderSchema = z.enum([
  "unspecified",
  ...productValues(studioCdnProducts),
  "external",
]);
export const studioExternalCategorySchema = z.enum([
  "generic",
  "payments",
  "email",
  "identity",
  "recognition",
  "workflow",
]);
/**
 * An External API's provider: every listed outside API, of any category
 * (`studioExternalApiProducts`); the inspector narrows the list to the chosen Category.
 */
const externalProvidersBefore = ["unspecified", "cloudflare", "aws", "google-cloud", "external"];
export const studioExternalProviderSchema = z.enum([
  ...externalProvidersBefore,
  ...new Set(
    Object.values(studioExternalApiProducts)
      .flatMap((list) => Object.keys(list))
      .filter((value) => !externalProvidersBefore.includes(value)),
  ),
]);
/** Resource performance intent; every field is optional and absent means unspecified. */
export const studioCacheTopologySchema = z.enum(["standalone", "cluster"]);
export const studioCacheEvictionSchema = z.enum(["lru", "lfu", "ttl", "none"]);
export const studioCdnRedirectCachingSchema = z.enum(["disabled", "enabled"]);
/**
 * Whether the CDN resizes images from its origin per request (the width in the URL), caching each
 * size, so the origin keeps only originals. Absent means unspecified.
 */
export const studioCdnImageResizingSchema = z.enum(["disabled", "on-request"]);
/** A single column/attribute name; no table, entity or schema editor. */
export const studioPartitionKeySchema = z
  .string()
  .max(studioLimits.partitionKey)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Use one column name: letters, digits and underscores");

/**
 * How a database keeps its data, each unset until the designer chooses (Munkee never writes them),
 * so a value is always the designer's: Split (one store, or split by a key, `partitionKey`, across
 * `splitStores` stores), Copies (none, asynchronous, or synchronous with `confirmingCopies`
 * confirming each write), When the primary stops (writes refused until it is back, a copy
 * promoted by `promotedBy`, or no single primary) and Backups. The growth marks
 * (`growth-marks.ts`) and the questions about writes, losing the primary and backups read them.
 */
export const studioDatabaseSplitSchema = z.enum(["one-store", "by-key"]);
export const studioDatabaseCopiesSchema = z.enum(["none", "asynchronous", "synchronous"]);
export const studioDatabasePrimaryStopsSchema = z.enum([
  "writes-refused",
  "copy-promoted",
  "no-single-primary",
]);
export const studioDatabaseBackupsSchema = z.enum(["none", "point-in-time", "snapshots"]);
/** What promotes a copy ("Patroni", "the provider's failover"): one line of plain text. */
export const studioPromotedBySchema = z
  .string()
  .trim()
  .min(1, "Say what promotes a copy.")
  .max(studioLimits.promotedBy, `Use ${studioLimits.promotedBy} characters or fewer.`)
  .refine((text) => !productNameControls.test(text), "Say it in one line.");

export const studioDatabaseSettingsSchema = z
  .strictObject({
    kind: z.literal("database"),
    engine: studioProductSchema(studioDatabaseEngineSchema),
    provider: studioProductSchema(studioDatabaseProviderSchema),
    readReplicas: boundedInteger(studioLimits.readReplicas).optional(),
    /** The key that picks a record's store when the data is split (older designs may hold one alone). */
    partitionKey: studioPartitionKeySchema.optional(),
    split: studioDatabaseSplitSchema.optional(),
    splitStores: boundedInteger(studioLimits.splitStores).optional(),
    copies: studioDatabaseCopiesSchema.optional(),
    confirmingCopies: boundedInteger(studioLimits.confirmingCopies).optional(),
    primaryStops: studioDatabasePrimaryStopsSchema.optional(),
    promotedBy: studioPromotedBySchema.optional(),
    backups: studioDatabaseBackupsSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!listedPairFits(studioDatabaseProviders, value.engine, value.provider))
      ctx.addIssue({
        code: "custom",
        path: ["provider"],
        message: `Provider ${value.provider} is incompatible with database engine ${value.engine}.`,
      });
    const refuse = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    // A value that belongs to another choice than the one made contradicts it.
    if (value.partitionKey !== undefined && value.split === "one-store")
      refuse("partitionKey", "A split key goes with Split: Split by a key.");
    if (value.splitStores !== undefined && value.split !== "by-key")
      refuse("splitStores", "A number of stores goes with Split: Split by a key.");
    if (value.confirmingCopies !== undefined && value.copies !== "synchronous")
      refuse("confirmingCopies", "Copies that must confirm goes with Copies: Synchronous.");
    if (value.promotedBy !== undefined && value.primaryStops !== "copy-promoted")
      refuse("promotedBy", "Promoted by goes with When the primary stops: A copy is promoted.");
    if (value.copies === "none" && (value.readReplicas ?? 0) > 0)
      refuse(
        "copies",
        `Read replicas are copies: with ${value.readReplicas} read replica${value.readReplicas === 1 ? "" : "s"}, Copies can't be None.`,
      );
    if (value.copies === "none" && value.primaryStops === "copy-promoted")
      refuse("primaryStops", "A copy can be promoted only when there are copies: Copies is None.");
  });
export const studioCacheSettingsSchema = z
  .strictObject({
    kind: z.literal("cache"),
    engine: studioProductSchema(studioCacheEngineSchema),
    provider: studioProductSchema(studioCacheProviderSchema),
    ttlSeconds: boundedInteger(studioLimits.ttlSeconds).optional(),
    topology: studioCacheTopologySchema.optional(),
    eviction: studioCacheEvictionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!listedPairFits(studioCacheProviders, value.engine, value.provider))
      ctx.addIssue({
        code: "custom",
        path: ["provider"],
        message: `Provider ${value.provider} is incompatible with cache engine ${value.engine}.`,
      });
  });
export const studioQueueSettingsSchema = z.strictObject({
  kind: z.literal("queue"),
  mode: studioQueueModeSchema,
  provider: studioProductSchema(studioQueueProviderSchema),
  retentionSeconds: boundedInteger(studioLimits.retentionSeconds).optional(),
  partitions: boundedInteger(studioLimits.partitions).optional(),
});
export const studioObjectStoreSettingsSchema = z.strictObject({
  kind: z.literal("object-store"),
  provider: studioProductSchema(studioObjectStoreProviderSchema),
  access: studioObjectAccessSchema,
});
export const studioSearchSettingsSchema = z
  .strictObject({
    kind: z.literal("search"),
    engine: studioProductSchema(studioSearchEngineSchema),
    provider: studioProductSchema(studioSearchProviderSchema),
  })
  .superRefine((value, ctx) => {
    if (!listedPairFits(studioSearchProviders, value.engine, value.provider))
      ctx.addIssue({
        code: "custom",
        path: ["provider"],
        message: `Provider ${value.provider} requires a specified search engine.`,
      });
  });
export const studioCdnSettingsSchema = z.strictObject({
  kind: z.literal("cdn"),
  provider: studioProductSchema(studioCdnProviderSchema),
  origin: idSchema.optional(),
  imageResizing: studioCdnImageResizingSchema.optional(),
  cacheRedirects: studioCdnRedirectCachingSchema.optional(),
});
export const studioExternalApiSettingsSchema = z.strictObject({
  kind: z.literal("external-api"),
  category: studioExternalCategorySchema,
  provider: studioProductSchema(studioExternalProviderSchema),
});

/** The catalog reuses these exact validators; it never reflects arbitrary legacy config. */
export const studioSettingsSchemas = {
  service: studioServiceSettingsSchema,
  browser: studioBrowserSettingsSchema,
  worker: studioWorkerSettingsSchema,
  billing: studioBillingSettingsSchema,
  redirect: studioRedirectSettingsSchema,
  notification: studioNotificationSettingsSchema,
  identity: studioIdentitySettingsSchema,
  uploads: studioUploadsSettingsSchema,
  gateway: studioGatewaySettingsSchema,
  database: studioDatabaseSettingsSchema,
  cache: studioCacheSettingsSchema,
  queue: studioQueueSettingsSchema,
  "object-store": studioObjectStoreSettingsSchema,
  search: studioSearchSettingsSchema,
  cdn: studioCdnSettingsSchema,
  "external-api": studioExternalApiSettingsSchema,
} as const;

export const studioSettingsSchema = z.discriminatedUnion("kind", [
  studioServiceSettingsSchema,
  studioBrowserSettingsSchema,
  studioWorkerSettingsSchema,
  studioBillingSettingsSchema,
  studioRedirectSettingsSchema,
  studioNotificationSettingsSchema,
  studioIdentitySettingsSchema,
  studioUploadsSettingsSchema,
  studioGatewaySettingsSchema,
  studioDatabaseSettingsSchema,
  studioCacheSettingsSchema,
  studioQueueSettingsSchema,
  studioObjectStoreSettingsSchema,
  studioSearchSettingsSchema,
  studioCdnSettingsSchema,
  studioExternalApiSettingsSchema,
]);
export type StudioSettings = z.infer<typeof studioSettingsSchema>;
export type StudioSettingsByKind = { [K in StudioKind]: Extract<StudioSettings, { kind: K }> };

/** Fresh values only. Parsing never applies these defaults or invents an optional number/ref. */
export function createStudioSettings<K extends StudioKind>(kind: K): StudioSettingsByKind[K] {
  const application = { execution: "docker", exposure: "internal" } as const;
  const language = <C extends StudioCodedKind>(coded: C) => studioKindLanguages[coded][0];
  // No new tile picks a product for the designer (a Gateway and a CDN start Unspecified). An
  // Identity starts with Keycloak, which the sign-in templates consume; the legacy Billing and
  // Notifications kinds, never added now, keep their old defaults.
  const defaults: StudioSettingsByKind = {
    service: { kind: "service", ...application, language: language("service") },
    browser: { kind: "browser", delivery: "standalone", provider: "unspecified" },
    worker: { kind: "worker", execution: application.execution, language: language("worker") },
    billing: { kind: "billing", ...application, language: language("billing"), provider: "stripe" },
    redirect: {
      kind: "redirect",
      ...application,
      language: language("redirect"),
      exposure: "public",
    },
    notification: {
      kind: "notification",
      ...application,
      language: language("notification"),
      provider: "resend",
    },
    identity: {
      kind: "identity",
      ...application,
      language: language("identity"),
      provider: "oidc",
    },
    uploads: {
      kind: "uploads",
      ...application,
      language: language("uploads"),
      exposure: "public",
      transfer: "signed-url",
    },
    gateway: {
      kind: "gateway",
      ...application,
      exposure: "public",
      routing: "path-prefix",
      provider: "unspecified",
    },
    database: { kind: "database", engine: "unspecified", provider: "unspecified" },
    cache: { kind: "cache", engine: "unspecified", provider: "unspecified" },
    queue: { kind: "queue", mode: "work-queue", provider: "unspecified" },
    "object-store": { kind: "object-store", provider: "unspecified", access: "private" },
    search: { kind: "search", engine: "unspecified", provider: "unspecified" },
    cdn: { kind: "cdn", provider: "unspecified" },
    "external-api": { kind: "external-api", category: "generic", provider: "unspecified" },
  };
  return defaults[kind];
}

export const studioProtocolSchema = z.enum([
  "Unspecified",
  "HTTPS",
  "HTTP",
  "gRPC",
  "WebSocket",
  "SSE",
  "SQL",
  "Redis",
  "Messaging",
  "Native binding",
]);
export const studioInteractionSchema = relationshipInteractionSchema;
export const studioRequestResponseProtocols = ["HTTP", "HTTPS", "gRPC"] as const;
/**
 * Whether a link may carry a timeout and retries: it is a request (Request / response), over any
 * protocol but messaging (a query to a database waits as a call does). Munkee generates nothing,
 * so the HTTP, HTTPS and gRPC limit of the generator no longer applies. Which links offer them is
 * `studioLinkTimeLimits`.
 */
export function studioAllowsRequestPolicies(protocol: string, interaction: string) {
  return (
    interaction === studioInteractionSchema.enum["Request / response"] && protocol !== "Messaging"
  );
}
export const studioAccessSchema = z.enum([
  "Service identity",
  "User identity",
  "Public",
  "Private network",
]);
export const studioActionSchema = z.string().trim().min(1).max(studioLimits.action);
export const studioChannelUseSchema = z.enum(["publish", "consume"]);
export const studioRetryModeSchema = z.enum(["unspecified", "none", "fixed"]);
export const studioRetrySchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal(studioRetryModeSchema.enum.unspecified) }),
  z.strictObject({ mode: z.literal(studioRetryModeSchema.enum.none) }),
  z.strictObject({
    mode: z.literal(studioRetryModeSchema.enum.fixed),
    attempts: boundedInteger(studioLimits.attempts),
    /** Absent when the design gives the number of tries but not the wait between them. */
    delayMs: boundedInteger(studioLimits.delayMs).optional(),
  }),
]);
export const studioConnectionSettingsSchema = z.strictObject({
  timeoutMs: boundedInteger(studioLimits.timeoutMs).optional(),
  retry: studioRetrySchema.optional(),
  channelUse: studioChannelUseSchema.optional(),
});
export type StudioConnectionSettings = z.infer<typeof studioConnectionSettingsSchema>;
export const studioOwnerSchema = z.strictObject({
  kind: z.enum(["element", "package"]),
  id: idSchema,
});
export type StudioOwner = z.infer<typeof studioOwnerSchema>;
/**
 * Stored settings as they read today: a coded kind's language outside its pair (or none) reads as
 * the kind's default, and a gateway's language is dropped. The one place stored designs are
 * normalised, beside the entry lane. Commands still parse settings strictly and refuse the rest.
 */
export function normalizeStoredStudioSettings(value: unknown): unknown {
  if (!value || typeof value !== "object" || !("kind" in value)) return value;
  const kind = value.kind;
  if (kind === "gateway" && "language" in value) {
    const { language: _dropped, ...rest } = value;
    return rest;
  }
  if (typeof kind !== "string" || !Object.hasOwn(studioKindLanguages, kind)) return value;
  const pair: readonly string[] = studioKindLanguages[kind as StudioCodedKind];
  const language = "language" in value ? value.language : undefined;
  return typeof language === "string" && pair.includes(language)
    ? value
    : { ...value, language: pair[0] };
}
export const studioElementBindingSchema = z
  .strictObject({
    element: idSchema,
    definition: definitionRefSchema,
    settings: z.preprocess(normalizeStoredStudioSettings, studioSettingsSchema),
    owner: studioOwnerSchema.optional(),
    /** The designer's note on this tile (`note.ts`). */
    note: noteSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (studioDefinitionStatus(value.definition, value.settings.kind) === "kind-mismatch")
      ctx.addIssue({
        code: "custom",
        path: ["definition", "id"],
        message: "Definition kind must match settings kind.",
      });
    if (value.owner && !studioResourceKinds.some((kind) => kind === value.settings.kind))
      ctx.addIssue({
        code: "custom",
        path: ["owner"],
        message: "Only logical resources can have an owner.",
      });
    if (value.settings.kind === "queue" && !value.owner)
      ctx.addIssue({
        code: "custom",
        path: ["owner"],
        message: "A queue requires an application or package owner.",
      });
  });
export type StudioElementBinding = z.infer<typeof studioElementBindingSchema>;
export const studioPackageSchema = z.strictObject({
  id: idSchema,
  name: z.string().trim().min(1).max(studioLimits.name),
  description: z.string().trim().max(studioLimits.description),
  members: z.array(idSchema).min(studioLimits.members.min).max(studioLimits.members.max),
});
export type StudioPackage = z.infer<typeof studioPackageSchema>;
export const studioConnectionBindingSchema = z.strictObject({
  connection: idSchema,
  settings: studioConnectionSettingsSchema,
  /** The designer's note on this link (`note.ts`). */
  note: noteSchema.optional(),
});
export type StudioConnectionBinding = z.infer<typeof studioConnectionBindingSchema>;
/** The actor's two lanes: download (receive, view, consume) above, upload (create, post) below. */
export const studioLanes = ["download", "upload"] as const;
export const studioLaneSchema = z.enum(studioLanes);
export type StudioLane = z.infer<typeof studioLaneSchema>;
/**
 * A link from the actor (the user, always present and never stored) to a tile, carrying one lane.
 * A tile has at most one entry in each lane: a tile both actions reach directly has two, one from
 * each. Which kinds may be entries and how many each lane holds are lane rules
 * (`studio-lanes.ts`). Designs stored while an entry could start both lanes (`lane: "both"`) read
 * that entry as `download`, as they always have.
 */
export const studioEntrySchema = z.strictObject({
  id: idSchema,
  lane: z.preprocess((lane) => (lane === "both" ? "download" : lane), studioLaneSchema),
  element: idSchema,
  /** The designer's note on this entry (`note.ts`). */
  note: noteSchema.optional(),
});
export type StudioEntry = z.infer<typeof studioEntrySchema>;
/**
 * What the user does in a lane: at most one action per lane, drawn as an action tile between the
 * user and the lane's entries. The user links only to its actions; an entry links an action to a
 * tile. `name` is the one large word on the tile ("Watch", "Publish").
 */
export const studioLaneActionNameSchema = z
  .string()
  .trim()
  .min(1, "Name the action with a word.")
  .max(studioLimits.actionName, `Use ${studioLimits.actionName} characters or fewer.`);
export const studioLaneActionSchema = z.strictObject({
  lane: studioLaneSchema,
  name: studioLaneActionNameSchema,
  /** The designer's note on this action (`note.ts`). */
  note: noteSchema.optional(),
});
export type StudioLaneAction = z.infer<typeof studioLaneActionSchema>;
/** Each lane's action name when none is given: the user consumes (download) or produces (upload). */
export const studioActionDefaults: Record<StudioLane, string> = {
  download: "Consume",
  upload: "Produce",
};
/**
 * The design's actions in lane order: the stored ones, plus one with the default name for each
 * lane that has entries but no action. Designs stored before actions read this way, and the
 * model's parse stores it.
 */
export function studioActions(
  studio:
    | { actions?: readonly StudioLaneAction[]; entries?: readonly { lane: StudioLane }[] }
    | undefined,
): StudioLaneAction[] {
  return studioLanes.flatMap((lane) => {
    const stored = studio?.actions?.find((action) => action.lane === lane);
    if (stored) return [{ ...stored }];
    return studio?.entries?.some((entry) => entry.lane === lane)
      ? [{ lane, name: studioActionDefaults[lane] }]
      : [];
  });
}
export const studioModelSchema = z
  .strictObject({
    version: z.literal(1, { error: "Unsupported studio version; only version 1 is supported." }),
    origin: z
      .strictObject({
        example: definitionRefSchema,
        goalManifestSha256: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .optional(),
    elements: z.array(studioElementBindingSchema).max(studioLimits.elements),
    packages: z.array(studioPackageSchema).max(studioLimits.packages),
    connections: z.array(studioConnectionBindingSchema).max(studioLimits.connections),
    /** Optional so version-1 documents without components read unchanged. */
    components: z.array(studioComponentSchema).max(studioComponentLimits.components).optional(),
    componentConnections: z
      .array(studioComponentConnectionSchema)
      .max(studioComponentLimits.componentConnections)
      .optional(),
    /** Optional so documents made before lanes read unchanged. */
    entries: z.array(studioEntrySchema).max(studioLimits.connections).optional(),
    /** Optional so documents made before actions read; a lane with entries gains its action. */
    actions: z.array(studioLaneActionSchema).optional(),
    /**
     * Answers to the design's questions (`question-answer.ts`), by key. Kept when a question no
     * longer arises, so it is answered again if it comes back.
     */
    answers: z.array(questionAnswerSchema).max(questionAnswerLimit).optional(),
  })
  .superRefine((value, ctx) => {
    const unique = (items: string[], collection: string, field: string) => {
      const seen = new Set<string>();
      items.forEach((id, index) => {
        if (seen.has(id))
          ctx.addIssue({
            code: "custom",
            path: [collection, index, field],
            message: `Duplicate identity or binding: ${id}.`,
          });
        seen.add(id);
      });
    };
    unique(
      value.elements.map((item) => item.element),
      "elements",
      "element",
    );
    unique(
      (value.answers ?? []).map((item) => item.key),
      "answers",
      "key",
    );
    unique(
      value.connections.map((item) => item.connection),
      "connections",
      "connection",
    );
    unique(
      value.packages.map((item) => item.id),
      "packages",
      "id",
    );
    unique(
      (value.components ?? []).map((item) => item.id),
      "components",
      "id",
    );
    unique(
      (value.componentConnections ?? []).map((item) => item.id),
      "componentConnections",
      "id",
    );
    unique(
      (value.entries ?? []).map((item) => item.id),
      "entries",
      "id",
    );
    const members = new Set<string>();
    value.packages.forEach((item, index) => {
      item.members.forEach((id, memberIndex) => {
        if (members.has(id))
          ctx.addIssue({
            code: "custom",
            path: ["packages", index, "members", memberIndex],
            message: `Application ${id} can belong to only one package, once.`,
          });
        members.add(id);
      });
    });
    for (const lane of studioLanes) {
      const count = value.actions?.filter((action) => action.lane === lane).length ?? 0;
      if (count > 1)
        ctx.addIssue({
          code: "custom",
          path: ["actions"],
          message: `Each lane has one action; the ${lane} lane has ${count}.`,
        });
    }
  })
  // A lane with entries but no action (stored before actions) gains one with the default name.
  .transform((value) => {
    const actions = studioActions(value);
    return actions.length || value.actions ? { ...value, actions } : value;
  });
export type StudioModel = z.infer<typeof studioModelSchema>;
