import { describe, expect, it } from "vitest";
import {
  type StudioChoice,
  studioDefinitions,
  studioProductSettings,
  studioProviderChoices,
} from "./studio-definitions.ts";
import {
  createStudioSettings,
  type StudioKind,
  type StudioSettings,
  studioCacheProviderSchema,
  studioCacheProviders,
  studioDatabaseEngineSchema,
  studioDatabaseProviderSchema,
  studioDatabaseProviders,
  studioExternalCategorySchema,
  studioHostSchema,
  studioSearchEngineSchema,
  studioSearchProviderSchema,
  studioSearchProviders,
} from "./studio-model.ts";
import { studioExternalApiProducts } from "./studio-products.ts";

/** Every product setting's field, by kind and key (an application's Host is the `host` field). */
const productFields = Object.entries(studioProductSettings).flatMap(([kind, keys]) =>
  (keys ?? []).map((key) => {
    const field = studioDefinitions[kind as StudioKind].fields.find(
      (item) => item.path === `settings.${key}`,
    );
    if (field?.control !== "select") throw new Error(`${kind}.${key} is not a select`);
    return { kind: kind as StudioKind, key, choices: field.choices as readonly StudioChoice[] };
  }),
);

/** Unspecified and Self-hosted first, External last, the products alphabetically between. */
function expectNeutralOrder(name: string, choices: readonly StudioChoice[]) {
  const values = choices.map((choice) => choice.value);
  const leading = ["unspecified", "self-hosted"].filter((value) => values.includes(value));
  expect(values.slice(0, leading.length), name).toEqual(leading);
  if (values.includes("external")) expect(values.at(-1), name).toBe("external");
  const products = choices.filter(
    (choice) => !["unspecified", "self-hosted", "external"].includes(choice.value),
  );
  const sorted = [...products].sort((a, b) =>
    a.label.localeCompare(b.label, "en", { sensitivity: "base" }),
  );
  expect(
    products.map((choice) => choice.label),
    name,
  ).toEqual(sorted.map((choice) => choice.label));
  expect(new Set(values).size, `${name}: a value listed twice`).toBe(values.length);
  const labels = choices.map((choice) => choice.label.toLowerCase());
  expect(new Set(labels).size, `${name}: two choices read alike`).toBe(labels.length);
}

/** What each product setting listed before Munkee 2.0: still listed, so saved designs read. */
const listedBefore: Record<string, readonly string[]> = {
  "gateway.provider": ["unspecified", "envoy", "kong", "nginx", "traefik", "aws-api-gateway"],
  "database.engine": ["unspecified", "postgresql", "mysql", "sqlite", "mongodb", "clickhouse"],
  "database.provider": [
    "unspecified",
    "self-hosted",
    "aws",
    "google-cloud",
    "external",
    "neon",
    "supabase",
    "cloudflare-d1",
  ],
  "cache.engine": ["unspecified", "redis-compatible", "memcached"],
  "cache.provider": ["unspecified", "self-hosted", "aws", "google-cloud", "external", "upstash"],
  "queue.provider": [
    "unspecified",
    "self-hosted",
    "aws",
    "google-cloud",
    "external",
    "cloudflare-queues",
  ],
  "object-store.provider": [
    "unspecified",
    "self-hosted",
    "cloudflare-r2",
    "aws-s3",
    "google-cloud-storage",
    "external",
  ],
  "search.engine": ["unspecified", "opensearch", "elasticsearch", "meilisearch", "external"],
  "search.provider": ["unspecified", "self-hosted", "aws", "google-cloud", "external"],
  "cdn.provider": ["unspecified", "cloudflare", "aws-cloudfront", "google-cloud-cdn", "external"],
  "external-api.provider": ["unspecified", "cloudflare", "aws", "google-cloud", "external"],
  "browser.provider": ["unspecified", "cloudflare", "aws", "google-cloud", "external"],
  "billing.provider": ["unspecified", "stripe", "external"],
  "notification.provider": ["unspecified", "resend", "aws-ses", "external"],
  "identity.provider": ["unspecified", "oidc", "auth0", "external"],
};

describe("product lists", () => {
  it("list each kind's offerings alphabetically, with no product put first", () => {
    expect(productFields.length).toBeGreaterThan(15);
    for (const { kind, key, choices } of productFields)
      expectNeutralOrder(`${kind}.${key}`, choices);
  });

  it("name no product in the entries above the alphabetical ones", () => {
    // A Message channel's Self-hosted once read "Self-hosted RabbitMQ", one broker above the rest.
    for (const { kind, key, choices } of productFields)
      for (const choice of choices.filter((item) =>
        ["unspecified", "self-hosted"].includes(item.value),
      ))
        expect(choice.label, `${kind}.${key}`).toBe(
          choice.value === "self-hosted" ? "Self-hosted" : "Unspecified",
        );
  });

  it("hold many offerings, open source and hosted, and still every value listed before", () => {
    for (const { kind, key, choices } of productFields) {
      const values = choices.map((choice) => choice.value);
      const before = listedBefore[`${kind}.${key}`] ?? ["unspecified", "cloudflare-workers"];
      expect(values, `${kind}.${key}`).toEqual(expect.arrayContaining([...before]));
      expect(values.length, `${kind}.${key}`).toBeGreaterThan(before.length + 4);
    }
    const labels = (kind: StudioKind, key: string) =>
      productFields
        .find((field) => field.kind === kind && field.key === key)
        ?.choices.map((choice) => choice.label);
    // The ride dispatch architect's front door, and others a recent design reached for.
    expect(labels("gateway", "provider")).toEqual(
      expect.arrayContaining(["HAProxy", "Envoy", "Apache APISIX", "Caddy", "Tyk"]),
    );
    expect(labels("database", "engine")).toEqual(
      expect.arrayContaining(["MariaDB", "Microsoft SQL Server", "CockroachDB", "Amazon DynamoDB"]),
    );
    expect(labels("cache", "engine")).toEqual(expect.arrayContaining(["Redis", "Valkey"]));
    expect(labels("queue", "provider")).toEqual(
      expect.arrayContaining(["Apache Kafka", "RabbitMQ", "NATS", "Amazon SQS"]),
    );
    expect(labels("service", "host")).toEqual(expect.arrayContaining(["Fly.io", "AWS Lambda"]));
  });

  it("pair each listed engine with the providers that run it", () => {
    const tables = [
      [studioDatabaseProviders, studioDatabaseEngineSchema.options, studioDatabaseProviderSchema],
      [studioCacheProviders, Object.keys(studioCacheProviders), studioCacheProviderSchema],
      [studioSearchProviders, studioSearchEngineSchema.options, studioSearchProviderSchema],
    ] as const;
    for (const [rows, engines, providers] of tables) {
      expect(Object.keys(rows).sort()).toEqual([...engines].sort());
      for (const [engine, row] of Object.entries(rows)) {
        expect(row, engine).toContain("unspecified");
        for (const provider of row)
          expect(providers.options as readonly string[], `${engine}: ${provider}`).toContain(
            provider,
          );
      }
    }
    // A cloud's own engine goes only with that cloud; anything anyone runs can be self-hosted.
    expect(studioDatabaseProviders["amazon-dynamodb"]).toEqual(["unspecified", "aws"]);
    expect(studioDatabaseProviders.mariadb).toContain("self-hosted");
    const providerChoices = (engine: string) =>
      studioProviderChoices({ kind: "database", engine, provider: "unspecified" });
    expectNeutralOrder("postgresql providers", providerChoices("postgresql"));
    expect(providerChoices("postgresql").map((choice) => choice.label)).toEqual(
      expect.arrayContaining(["Neon", "Supabase", "AWS", "Azure", "Google Cloud", "Aiven"]),
    );
    // A typed engine goes with every listed provider.
    expect(providerChoices("Firebird").length).toBe(studioDatabaseProviderSchema.options.length);
  });

  it("narrow an External API's providers to its Category, and list every one when Generic", () => {
    const external = (category: string): StudioSettings =>
      ({ kind: "external-api", category, provider: "unspecified" }) as StudioSettings;
    for (const category of studioExternalCategorySchema.options) {
      const choices = studioProviderChoices(external(category));
      expectNeutralOrder(category, choices);
      if (category !== "generic")
        expect(choices.map((choice) => choice.value).sort()).toEqual(
          ["unspecified", "external", ...Object.keys(studioExternalApiProducts[category])].sort(),
        );
    }
    const payments = studioProviderChoices(external("payments")).map((choice) => choice.label);
    expect(payments).toEqual(expect.arrayContaining(["Adyen", "PayPal", "Stripe"]));
    expect(payments).not.toContain("Resend");
    const generic = studioProviderChoices(external("generic")).map((choice) => choice.value);
    expect(generic).toEqual(expect.arrayContaining(["stripe", "resend", "okta", "twilio", "aws"]));
  });

  it("start no new tile with a product picked, but Identity's, which templates consume", () => {
    for (const kind of ["gateway", "cdn", "database", "cache", "queue", "search"] as const) {
      const settings = createStudioSettings(kind) as Record<string, unknown>;
      for (const key of studioProductSettings[kind] ?? [])
        if (key in settings) expect(settings[key], `${kind}.${key}`).toBe("unspecified");
    }
    expect(createStudioSettings("object-store").provider).toBe("unspecified");
    expect(createStudioSettings("external-api").provider).toBe("unspecified");
    expect(createStudioSettings("identity").provider).toBe("oidc");
    expect(studioHostSchema.options).toContain("unspecified");
  });
});
