/**
 * The products, engines and providers each product setting lists, by value, with the words the
 * Studio shows. Each list holds the common offerings of its kind, open source and hosted, as many
 * as are in real use, and says nothing about which is better: the inspector and chat show them in
 * alphabetical order (`studioProductOrder`), and no new tile picks one (a Gateway and a CDN start
 * Unspecified). A setting also takes any name the designer types (`studioProductSchema`).
 *
 * Values are stored in designs, so a listed value is never renamed or removed; a list only grows.
 * The values each list held before Munkee 2.0 come first in the schemas (`studio-model.ts`), which
 * add the entries that name no product: Unspecified, Self-hosted and External.
 */

/** An application's managed Host (shown while its Execution is Managed). */
export const studioHostProducts = {
  "cloudflare-workers": "Cloudflare Workers",
  aws: "AWS",
  "google-cloud": "Google Cloud",
  "alibaba-cloud": "Alibaba Cloud",
  "aws-app-runner": "AWS App Runner",
  "aws-elastic-beanstalk": "AWS Elastic Beanstalk",
  "aws-fargate": "AWS Fargate",
  "aws-lambda": "AWS Lambda",
  azure: "Azure",
  "azure-app-service": "Azure App Service",
  "azure-container-apps": "Azure Container Apps",
  "azure-functions": "Azure Functions",
  "deno-deploy": "Deno Deploy",
  "digitalocean-app-platform": "DigitalOcean App Platform",
  "fly-io": "Fly.io",
  "google-app-engine": "Google App Engine",
  "google-cloud-run": "Google Cloud Run",
  heroku: "Heroku",
  "ibm-cloud": "IBM Cloud",
  koyeb: "Koyeb",
  netlify: "Netlify",
  northflank: "Northflank",
  "oracle-cloud": "Oracle Cloud",
  railway: "Railway",
  render: "Render",
  scaleway: "Scaleway",
  vercel: "Vercel",
} as const;

/** A Gateway's product: proxies, load balancers and API gateways that route requests. */
export const studioGatewayProducts = {
  envoy: "Envoy",
  kong: "Kong",
  nginx: "NGINX",
  traefik: "Traefik",
  "aws-api-gateway": "Amazon API Gateway",
  "apache-apisix": "Apache APISIX",
  "apache-http-server": "Apache HTTP Server",
  apigee: "Apigee",
  "aws-application-load-balancer": "AWS Application Load Balancer",
  "azure-api-management": "Azure API Management",
  "azure-application-gateway": "Azure Application Gateway",
  caddy: "Caddy",
  contour: "Contour",
  "emissary-ingress": "Emissary-ingress",
  "envoy-gateway": "Envoy Gateway",
  "gloo-gateway": "Gloo Gateway",
  "google-cloud-load-balancing": "Google Cloud Load Balancing",
  gravitee: "Gravitee",
  haproxy: "HAProxy",
  "ibm-api-connect": "IBM API Connect",
  "istio-ingress-gateway": "Istio ingress gateway",
  krakend: "KrakenD",
  ocelot: "Ocelot",
  openresty: "OpenResty",
  "spring-cloud-gateway": "Spring Cloud Gateway",
  tyk: "Tyk",
  "wso2-api-manager": "WSO2 API Manager",
  yarp: "YARP",
  zuul: "Zuul",
} as const;

/** A Database's engine: relational, document, wide-column, key-value, graph and time series. */
export const studioDatabaseEngineProducts = {
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  sqlite: "SQLite",
  mongodb: "MongoDB",
  clickhouse: "ClickHouse",
  aerospike: "Aerospike",
  alloydb: "AlloyDB",
  "amazon-aurora": "Amazon Aurora",
  "amazon-documentdb": "Amazon DocumentDB",
  "amazon-dynamodb": "Amazon DynamoDB",
  "amazon-neptune": "Amazon Neptune",
  "apache-cassandra": "Apache Cassandra",
  "apache-couchdb": "Apache CouchDB",
  "apache-druid": "Apache Druid",
  "apache-hbase": "Apache HBase",
  "apache-pinot": "Apache Pinot",
  arangodb: "ArangoDB",
  "azure-cosmos-db": "Azure Cosmos DB",
  bigtable: "Bigtable",
  cockroachdb: "CockroachDB",
  couchbase: "Couchbase",
  firestore: "Firestore",
  foundationdb: "FoundationDB",
  "ibm-db2": "IBM Db2",
  influxdb: "InfluxDB",
  mariadb: "MariaDB",
  "sql-server": "Microsoft SQL Server",
  neo4j: "Neo4j",
  "oracle-database": "Oracle Database",
  questdb: "QuestDB",
  ravendb: "RavenDB",
  scylladb: "ScyllaDB",
  singlestore: "SingleStore",
  spanner: "Spanner",
  surrealdb: "SurrealDB",
  tidb: "TiDB",
  timescaledb: "TimescaleDB",
  vitess: "Vitess",
  yugabytedb: "YugabyteDB",
} as const;

/** Who runs a Database: clouds, platforms and the engines' own hosted services. */
export const studioDatabaseProviderProducts = {
  aws: "AWS",
  "google-cloud": "Google Cloud",
  neon: "Neon",
  supabase: "Supabase",
  "cloudflare-d1": "Cloudflare D1",
  aiven: "Aiven",
  "alibaba-cloud": "Alibaba Cloud",
  altinity: "Altinity",
  azure: "Azure",
  "clickhouse-cloud": "ClickHouse Cloud",
  "cockroachdb-cloud": "CockroachDB Cloud",
  "couchbase-capella": "Couchbase Capella",
  "datastax-astra-db": "DataStax Astra DB",
  digitalocean: "DigitalOcean",
  "fly-io": "Fly.io",
  heroku: "Heroku",
  "ibm-cloud": "IBM Cloud",
  "influxdb-cloud": "InfluxDB Cloud",
  instaclustr: "Instaclustr",
  "mongodb-atlas": "MongoDB Atlas",
  "neo4j-auradb": "Neo4j AuraDB",
  "oracle-cloud": "Oracle Cloud",
  planetscale: "PlanetScale",
  railway: "Railway",
  render: "Render",
  "scylladb-cloud": "ScyllaDB Cloud",
  "tidb-cloud": "TiDB Cloud",
  turso: "Turso",
} as const;

/** A Cache's engine. Redis-compatible names none in particular. */
export const studioCacheEngineProducts = {
  "redis-compatible": "Redis-compatible",
  memcached: "Memcached",
  "apache-ignite": "Apache Ignite",
  dragonfly: "Dragonfly",
  garnet: "Garnet",
  hazelcast: "Hazelcast",
  infinispan: "Infinispan",
  keydb: "KeyDB",
  redis: "Redis",
  valkey: "Valkey",
} as const;

/** Who runs a Cache. */
export const studioCacheProviderProducts = {
  aws: "AWS",
  "google-cloud": "Google Cloud",
  upstash: "Upstash",
  aiven: "Aiven",
  azure: "Azure",
  digitalocean: "DigitalOcean",
  "dragonfly-cloud": "Dragonfly Cloud",
  heroku: "Heroku",
  railway: "Railway",
  "redis-cloud": "Redis Cloud",
  render: "Render",
} as const;

/**
 * A Message channel's product: brokers, streams and hosted queues. Self-hosted reads "Self-hosted
 * RabbitMQ" and Google Cloud "Google Cloud Pub/Sub" here, as they always have.
 */
export const studioQueueProducts = {
  aws: "AWS",
  "google-cloud": "Google Cloud Pub/Sub",
  "cloudflare-queues": "Cloudflare Queues",
  "aiven-for-apache-kafka": "Aiven for Apache Kafka",
  "amazon-eventbridge": "Amazon EventBridge",
  "amazon-kinesis-data-streams": "Amazon Kinesis Data Streams",
  "amazon-mq": "Amazon MQ",
  "amazon-msk": "Amazon MSK",
  "amazon-sns": "Amazon SNS",
  "amazon-sqs": "Amazon SQS",
  "apache-activemq": "Apache ActiveMQ",
  "apache-kafka": "Apache Kafka",
  "apache-pulsar": "Apache Pulsar",
  "apache-rocketmq": "Apache RocketMQ",
  "azure-event-grid": "Azure Event Grid",
  "azure-event-hubs": "Azure Event Hubs",
  "azure-queue-storage": "Azure Queue Storage",
  "azure-service-bus": "Azure Service Bus",
  beanstalkd: "Beanstalkd",
  cloudamqp: "CloudAMQP",
  "confluent-cloud": "Confluent Cloud",
  "google-cloud-tasks": "Google Cloud Tasks",
  "ibm-mq": "IBM MQ",
  nats: "NATS",
  nsq: "NSQ",
  rabbitmq: "RabbitMQ",
  "redis-streams": "Redis Streams",
  redpanda: "Redpanda",
  "upstash-qstash": "Upstash QStash",
} as const;

/** Object storage's product. */
export const studioObjectStoreProducts = {
  "cloudflare-r2": "Cloudflare R2",
  "aws-s3": "Amazon S3",
  "google-cloud-storage": "Google Cloud Storage",
  "alibaba-cloud-oss": "Alibaba Cloud OSS",
  "azure-blob-storage": "Azure Blob Storage",
  "backblaze-b2": "Backblaze B2",
  ceph: "Ceph",
  "digitalocean-spaces": "DigitalOcean Spaces",
  "hetzner-object-storage": "Hetzner Object Storage",
  "ibm-cloud-object-storage": "IBM Cloud Object Storage",
  minio: "MinIO",
  "oracle-cloud-object-storage": "Oracle Cloud Object Storage",
  "ovhcloud-object-storage": "OVHcloud Object Storage",
  "scaleway-object-storage": "Scaleway Object Storage",
  seaweedfs: "SeaweedFS",
  storj: "Storj",
  "supabase-storage": "Supabase Storage",
  tigris: "Tigris",
  "vercel-blob": "Vercel Blob",
  wasabi: "Wasabi",
} as const;

/** A Search index's engine: full-text and vector search. */
export const studioSearchEngineProducts = {
  opensearch: "OpenSearch",
  elasticsearch: "Elasticsearch",
  meilisearch: "Meilisearch",
  algolia: "Algolia",
  "apache-solr": "Apache Solr",
  "azure-ai-search": "Azure AI Search",
  chroma: "Chroma",
  "manticore-search": "Manticore Search",
  milvus: "Milvus",
  pinecone: "Pinecone",
  qdrant: "Qdrant",
  quickwit: "Quickwit",
  typesense: "Typesense",
  vespa: "Vespa",
  weaviate: "Weaviate",
} as const;

/** Who runs a Search index. */
export const studioSearchProviderProducts = {
  aws: "AWS",
  "google-cloud": "Google Cloud",
  aiven: "Aiven",
  algolia: "Algolia",
  azure: "Azure",
  bonsai: "Bonsai",
  "elastic-cloud": "Elastic Cloud",
  "meilisearch-cloud": "Meilisearch Cloud",
  pinecone: "Pinecone",
  "qdrant-cloud": "Qdrant Cloud",
  "typesense-cloud": "Typesense Cloud",
  "vespa-cloud": "Vespa Cloud",
  "weaviate-cloud": "Weaviate Cloud",
  "zilliz-cloud": "Zilliz Cloud",
} as const;

/** A CDN's product: edges and content delivery networks. */
export const studioCdnProducts = {
  cloudflare: "Cloudflare",
  "aws-cloudfront": "Amazon CloudFront",
  "google-cloud-cdn": "Google Cloud CDN",
  akamai: "Akamai",
  "alibaba-cloud-cdn": "Alibaba Cloud CDN",
  "azure-front-door": "Azure Front Door",
  "bunny-net": "bunny.net",
  cdn77: "CDN77",
  fastly: "Fastly",
  gcore: "Gcore",
  keycdn: "KeyCDN",
} as const;

/** Where a standalone Browser app is hosted. */
export const studioBrowserProducts = {
  cloudflare: "Cloudflare",
  aws: "AWS",
  "google-cloud": "Google Cloud",
  azure: "Azure",
  digitalocean: "DigitalOcean",
  "firebase-hosting": "Firebase Hosting",
  "github-pages": "GitHub Pages",
  netlify: "Netlify",
  render: "Render",
  vercel: "Vercel",
} as const;

/** Payment providers: a Billing tile's and an External API's in the Payments category. */
export const studioPaymentProducts = {
  stripe: "Stripe",
  adyen: "Adyen",
  "authorize-net": "Authorize.net",
  braintree: "Braintree",
  "checkout-com": "Checkout.com",
  gocardless: "GoCardless",
  klarna: "Klarna",
  mollie: "Mollie",
  paddle: "Paddle",
  paypal: "PayPal",
  razorpay: "Razorpay",
  square: "Square",
  worldpay: "Worldpay",
} as const;

/** Email providers: an External API's in the Email category. */
export const studioEmailProducts = {
  resend: "Resend",
  "aws-ses": "Amazon SES",
  brevo: "Brevo",
  mailgun: "Mailgun",
  mailjet: "Mailjet",
  postmark: "Postmark",
  sendgrid: "SendGrid",
} as const;

/** Text-message and push providers. */
export const studioMessagingProducts = {
  "amazon-sns": "Amazon SNS",
  "firebase-cloud-messaging": "Firebase Cloud Messaging",
  onesignal: "OneSignal",
  plivo: "Plivo",
  sinch: "Sinch",
  twilio: "Twilio",
  vonage: "Vonage",
} as const;

/** A Notifications tile's delivery provider: email, text messages and push. */
export const studioNotificationProducts = {
  ...studioEmailProducts,
  ...studioMessagingProducts,
} as const;

/** Sign-in services an Identity tile can be, and an External API in the Identity category. */
export const studioIdentityProducts = {
  oidc: "Keycloak",
  auth0: "Auth0",
  "amazon-cognito": "Amazon Cognito",
  authelia: "Authelia",
  authentik: "authentik",
  clerk: "Clerk",
  descope: "Descope",
  dex: "Dex",
  "firebase-authentication": "Firebase Authentication",
  fusionauth: "FusionAuth",
  kinde: "Kinde",
  logto: "Logto",
  "microsoft-entra-id": "Microsoft Entra ID",
  okta: "Okta",
  ory: "Ory",
  "ping-identity": "Ping Identity",
  stytch: "Stytch",
  "supabase-auth": "Supabase Auth",
  workos: "WorkOS",
  zitadel: "ZITADEL",
} as const;

/** Image, document and speech recognition APIs. */
export const studioRecognitionProducts = {
  "amazon-rekognition": "Amazon Rekognition",
  "amazon-textract": "Amazon Textract",
  assemblyai: "AssemblyAI",
  "azure-ai-vision": "Azure AI Vision",
  clarifai: "Clarifai",
  deepgram: "Deepgram",
  "google-cloud-speech-to-text": "Google Cloud Speech-to-Text",
  "google-cloud-vision": "Google Cloud Vision",
} as const;

/** Workflow and automation services. */
export const studioWorkflowProducts = {
  "aws-step-functions": "AWS Step Functions",
  "azure-logic-apps": "Azure Logic Apps",
  "google-cloud-workflows": "Google Cloud Workflows",
  inngest: "Inngest",
  make: "Make",
  n8n: "n8n",
  "temporal-cloud": "Temporal Cloud",
  "trigger-dev": "Trigger.dev",
  zapier: "Zapier",
} as const;

/** Outside APIs of no other category: clouds, models, maps, messages, commerce and the like. */
export const studioGenericApiProducts = {
  cloudflare: "Cloudflare",
  aws: "AWS",
  "google-cloud": "Google Cloud",
  anthropic: "Anthropic",
  avalara: "Avalara",
  azure: "Azure",
  cohere: "Cohere",
  easypost: "EasyPost",
  github: "GitHub",
  "google-gemini-api": "Google Gemini API",
  "google-maps-platform": "Google Maps Platform",
  here: "HERE",
  hubspot: "HubSpot",
  mapbox: "Mapbox",
  "mistral-ai": "Mistral AI",
  mux: "Mux",
  openai: "OpenAI",
  salesforce: "Salesforce",
  shippo: "Shippo",
  shopify: "Shopify",
  slack: "Slack",
  ...studioMessagingProducts,
} as const;

/**
 * An External API's providers by its Category. A Generic API lists every one; the other
 * categories list their own (the inspector narrows to them), though any listed name is accepted.
 */
const { oidc: _keycloakTile, ...identityServices } = studioIdentityProducts;
export const studioExternalApiProducts = {
  payments: studioPaymentProducts,
  email: studioEmailProducts,
  identity: { ...identityServices, keycloak: "Keycloak" },
  recognition: studioRecognitionProducts,
  workflow: studioWorkflowProducts,
  generic: studioGenericApiProducts,
} as const;

/** The value list of a product list, typed by its keys. */
export function productValues<T extends Readonly<Record<string, string>>>(
  list: T,
): [keyof T & string, ...(keyof T & string)[]] {
  return Object.keys(list) as [keyof T & string, ...(keyof T & string)[]];
}

/** Listed values that name no product: first, then the products, then External. */
const leading = ["unspecified", "self-hosted"];
const trailing = ["external"];
/**
 * A product list in the order the Studio shows it: Unspecified and Self-hosted first, the products
 * in alphabetical order of their words, then External. The order says nothing about which is better.
 */
export function studioProductOrder<C extends { value: string; label: string }>(
  items: readonly C[],
): C[] {
  const rank = (value: string) =>
    leading.includes(value)
      ? leading.indexOf(value) - leading.length
      : trailing.includes(value)
        ? 1 + trailing.indexOf(value)
        : 0;
  return [...items].sort(
    (a, b) =>
      rank(a.value) - rank(b.value) ||
      a.label.localeCompare(b.label, "en", { sensitivity: "base" }) ||
      a.value.localeCompare(b.value, "en"),
  );
}
