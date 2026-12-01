/** Immutable design vocabulary. Nothing in this catalog is an executable template. */
import type { Classification } from "./architecture-choices.ts";
import type {
  DefinitionRef,
  StudioCodedKind,
  StudioConnectionSettings,
  StudioKind,
  StudioSettings,
  StudioSettingsByKind,
} from "./studio-model.ts";
import {
  createStudioSettings,
  listedProvidersFor,
  studioAccessSchema,
  studioAllowsRequestPolicies,
  studioAutoscaleSignalSchema,
  studioBillingProviderSchema,
  studioBrowserProviderSchema,
  studioCacheEngineSchema,
  studioCacheEvictionSchema,
  studioCacheProviders,
  studioCacheTopologySchema,
  studioCdnImageResizingSchema,
  studioCdnProviderSchema,
  studioCdnRedirectCachingSchema,
  studioChannelUseSchema,
  studioDatabaseBackupsSchema,
  studioDatabaseCopiesSchema,
  studioDatabaseEngineSchema,
  studioDatabasePrimaryStopsSchema,
  studioDatabaseProviders,
  studioDatabaseSplitSchema,
  studioDefinitionRef,
  studioDeliverySchema,
  studioExecutionSchema,
  studioExposureSchema,
  studioExternalCategorySchema,
  studioExternalProviderSchema,
  studioGatewayProviderSchema,
  studioGatewayRoutingSchema,
  studioHostSchema,
  studioIdentityProviderSchema,
  studioInteractionSchema,
  studioKindLanguages,
  studioLimits,
  studioNotificationProviderSchema,
  studioObjectAccessSchema,
  studioObjectStoreProviderSchema,
  studioProtocolSchema,
  studioQueueModeSchema,
  studioQueueProviderSchema,
  studioRetryModeSchema,
  studioSearchEngineSchema,
  studioSearchProviders,
  studioSettingsSchemas,
  studioUploadTransferSchema,
} from "./studio-model.ts";
import {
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
  studioProductOrder,
  studioQueueProducts,
  studioSearchEngineProducts,
  studioSearchProviderProducts,
} from "./studio-products.ts";

type UnionKeys<T> = T extends unknown ? keyof T : never;
type ValueAt<T, P extends PropertyKey> = T extends unknown
  ? P extends keyof T
    ? T[P]
    : never
  : never;
export type StudioFieldGroup = "General" | "Options" | "Connections";
export type StudioVisual = {
  /** A StudioIcon glyph name (the web app's `STUDIO_GLYPHS`); no external image or logo request. */
  icon: string;
  /** Existing adaptive data-family theme color, including its dark-mode value. */
  color: "api" | "client" | "worker" | "data" | "messaging" | "external" | "generic";
  shape:
    | "service"
    | "browser"
    | "worker"
    | "cylinder"
    | "stack"
    | "channel"
    | "integration"
    | "box";
};
export type StudioChoice<V extends string = string> = { value: V; label: string };
type FieldBase = { label: string; group: StudioFieldGroup; help?: string; optional?: boolean };
type SettingCondition<K extends StudioKind> = {
  [P in Exclude<UnionKeys<StudioSettingsByKind[K]>, "kind"> & string]: {
    path: `settings.${P}`;
    equals: Extract<ValueAt<StudioSettingsByKind[K], P>, string>;
  };
}[Exclude<UnionKeys<StudioSettingsByKind[K]>, "kind"> & string];
export type StudioReference =
  | { target: "application"; excludeSelf?: true }
  | { target: "owner"; required: boolean }
  | { target: "origin"; kinds: readonly ["application", "object-store"] }
  | { target: "connection"; resource: "database" | "cache"; direction: "outgoing" };
type SettingField<K extends StudioKind> = {
  [P in Exclude<UnionKeys<StudioSettingsByKind[K]>, "kind"> & string]: FieldBase & {
    path: `settings.${P}`;
    when?: SettingCondition<K>;
  } & (
      | {
          control: "select";
          choices: readonly StudioChoice<Extract<ValueAt<StudioSettingsByKind[K], P>, string>>[];
          compatibility?: "engine";
        }
      | (Extract<ValueAt<StudioSettingsByKind[K], P>, number> extends never
          ? never
          : { control: "integer"; min: number; max: number; unit?: string })
      | (P extends "servedBy" | "origin" | "lookupStoreConnection" | "lookupCacheConnection"
          ? { control: "reference"; reference: StudioReference }
          : never)
    );
}[Exclude<UnionKeys<StudioSettingsByKind[K]>, "kind"> & string];
export type StudioCanonicalField = FieldBase & {
  path: "element.name" | "element.description";
  control: "text";
  min: number;
  max: number;
};
export type StudioElementField<K extends StudioKind = StudioKind> =
  | StudioCanonicalField
  | (FieldBase & {
      path: "owner";
      control: "reference";
      reference: Extract<StudioReference, { target: "owner" }>;
    })
  | SettingField<K>;
export type StudioDefinition<K extends StudioKind = StudioKind> = {
  id: `studio-${K}`;
  version: "1.0.0";
  kind: K;
  name: string;
  /**
   * The short kind label a tile shows under its name ("Service", "Worker", "Search index"). A
   * queue's depends on its mode (`studioKindLabel`); its own is the default, "Topic".
   */
  label: string;
  creationName: string;
  description: string;
  classification: Readonly<Pick<Classification, "kind">>;
  role: "application" | "browser" | "worker" | "data" | "messaging" | "integration";
  visual: Readonly<StudioVisual>;
  settingsSchema: (typeof studioSettingsSchemas)[K];
  defaults: Readonly<StudioSettingsByKind[K]>;
  /** Render through studioFieldGroups to apply conditions and engine/provider compatibility. */
  fields: readonly StudioElementField<K>[];
  /** Concrete graph reference selectors are field metadata, never inferred graph creation. */
  relationships: readonly (
    | "calls"
    | "uses-resource"
    | "publish"
    | "consume"
    | "origin"
    | "served-by"
  )[];
  c4bObligations: readonly string[];
  /** Reserved for a separately authorized exact runtime resolver. Always absent here. */
  runtimeSupport?: never;
};

const labels: Readonly<Record<string, string>> = {
  unspecified: "Unspecified",
  docker: "Docker",
  managed: "Managed",
  typescript: "TypeScript",
  javascript: "JavaScript",
  python: "Python",
  go: "Go",
  java: "Java",
  csharp: "C#",
  rust: "Rust",
  internal: "Internal",
  public: "Public",
  private: "Private",
  standalone: "Standalone",
  bundled: "Bundled",
  "cloudflare-workers": "Cloudflare Workers",
  aws: "AWS",
  "google-cloud": "Google Cloud",
  external: "External",
  cloudflare: "Cloudflare",
  stripe: "Stripe",
  resend: "Resend",
  "aws-ses": "Amazon SES",
  oidc: "Keycloak",
  auth0: "Auth0",
  "path-prefix": "Path prefix",
  "host-name": "Host name",
  envoy: "Envoy",
  kong: "Kong",
  nginx: "NGINX",
  traefik: "Traefik",
  "aws-api-gateway": "Amazon API Gateway",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  sqlite: "SQLite",
  mongodb: "MongoDB",
  clickhouse: "ClickHouse",
  "self-hosted": "Self-hosted",
  neon: "Neon",
  supabase: "Supabase",
  "cloudflare-d1": "Cloudflare D1",
  "redis-compatible": "Redis-compatible",
  memcached: "Memcached",
  upstash: "Upstash",
  "work-queue": "Work queue",
  topic: "Topic",
  "cloudflare-queues": "Cloudflare Queues",
  "cloudflare-r2": "Cloudflare R2",
  "aws-s3": "Amazon S3",
  "google-cloud-storage": "Google Cloud Storage",
  opensearch: "OpenSearch",
  elasticsearch: "Elasticsearch",
  meilisearch: "Meilisearch",
  "aws-cloudfront": "Amazon CloudFront",
  "google-cloud-cdn": "Google Cloud CDN",
  generic: "Generic",
  payments: "Payments",
  email: "Email",
  identity: "Identity",
  recognition: "Recognition",
  workflow: "Workflow",
  none: "None",
  fixed: "Fixed",
  disabled: "Disabled",
  "on-request": "On request",
  publish: "Publish",
  consume: "Consume",
  "signed-url": "Signed URLs to storage",
  tus: "Through the service (tus)",
};
const choices = <V extends string>(values: readonly V[], names = labels): StudioChoice<V>[] =>
  values.map((value) => ({ value, label: names[value] ?? labels[value] ?? value }));
/**
 * A product setting's choices in the order the Studio shows them (`studioProductOrder`):
 * Unspecified and Self-hosted, the products alphabetically, then External.
 */
const productChoices = <V extends string>(
  values: readonly V[],
  names: Readonly<Record<string, string>>,
): StudioChoice<V>[] => studioProductOrder(choices(values, names));
/**
 * A queue's Self-hosted reads "Self-hosted", like every other list's: it once read "Self-hosted
 * RabbitMQ", which put one broker above the rest, and RabbitMQ is listed with the others.
 */
const queueNames = studioQueueProducts;
/** Every listed outside API's words, of any category. */
const externalApiNames: Readonly<Record<string, string>> = Object.assign(
  {},
  ...Object.values(studioExternalApiProducts),
);
const general: readonly StudioCanonicalField[] = [
  {
    path: "element.name",
    label: "Name",
    group: "General",
    control: "text",
    min: 1,
    max: studioLimits.name,
  },
  {
    path: "element.description",
    label: "Purpose",
    group: "General",
    control: "text",
    min: 0,
    max: studioLimits.description,
    optional: true,
  },
];
const execution = {
  path: "settings.execution",
  label: "Execution",
  group: "General",
  control: "select",
  choices: choices(studioExecutionSchema.options),
  help: "Execution intent; no deployment is started.",
} as const;
const host = {
  path: "settings.host",
  label: "Host",
  group: "Options",
  control: "select",
  choices: productChoices(studioHostSchema.options, studioHostProducts),
  when: { path: "settings.execution", equals: "managed" },
} as const;
/** A coded kind's execution, its two languages (default first) and host. */
const codedApplication = (kind: StudioCodedKind) =>
  [
    execution,
    {
      path: "settings.language",
      label: "Language",
      group: "General",
      control: "select",
      choices: choices(studioKindLanguages[kind]),
      help: "Language intent only; it selects no runtime or template.",
    },
    host,
  ] as const;
const exposure = {
  path: "settings.exposure",
  label: "Exposure",
  group: "General",
  control: "select",
  choices: choices(studioExposureSchema.options),
  help: "Network intent; this does not establish authentication or authorization.",
} as const;
const frontDoor = {
  path: "settings.frontDoor",
  label: "Front door",
  group: "General",
  control: "select",
  choices: choices(["required", "none"] as const),
  when: { path: "settings.exposure", equals: "public" },
  help: "Require the front door's signed stamp before public requests. Saved designs without this field use none.",
} as const;
const owner = (required = false) =>
  ({
    path: "owner",
    label: "Owner",
    group: "General",
    control: "reference",
    optional: !required,
    reference: { target: "owner", required },
  }) as const;
const applicationClassification = { kind: "Application" } as const;
const dataClassification = { kind: "Data store" } as const;
const externalClassification = { kind: "External system" } as const;
const integrationObligation =
  "Provider adapters, credentials and product-specific integration remain C4b until an exact runtime and evidence are supplied.";
const applicationObligations = [
  "Application behavior and packaging require a separately implemented exact runtime template.",
  integrationObligation,
];

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function define<K extends StudioKind>(
  kind: K,
  metadata: Omit<
    StudioDefinition<NoInfer<K>>,
    "id" | "version" | "kind" | "settingsSchema" | "defaults" | "runtimeSupport"
  >,
): StudioDefinition<K> {
  // Zod schemas own internal caches; immutable metadata is frozen without freezing those validators.
  const ref = studioDefinitionRef(kind);
  return Object.freeze({
    ...freeze(metadata),
    id: ref.id as `studio-${K}`,
    version: "1.0.0",
    kind,
    settingsSchema: studioSettingsSchemas[kind],
    defaults: freeze(createStudioSettings(kind)),
  });
}

export const studioDefinitions = Object.freeze({
  service: define("service", {
    name: "Microservice",
    label: "Service",
    creationName: "Microservice",
    description: "Handles requests for one part of the application.",
    classification: applicationClassification,
    role: "application",
    visual: { icon: "server", color: "api", shape: "service" },
    fields: [...general, ...codedApplication("service"), exposure, frontDoor],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: applicationObligations,
  }),
  browser: define("browser", {
    name: "Browser app",
    label: "Browser app",
    creationName: "Browser app",
    description: "Runs the user interface in a web browser.",
    classification: applicationClassification,
    role: "browser",
    visual: { icon: "browser", color: "client", shape: "browser" },
    fields: [
      ...general,
      {
        path: "settings.delivery",
        label: "Delivery",
        group: "General",
        control: "select",
        choices: choices(studioDeliverySchema.options),
      },
      {
        path: "settings.provider",
        label: "Hosting provider",
        group: "Options",
        control: "select",
        choices: productChoices(studioBrowserProviderSchema.options, studioBrowserProducts),
        when: { path: "settings.delivery", equals: "standalone" },
      },
      {
        path: "settings.servedBy",
        label: "Served by",
        group: "Connections",
        control: "reference",
        optional: true,
        reference: { target: "application", excludeSelf: true },
        when: { path: "settings.delivery", equals: "bundled" },
        help: "Select the actual serving application; a package is not a deployment.",
      },
    ],
    relationships: ["calls", "served-by"],
    c4bObligations: applicationObligations,
  }),
  worker: define("worker", {
    name: "Worker service",
    label: "Worker",
    creationName: "Worker service",
    description: "Handles messages or runs scheduled jobs in the background.",
    classification: applicationClassification,
    role: "worker",
    visual: { icon: "gear", color: "worker", shape: "worker" },
    fields: [
      ...general,
      ...codedApplication("worker"),
      {
        path: "settings.concurrency",
        label: "Concurrency",
        group: "Options",
        control: "integer",
        ...studioLimits.concurrency,
        optional: true,
        help: "Design setting; no throughput or scaling guarantee.",
      },
    ],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: applicationObligations,
  }),
  billing: define("billing", {
    name: "Billing",
    label: "Billing",
    creationName: "Billing",
    description: "Handles payments through a payment provider.",
    classification: applicationClassification,
    role: "application",
    visual: { icon: "card", color: "api", shape: "service" },
    fields: [
      ...general,
      ...codedApplication("billing"),
      exposure,
      frontDoor,
      {
        path: "settings.provider",
        label: "Payment provider",
        group: "Options",
        control: "select",
        choices: productChoices(studioBillingProviderSchema.options, studioPaymentProducts),
      },
    ],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: [
      ...applicationObligations,
      "Payment callbacks and project-specific billing policy require C4b; no plans, trials or entitlements are supplied.",
    ],
  }),
  redirect: define("redirect", {
    name: "Redirect",
    label: "Redirect",
    creationName: "Redirect",
    description: "Looks up a destination and sends the visitor there.",
    classification: applicationClassification,
    role: "application",
    visual: { icon: "turn", color: "api", shape: "service" },
    fields: [
      ...general,
      ...codedApplication("redirect"),
      exposure,
      frontDoor,
      {
        path: "settings.lookupStoreConnection",
        label: "Lookup store",
        group: "Connections",
        control: "reference",
        optional: true,
        reference: { target: "connection", resource: "database", direction: "outgoing" },
      },
      {
        path: "settings.lookupCacheConnection",
        label: "Lookup cache",
        group: "Connections",
        control: "reference",
        optional: true,
        reference: { target: "connection", resource: "cache", direction: "outgoing" },
      },
    ],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: [
      ...applicationObligations,
      "Redirect, short-code and expiry behavior require an exact template or project-owned C4b implementation.",
    ],
  }),
  notification: define("notification", {
    name: "Notifications",
    label: "Notifications",
    creationName: "Notifications",
    description: "Sends notifications through a delivery provider.",
    classification: applicationClassification,
    role: "application",
    visual: { icon: "bell", color: "api", shape: "service" },
    fields: [
      ...general,
      ...codedApplication("notification"),
      exposure,
      frontDoor,
      {
        path: "settings.provider",
        label: "Delivery provider",
        group: "Options",
        control: "select",
        choices: productChoices(
          studioNotificationProviderSchema.options,
          studioNotificationProducts,
        ),
      },
    ],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: [
      ...applicationObligations,
      "Sender verification, email content and recipient rules remain integration/application work.",
    ],
  }),
  identity: define("identity", {
    name: "Identity",
    label: "Identity",
    creationName: "Identity",
    description: "Signs users in and issues tokens that services can verify.",
    classification: applicationClassification,
    role: "application",
    visual: { icon: "key", color: "api", shape: "service" },
    fields: [
      ...general,
      ...codedApplication("identity"),
      exposure,
      frontDoor,
      {
        path: "settings.provider",
        label: "Identity provider",
        group: "Options",
        control: "select",
        choices: productChoices(studioIdentityProviderSchema.options, studioIdentityProducts),
        help: "Keycloak runs locally. Auth0 uses your registered tenant and applications.",
      },
    ],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: [
      ...applicationObligations,
      "Identity integration does not supply application authorization, role or tenant policy.",
    ],
  }),
  uploads: define("uploads", {
    name: "Uploads",
    label: "Uploads",
    creationName: "Uploads",
    description: "Accepts large files and stores them in object storage.",
    classification: applicationClassification,
    role: "application",
    visual: { icon: "cloud-up", color: "api", shape: "service" },
    fields: [
      ...general,
      ...codedApplication("uploads"),
      exposure,
      frontDoor,
      {
        path: "settings.transfer",
        label: "Transfer",
        group: "Options",
        control: "select",
        choices: choices(studioUploadTransferSchema.options),
        help: "Signed URLs: the client sends parts straight to storage and the service completes the multipart upload. Through the service: resumable uploads with the tus protocol (tusd or @tus/server).",
      },
    ],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: [
      ...applicationObligations,
      "Upload limits, accepted file types and who may upload remain application work; no bucket, signing key or upload server is provisioned.",
    ],
  }),
  gateway: define("gateway", {
    name: "Gateway",
    label: "Gateway",
    creationName: "Gateway",
    description: "Routes incoming requests to the right service.",
    classification: applicationClassification,
    role: "application",
    visual: { icon: "fork", color: "api", shape: "service" },
    fields: [
      ...general,
      execution,
      host,
      exposure,
      frontDoor,
      {
        path: "settings.routing",
        label: "Routing",
        group: "Options",
        control: "select",
        choices: choices(studioGatewayRoutingSchema.options),
        help: "Routing intent; individual routes are not authored here.",
      },
      {
        path: "settings.provider",
        label: "Gateway product",
        group: "Options",
        control: "select",
        choices: productChoices(studioGatewayProviderSchema.options, studioGatewayProducts),
      },
    ],
    relationships: ["calls", "uses-resource", "publish", "consume"],
    c4bObligations: [
      ...applicationObligations,
      "Route tables, authentication offload and gateway product configuration require an exact template or C4b work.",
    ],
  }),
  database: define("database", {
    name: "Database",
    label: "Database",
    creationName: "Database",
    description: "Stores the records that services read and update.",
    classification: dataClassification,
    role: "data",
    visual: { icon: "cylinder", color: "data", shape: "cylinder" },
    fields: [
      ...general,
      owner(),
      {
        path: "settings.engine",
        label: "Engine",
        group: "Options",
        control: "select",
        choices: productChoices(studioDatabaseEngineSchema.options, studioDatabaseEngineProducts),
      },
      {
        path: "settings.provider",
        label: "Provider",
        group: "Options",
        control: "select",
        choices: productChoices(
          [...new Set(Object.values(studioDatabaseProviders).flat())],
          studioDatabaseProviderProducts,
        ),
        compatibility: "engine",
      },
    ],
    relationships: ["uses-resource"],
    c4bObligations: [
      integrationObligation,
      "Data models, queries and migrations require template-owned contracts or C4b; this selection provisions no store.",
    ],
  }),
  cache: define("cache", {
    name: "Cache",
    label: "Cache",
    creationName: "Cache",
    description: "Keeps copies of data so a service can read them quickly.",
    classification: dataClassification,
    role: "data",
    visual: { icon: "bolt", color: "data", shape: "stack" },
    fields: [
      ...general,
      owner(),
      {
        path: "settings.engine",
        label: "Engine",
        group: "Options",
        control: "select",
        choices: productChoices(studioCacheEngineSchema.options, studioCacheEngineProducts),
      },
      {
        path: "settings.provider",
        label: "Provider",
        group: "Options",
        control: "select",
        choices: productChoices(
          [...new Set(Object.values(studioCacheProviders).flat())],
          studioCacheProviderProducts,
        ),
        compatibility: "engine",
      },
      {
        path: "settings.ttlSeconds",
        label: "Cache lifetime",
        group: "Options",
        control: "integer",
        ...studioLimits.ttlSeconds,
        unit: "seconds",
        optional: true,
        help: "How long a cached copy can be used before the service needs a fresh one.",
      },
    ],
    relationships: ["uses-resource"],
    c4bObligations: [
      integrationObligation,
      "Cache integration, invalidation and source-of-truth fallback require implementation.",
    ],
  }),
  queue: define("queue", {
    name: "Message channel",
    label: "Topic",
    creationName: "Queue",
    description:
      "Carries messages from the services that send them to the workers that process them.",
    classification: dataClassification,
    role: "messaging",
    visual: { icon: "channel", color: "messaging", shape: "channel" },
    fields: [
      ...general,
      owner(true),
      {
        path: "settings.mode",
        label: "Mode",
        group: "Options",
        control: "select",
        choices: choices(studioQueueModeSchema.options),
      },
      {
        path: "settings.provider",
        label: "Provider",
        group: "Options",
        control: "select",
        choices: productChoices(studioQueueProviderSchema.options, queueNames),
      },
      {
        path: "settings.retentionSeconds",
        label: "Retention",
        group: "Options",
        control: "integer",
        ...studioLimits.retentionSeconds,
        unit: "seconds",
        optional: true,
        help: "Technical channel retention; provider feasibility remains unresolved.",
      },
    ],
    relationships: ["publish", "consume"],
    c4bObligations: [
      integrationObligation,
      "Broker product, delivery guarantees, retries, deduplication and provisioning require implementation; no exactly-once guarantee is implied.",
    ],
  }),
  "object-store": define("object-store", {
    name: "Object storage",
    label: "Object storage",
    creationName: "Object storage",
    description: "Stores files such as photos, videos and uploads.",
    classification: dataClassification,
    role: "data",
    visual: { icon: "bucket", color: "data", shape: "stack" },
    fields: [
      ...general,
      owner(),
      {
        path: "settings.provider",
        label: "Provider",
        group: "Options",
        control: "select",
        choices: productChoices(studioObjectStoreProviderSchema.options, studioObjectStoreProducts),
      },
      {
        path: "settings.access",
        label: "Access",
        group: "Options",
        control: "select",
        choices: choices(studioObjectAccessSchema.options),
      },
    ],
    relationships: ["uses-resource", "origin"],
    c4bObligations: [
      integrationObligation,
      "Access intent does not create buckets, signing behavior or an upload workflow.",
    ],
  }),
  search: define("search", {
    name: "Search index",
    label: "Search index",
    creationName: "Search index",
    description: "Keeps a searchable copy of data.",
    classification: dataClassification,
    role: "data",
    visual: { icon: "magnifier", color: "data", shape: "cylinder" },
    fields: [
      ...general,
      owner(),
      {
        path: "settings.engine",
        label: "Engine",
        group: "Options",
        control: "select",
        choices: productChoices(studioSearchEngineSchema.options, studioSearchEngineProducts),
      },
      {
        path: "settings.provider",
        label: "Provider",
        group: "Options",
        control: "select",
        choices: productChoices(
          [...new Set(Object.values(studioSearchProviders).flat())],
          studioSearchProviderProducts,
        ),
        compatibility: "engine",
        help: "Hosting/integration intent; this is not managed engine compatibility certification.",
      },
    ],
    relationships: ["uses-resource"],
    c4bObligations: [
      integrationObligation,
      "Index definitions, indexing, query behavior and relevance require implementation.",
    ],
  }),
  cdn: define("cdn", {
    name: "CDN",
    label: "CDN",
    creationName: "CDN",
    description: "Serves copies of content close to the people requesting it.",
    classification: externalClassification,
    role: "integration",
    visual: { icon: "globe", color: "external", shape: "integration" },
    fields: [
      ...general,
      {
        path: "settings.provider",
        label: "Provider",
        group: "Options",
        control: "select",
        choices: productChoices(studioCdnProviderSchema.options, studioCdnProducts),
      },
      {
        path: "settings.imageResizing",
        label: "Image resizing",
        group: "Options",
        control: "select",
        optional: true,
        choices: choices(studioCdnImageResizingSchema.options),
        help: "On request: the CDN resizes images from the origin per request and caches each size; the origin keeps only originals.",
      },
      {
        path: "settings.origin",
        label: "Origin",
        group: "Connections",
        control: "reference",
        optional: true,
        reference: { target: "origin", kinds: ["application", "object-store"] },
      },
    ],
    relationships: ["origin"],
    c4bObligations: [
      integrationObligation,
      "Origin wiring, domains, TLS and cache rules are not provisioned.",
    ],
  }),
  "external-api": define("external-api", {
    name: "External API",
    label: "External API",
    creationName: "External API",
    description: "A service your application calls, such as Stripe.",
    classification: externalClassification,
    role: "integration",
    visual: { icon: "plug", color: "external", shape: "integration" },
    fields: [
      ...general,
      {
        path: "settings.category",
        label: "Category",
        group: "Options",
        control: "select",
        choices: choices(studioExternalCategorySchema.options),
      },
      {
        path: "settings.provider",
        label: "Provider",
        group: "Options",
        control: "select",
        choices: productChoices(studioExternalProviderSchema.options, externalApiNames),
      },
    ],
    relationships: ["calls"],
    c4bObligations: [
      integrationObligation,
      "Request/response mapping, callbacks and failure behavior remain explicit C4b integration work.",
    ],
  }),
});

/**
 * The kind label a tile shows: its kind's `label`, except a message channel's, which is **Queue**
 * when its mode is a work queue and **Topic** otherwise (the generation contract's default mode).
 * A queue gives each message to one consumer; a topic copies it to every subscriber.
 */
export function studioKindLabel(settings: StudioSettings): string {
  if (settings.kind === "queue" && settings.mode === "work-queue") return "Queue";
  return studioDefinitions[settings.kind].label;
}

/**
 * The settings that name a ready-made product, engine or provider, by kind, in the order a tile
 * shows them. Each takes one of its listed values or a name the designer types
 * (`studioProductSchema`). An application's Host is one only while its execution is managed.
 */
export const studioProductSettings: Readonly<
  Partial<Record<StudioKind, readonly ("engine" | "provider" | "host")[]>>
> = {
  service: ["host"],
  worker: ["host"],
  billing: ["provider", "host"],
  redirect: ["host"],
  notification: ["provider", "host"],
  identity: ["provider", "host"],
  uploads: ["host"],
  gateway: ["provider", "host"],
  browser: ["provider"],
  database: ["engine", "provider"],
  cache: ["engine", "provider"],
  queue: ["provider"],
  "object-store": ["provider"],
  search: ["engine", "provider"],
  cdn: ["provider"],
  "external-api": ["provider"],
};
/**
 * A typed product name as a product setting stores it: the listed value it names, by value or
 * label in any case and spacing ("Amazon S3" → `aws-s3`, "envoy" → `envoy`), or else the name as
 * typed, without surrounding spaces.
 */
export function studioProductValue(kind: StudioKind, key: string, typed: string): string {
  const fold = (text: string) =>
    text
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, "-");
  const field = studioDefinitions[kind].fields.find((item) => item.path === `settings.${key}`);
  const choices = field?.control === "select" ? field.choices : [];
  const wanted = fold(typed);
  return (
    choices.find((choice) => fold(choice.value) === wanted || fold(choice.label) === wanted)
      ?.value ?? typed.trim()
  );
}
/** Listed values that say how or where, not which product, so a tile doesn't show them. */
const unnamedProducts = new Set(["unspecified", "external", "self-hosted"]);
/** A product setting's value in words: its listed label, or the name as the designer typed it. */
export function studioProductLabel(settings: StudioSettings, key: string): string | undefined {
  const value = (settings as unknown as Record<string, unknown>)[key];
  if (typeof value !== "string") return undefined;
  const field = studioDefinitions[settings.kind].fields.find(
    (item) => item.path === `settings.${key}`,
  );
  const listed =
    field?.control === "select"
      ? field.choices.find((choice) => choice.value === value)
      : undefined;
  return listed?.label ?? value;
}
/**
 * The products, engines and providers a tile names, listed or typed, in the same words
 * (["PostgreSQL", "Neon"], ["HAProxy"]). Unspecified, External and Self-hosted name no product.
 */
export function studioTileProducts(settings: StudioSettings): string[] {
  return (studioProductSettings[settings.kind] ?? []).flatMap((key) => {
    const value = (settings as unknown as Record<string, unknown>)[key];
    if (typeof value !== "string" || unnamedProducts.has(value)) return [];
    const label = studioProductLabel(settings, key);
    return label ? [label] : [];
  });
}
/**
 * Its kind label (`studioKindLabel`) and then its products on one line ("Gateway · HAProxy",
 * "Database · PostgreSQL · Neon"), as a container's header and chat say it.
 */
export function studioTileLabel(settings: StudioSettings): string {
  return [studioKindLabel(settings), ...studioTileProducts(settings)].join(" · ");
}

/**
 * Performance descriptors, kept outside `definition.fields`; the inspector appends them to Options.
 * Every field is optional: an empty input means unspecified and is never filled on read.
 */
export type StudioPerformanceField = FieldBase & {
  path: `settings.${string}`;
  group: "Options";
  optional: true;
  /**
   * Shown and kept only while another setting has this value (a database's Split key while its
   * Split is "by-key"); changing that setting clears it (`studioInapplicableSettings`).
   */
  when?: { path: `settings.${string}`; equals: string };
} & (
    | { control: "integer"; min: number; max: number; unit?: string }
    | { control: "select"; choices: readonly StudioChoice[] }
    | { control: "text"; min: number; max: number }
  );
const perfInteger = (
  key: string,
  label: string,
  range: { min: number; max: number },
  unit?: string,
  help?: string,
): StudioPerformanceField => ({
  path: `settings.${key}`,
  label,
  group: "Options",
  optional: true,
  control: "integer",
  ...range,
  ...(unit && { unit }),
  ...(help && { help }),
});
const perfSelect = (
  key: string,
  label: string,
  values: readonly string[],
  names: Readonly<Record<string, string>>,
  help?: string,
): StudioPerformanceField => ({
  path: `settings.${key}`,
  label,
  group: "Options",
  optional: true,
  control: "select",
  choices: values.map((value) => ({ value, label: names[value] ?? labels[value] ?? value })),
  ...(help && { help }),
});
const scalingPerformance = [
  perfInteger("minReplicas", "Minimum replicas", studioLimits.replicas),
  perfInteger("maxReplicas", "Maximum replicas", { ...studioLimits.replicas, min: 1 }),
  perfSelect(
    "autoscaleOn",
    "Autoscale on",
    studioAutoscaleSignalSchema.options,
    { cpu: "CPU", "requests-per-second": "Requests per second", "queue-lag": "Queue lag" },
    "Needs a maximum above the minimum. Design intent; no autoscaler is provisioned.",
  ),
];
const requestPerformance = [
  perfInteger("requestTimeoutMs", "Request timeout", studioLimits.requestTimeoutMs, "ms"),
  perfInteger("concurrencyLimit", "Concurrency limit", studioLimits.concurrencyLimit, "requests"),
];
const servicePerformance = freeze([...scalingPerformance, ...requestPerformance]);
export const studioPerformanceFields: Readonly<
  Record<StudioKind, readonly StudioPerformanceField[]>
> = freeze({
  service: servicePerformance,
  browser: [],
  worker: scalingPerformance,
  billing: servicePerformance,
  redirect: servicePerformance,
  notification: servicePerformance,
  identity: servicePerformance,
  uploads: servicePerformance,
  gateway: servicePerformance,
  database: [
    perfSelect(
      "split",
      "Split",
      studioDatabaseSplitSchema.options,
      { "one-store": "One store", "by-key": "Split by a key" },
      "One store, or the data split by a key across several stores.",
    ),
    {
      path: "settings.partitionKey",
      label: "Split key",
      group: "Options",
      optional: true,
      control: "text",
      min: 1,
      max: studioLimits.partitionKey,
      help: "The key that picks a record's store: one column name.",
      when: { path: "settings.split", equals: "by-key" },
    },
    {
      ...perfInteger(
        "splitStores",
        "Number of stores",
        studioLimits.splitStores,
        undefined,
        "How many stores the data is split across.",
      ),
      when: { path: "settings.split", equals: "by-key" },
    },
    perfInteger("readReplicas", "Read replicas", studioLimits.readReplicas),
    perfSelect(
      "copies",
      "Copies",
      studioDatabaseCopiesSchema.options,
      { none: "None", asynchronous: "Asynchronous", synchronous: "Synchronous" },
      "Copies of the data the database keeps, and whether a write waits for them.",
    ),
    {
      ...perfInteger(
        "confirmingCopies",
        "Copies that must confirm",
        studioLimits.confirmingCopies,
        undefined,
        "How many copies confirm a write before it is acknowledged.",
      ),
      when: { path: "settings.copies", equals: "synchronous" },
    },
    perfSelect(
      "primaryStops",
      "When the primary stops",
      studioDatabasePrimaryStopsSchema.options,
      {
        "writes-refused": "Writes refused until it is back",
        "copy-promoted": "A copy is promoted",
        "no-single-primary": "No single primary",
      },
      "What happens to writes when the copy that takes them stops.",
    ),
    {
      path: "settings.promotedBy",
      label: "Promoted by",
      group: "Options",
      optional: true,
      control: "text",
      min: 1,
      max: studioLimits.promotedBy,
      help: "What promotes a copy, in a few words.",
      when: { path: "settings.primaryStops", equals: "copy-promoted" },
    },
    perfSelect("backups", "Backups", studioDatabaseBackupsSchema.options, {
      none: "None",
      "point-in-time": "Continuous, restore to a point in time",
      snapshots: "Snapshots",
    }),
  ],
  cache: [
    perfSelect("topology", "Topology", studioCacheTopologySchema.options, {
      standalone: "Standalone",
      cluster: "Cluster",
    }),
    perfSelect("eviction", "Eviction", studioCacheEvictionSchema.options, {
      lru: "Least recently used",
      lfu: "Least frequently used",
      ttl: "Shortest TTL first",
      none: "No eviction",
    }),
  ],
  queue: [perfInteger("partitions", "Partitions or shards", studioLimits.partitions)],
  "object-store": [],
  search: [],
  cdn: [
    perfSelect("cacheRedirects", "Cache redirects", studioCdnRedirectCachingSchema.options, {
      disabled: "Disabled",
      enabled: "Enabled",
    }),
  ],
  "external-api": [],
});

/** Exact local resolution only. No latest substitution and no template-registry registration. */
export function resolveStudioDefinition(ref: DefinitionRef): StudioDefinition | undefined {
  return Object.values(studioDefinitions).find(
    (definition) => definition.id === ref.id && definition.version === ref.version,
  ) as StudioDefinition | undefined;
}
/** Visible provider options use the very same finite compatibility rows as validation. */
export function studioProviderChoices(settings: StudioSettings): readonly StudioChoice[] {
  // A typed engine goes with any listed provider.
  if (settings.kind === "database")
    return productChoices(
      listedProvidersFor(studioDatabaseProviders, settings.engine),
      studioDatabaseProviderProducts,
    );
  if (settings.kind === "cache")
    return productChoices(
      listedProvidersFor(studioCacheProviders, settings.engine),
      studioCacheProviderProducts,
    );
  if (settings.kind === "search")
    return productChoices(
      listedProvidersFor(studioSearchProviders, settings.engine),
      studioSearchProviderProducts,
    );
  // An External API lists the providers of its Category; a Generic one lists every one.
  if (settings.kind === "external-api" && settings.category !== "generic")
    return productChoices(
      [
        "unspecified",
        ...Object.keys(studioExternalApiProducts[settings.category] ?? {}),
        "external",
      ],
      externalApiNames,
    );
  const field = studioDefinitions[settings.kind].fields.find(
    (field) =>
      field.path === "settings.provider" &&
      (!("when" in field) ||
        !field.when ||
        settingValue(settings, field.when.path) === field.when.equals),
  );
  return field?.control === "select" ? field.choices : [];
}
function settingValue(settings: StudioSettings, path: string): unknown {
  return (settings as unknown as Record<string, unknown>)[path.replace(/^settings\./, "")];
}

/** Hide inapplicable fields and empty tabs without manufacturing optional values. */
export function studioFieldGroups(settings: StudioSettings) {
  const fields = studioDefinitions[settings.kind].fields as readonly StudioElementField[];
  return (["General", "Options", "Connections"] as const).flatMap((group) => {
    const visible = fields
      .filter(
        (field) =>
          field.group === group &&
          (!("when" in field) ||
            !field.when ||
            settingValue(settings, field.when.path) === field.when.equals),
      )
      .map((field) =>
        field.path === "settings.provider" && field.control === "select"
          ? { ...field, choices: studioProviderChoices(settings) }
          : field,
      );
    return visible.length ? [{ group, fields: visible }] : [];
  });
}

/** Whether a performance field applies: it has no condition, or the other setting holds its value. */
export function studioPerformanceFieldApplies(
  settings: StudioSettings,
  field: StudioPerformanceField,
): boolean {
  return !field.when || settingValue(settings, field.when.path) === field.when.equals;
}
/** A kind's performance fields that apply to these settings, in the inspector's order. */
export function studioApplicablePerformanceFields(
  settings: StudioSettings,
): readonly StudioPerformanceField[] {
  return studioPerformanceFields[settings.kind].filter((field) =>
    studioPerformanceFieldApplies(settings, field),
  );
}
/**
 * The settings a change leaves without their condition (the Split key and Number of stores when
 * Split becomes anything but "Split by a key"): changing a setting clears the fields that depend on
 * it, by mouse and through chat alike. Fields whose condition already failed are left as they are.
 */
export function studioSettingsClearedBy(kind: StudioKind, key: string, value: unknown): string[] {
  return studioPerformanceFields[kind].flatMap((field) =>
    field.when?.path === `settings.${key}` && field.when.equals !== value
      ? [field.path.slice("settings.".length)]
      : [],
  );
}

type StudioConnectionValues = {
  "planned.label": string;
  "planned.protocol": (typeof studioProtocolSchema.options)[number];
  "planned.interaction": (typeof studioInteractionSchema.options)[number];
  "planned.security": (typeof studioAccessSchema.options)[number];
  "settings.timeoutMs": number;
  "settings.retry.mode": (typeof studioRetryModeSchema.options)[number];
  "settings.retry.attempts": number;
  "settings.retry.delayMs": number;
  "settings.channelUse": (typeof studioChannelUseSchema.options)[number];
};
export type StudioConnectionField = {
  [P in keyof StudioConnectionValues]: FieldBase & {
    path: P;
    applicability?: "request-policy" | "fixed-retry" | "queue";
  } & (P extends "planned.label"
      ? { control: "text"; min: number; max: number }
      : StudioConnectionValues[P] extends number
        ? { control: "integer"; min: number; max: number; unit?: string }
        : {
            control: "select";
            choices: readonly StudioChoice<Extract<StudioConnectionValues[P], string>>[];
          });
}[keyof StudioConnectionValues];
export const studioConnectionFields: readonly StudioConnectionField[] = freeze([
  {
    path: "planned.label",
    label: "Action",
    group: "General",
    control: "text",
    min: 1,
    max: studioLimits.action,
  },
  {
    path: "planned.protocol",
    label: "Protocol",
    group: "General",
    control: "select",
    choices: choices(studioProtocolSchema.options),
  },
  {
    path: "planned.interaction",
    label: "Interaction",
    group: "General",
    control: "select",
    choices: choices(studioInteractionSchema.options),
  },
  {
    path: "planned.security",
    label: "Security",
    group: "Options",
    control: "select",
    choices: choices(studioAccessSchema.options),
    help: "Intent; no authorization or secret is supplied.",
  },
  {
    path: "settings.timeoutMs",
    label: "Timeout",
    group: "Options",
    control: "integer",
    ...studioLimits.timeoutMs,
    unit: "ms",
    optional: true,
    applicability: "request-policy",
  },
  {
    path: "settings.retry.mode",
    label: "Retry",
    group: "Options",
    control: "select",
    choices: choices(studioRetryModeSchema.options),
    applicability: "request-policy",
    help: "Attempts are additional attempts; unsafe operations need implementation review.",
  },
  {
    path: "settings.retry.attempts",
    label: "Attempts",
    group: "Options",
    control: "integer",
    ...studioLimits.attempts,
    applicability: "fixed-retry",
  },
  {
    path: "settings.retry.delayMs",
    label: "Delay",
    group: "Options",
    control: "integer",
    ...studioLimits.delayMs,
    unit: "ms",
    applicability: "fixed-retry",
  },
  {
    path: "settings.channelUse",
    label: "Channel role",
    group: "Options",
    control: "select",
    choices: choices(studioChannelUseSchema.options),
    applicability: "queue",
  },
]);

/** Only applicable technical groups; queue roles are explicit, never guessed from labels. */
export function studioConnectionFieldGroups(input: {
  protocol: string;
  interaction: string;
  settings: StudioConnectionSettings;
  queue: boolean;
}) {
  const policy = !input.queue && studioAllowsRequestPolicies(input.protocol, input.interaction);
  return (["General", "Options"] as const).flatMap((group) => {
    const fields = studioConnectionFields.filter(
      (field) =>
        field.group === group &&
        (!field.applicability ||
          (field.applicability === "request-policy" && policy) ||
          (field.applicability === "fixed-retry" &&
            policy &&
            input.settings.retry?.mode === "fixed") ||
          (field.applicability === "queue" && input.queue)),
    );
    return fields.length ? [{ group, fields }] : [];
  });
}

/**
 * Deterministic JSON metadata; validators stay in the model, defaults remain typed and explicit.
 * Icons and colours are the canvas's, not the model's, so `visual` is left out.
 */
export function describeStudioDefinition(ref: DefinitionRef) {
  const definition = resolveStudioDefinition(ref);
  if (!definition) return undefined;
  const { settingsSchema: _schema, visual: _visual, ...description } = definition;
  return structuredClone(description);
}
