# Studio settings

What a tile can say about itself, and how a setting is added. A setting is a value on a tile
(`architecture.studio.elements[].settings`) or a module (`architecture.studio.components[].settings`).
The list is finite: Munkee never reflects an arbitrary field into the inspector, chat or the
blueprint.

## Where a setting lives

Each setting is added with all of these together, or not at all:

| Part | File (in `studio/packages/spec/src/`) |
| --- | --- |
| Schema: its values, limits and the checks between settings | `studio-model.ts` (`studioSettingsSchemas`) |
| Form: label, control, help, and when it shows | `studio-definitions.ts` (`studioDefinitions`, `studioPerformanceFields`) |
| Control: what the mouse and chat may set, and refusals | `supported-authoring.ts` (`normalSettingFields`) |
| Blueprint output | `studio-blueprint.ts` (a tile's `settings`, served as stored) |
| Questions that quote or are answered by it | `design-questions.json` (`known`, `settledBy`, `answeredBy`) |

The inspector's Options, chat's `setSetting` (and the `editableSettings` rows of `getDesign`), the
blueprint and the builders' page (`pnpm design-notes`) all read these, so a setting behaves alike
everywhere. Add a test in the spec package and, for anything shown, a browser test.

## Kinds of setting

- **Choices** (a select): one of a listed set of values.
- **Product names** (Gateway product, a store's Engine and Provider, a Host and the like): a listed
  value or any name the designer types (Other, type its name), kept as typed. One line, 80
  characters at most. See "Product lists" below.
- **Optional numbers, choices and lines of text** (copies, timeouts, a database's Split): unset
  until the designer chooses, and clearable again. Munkee never fills them in, and an empty field
  means the design does not say.
- **A setting that goes with another** shows only while the other holds a given value (a
  database's Split key only while Split is "Split by a key"). Choosing another value for the
  other setting clears it, by mouse and through chat. Through chat it is refused until the other
  is chosen ("Split key goes with Split: Split by a key: choose that first."), and the schema
  refuses a value that contradicts the other's.
- **A setting a template or a process consumes** keeps that consumer's decision: its fixed value,
  or only the values it supports. Most designs have none.

## Product lists

Every setting that names a product, engine or provider (`studioProductSettings`) lists the common
offerings of its kind, open source and hosted, from `studio/packages/spec/src/studio-products.ts`:

| Setting | What it lists |
| --- | --- |
| Gateway product | proxies, load balancers and API gateways (Apache APISIX, Caddy, Envoy, HAProxy, Kong, NGINX, Traefik, Tyk, the clouds' gateways and load balancers, …) |
| Database Engine, Provider | relational, document, wide-column, key-value, graph and time-series engines; clouds, platforms and the engines' own hosted services |
| Cache Engine, Provider | Redis, Valkey, Memcached, Dragonfly and others; who runs them |
| Message channel Provider | brokers, streams and hosted queues (Apache Kafka, RabbitMQ, NATS, Amazon SQS, Azure Service Bus, …) |
| Object storage Provider | S3-compatible stores and the clouds' blob stores |
| Search index Engine, Provider | full-text and vector search engines; who runs them |
| CDN Provider | content delivery networks and edges |
| Host (managed execution) | clouds and application platforms |
| External API Provider | outside APIs, by Category (Payments, Email, Identity, Recognition, Workflow); Generic lists every one |
| Identity provider, Browser app's Hosting provider, Billing and Notifications (legacy) | sign-in services; static hosts; payment and delivery providers |

- **Order.** Unspecified first, then Self-hosted where a list has it, then the products in
  alphabetical order of their names, then External; Other (type its name)… stays last. The order
  says nothing about which is better, and nothing in Munkee does. Self-hosted names no product in
  any list (a Message channel's once read "Self-hosted RabbitMQ"; RabbitMQ is listed with the
  others), and the box for a typed name gives no example.
- **No default.** A new Gateway and a new CDN name no product (Unspecified) until the designer
  picks one. A new Identity still starts with Keycloak, because the sign-in templates consume its
  provider (an Identity without Keycloak or Auth0 refuses the modules that verify sign-ins); the
  legacy kinds, never added now, keep their old defaults.
- **Engines and providers.** A store's Provider list narrows to the providers that run its Engine
  (`studioDatabaseProviders`, `studioCacheProviders`, `studioSearchProviders`): a cloud's own
  engine (Amazon DynamoDB, Spanner) goes only with that cloud, an engine anyone runs also with
  Self-hosted. A row lists only pairings Munkee is sure of; a typed engine or provider goes with
  any. An External API's Provider list narrows to its Category the same way, but any listed
  provider is accepted whatever the Category.
- **Saved designs.** A list only grows: no listed value is renamed or removed. A name typed before
  its list held it ("HAProxy") stays as typed in the design; the inspector shows it as the listed
  choice, and the design stores the listed value once the form saves.
- **For builders.** The builders' page names each tile's products under its heading ("Settings:
  Gateway product: HAProxy."), in the inspector's words, a typed name as typed.
- **Adding to a list.** Only names in real use and certain to exist; add the value, its words and,
  for an engine or provider, its row. `product-lists.test.ts` checks the order and that every value
  listed before stays.

## A database's settings

All optional. Read replicas existed before; the rest are Munkee 2.0's.

| Setting (key) | Values | Goes with |
| --- | --- | --- |
| Split (`split`) | One store (`one-store`), Split by a key (`by-key`) | |
| Split key (`partitionKey`) | one column name: letters, digits and underscores, 63 at most | Split: Split by a key |
| Number of stores (`splitStores`) | 2 to 1024 | Split: Split by a key |
| Read replicas (`readReplicas`) | 0 to 15 | |
| Copies (`copies`) | None (`none`), Asynchronous (`asynchronous`), Synchronous (`synchronous`) | |
| Copies that must confirm (`confirmingCopies`) | 1 to 15 | Copies: Synchronous |
| When the primary stops (`primaryStops`) | Writes refused until it is back (`writes-refused`), A copy is promoted (`copy-promoted`), No single primary (`no-single-primary`) | |
| Promoted by (`promotedBy`) | a line of text, 80 characters at most ("Patroni", "the provider's failover") | When the primary stops: A copy is promoted |
| Backups (`backups`) | None (`none`), Continuous, restore to a point in time (`point-in-time`), Snapshots (`snapshots`) | |

**Checks.** Besides the "goes with" rule: Copies can't be None while Read replicas is above 0
(read replicas are copies), and When the primary stops can't be "A copy is promoted" while Copies
is None. Designs saved before these settings may hold a Split key without a Split; they still load,
and the key is quoted where the questions quote it.

**Questions they answer.** Only the designer sets these, so a chosen value answers the questions
below outright (the question counts as answered and the inspector shows "The design answers"); an
answer written in words comes first, and the settings' answer is shown beside it.

| Question | Answered by the settings when | Otherwise |
| --- | --- | --- |
| `write-growth` (what carries more writes) | Split is "Split by a key", or When the primary stops is "No single primary" | Split, Split key, Number of stores and When the primary stops are quoted; one store needs the designer's reckoning in words |
| `primary-stops` (when the one in charge stops) | When the primary stops is "No single primary"; or it and Copies are both chosen, with Promoted by when a copy is promoted | Read replicas, Copies, Copies that must confirm, When the primary stops and Promoted by are quoted |
| `backups` (the design's) | every store it lists is a database with Backups chosen | each database's Backups is quoted (object storage has no Backups setting) |
| `data-split` | not asked when Split is "One store" | Split, Split key and Number of stores are quoted |
| `read-promise` | | Read replicas and Copies of the store are quoted |

**Growth marks.** Split, Copies, Read replicas and When the primary stops decide whether the
canvas marks a database as a growth ceiling or a single holder (see the
[studio guide](studio-guide.md)).

## Which tile writes a store

A database, cache, search index or object storage is written by one tile, its owner (`owner`);
the other tiles drawn to it read it. The tile whose link fan added the store starts as its writer.
In a design not built from modules the inspector's Options show it first, as **Written by**: a
choice of the applications drawn to the store, or Unspecified (then every tile drawn to it reads
it). Chat sets it with `editTile {tile, owner}`, and Undo takes it back like any setting. A design
built from modules says who owns and may write a database under its ownership and access instead.
A queue's owner (the application next to it) is not offered here.

Which tile writes decides each link's access in the blueprint (`write` from the writer, `read`
from any other), so it decides the tiles `write-growth`, `record-history` and `own-logic-waits`
are about, which links `read-promise` asks about, and the writers a database's growth ceiling
names when its reads go to a read replica. A store has one writer; several tiles that all write
one database can be said only in a note (see [follow-ups.md](follow-ups.md)).

## A link's time limits

A link from a tile the design runs (an application or the CDN) that is a request (Request /
response, a solid line) carries its own time limits: how long the caller waits on that link, and
whether it tries again. They are in `studio/packages/spec/src/studio-link-settings.ts` and stored
on the link's studio binding (`timeoutMs`, `retry`), so the blueprint serves them on the
connection as before.

| Setting (chat's key) | Values | Stored as |
| --- | --- | --- |
| Timeout (`timeoutMs`) | 1 to 300,000 ms | `timeoutMs` |
| Tries again (`retries`) | 0 (never) to 10 more tries | `retry: {mode: "none"}`, or `{mode: "fixed", attempts}` |
| Wait between tries (`retryDelayMs`) | 1 to 60,000 ms; goes with Tries again above 0 | `retry.delayMs` (optional now) |

- **Where the caller's settings already say it.** A Gateway's Request timeout is how long it waits
  for the parts behind it (its `gateway-wait-and-resend` question reads it so), so a Gateway's
  links take Tries again and Wait between tries only, and the link's inspector says where its
  wait is set. An External call module takes its timeout and retries from the link it calls
  through, as it always has.
- **Where a link takes none.** A link from an External API (the outside party's call: say its waits
  in a note), an asynchronous link (it sends and moves on), a queue's Kept in link, and a lane
  entry. The protocol no longer matters: a query to a database or a read from a cache waits as a
  call does, so their links take them too (the HTTP, HTTPS and gRPC limit came from the generator).
- **Where to set them.** The link's inspector (select its line): Time limits, each unset until
  typed and cleared by emptying it; Tries again 0 or empty hides and clears Wait between tries.
  Chat: `setSetting {link, setting, value}`, one row of `getDesign.editableSettings` each, `null`
  to clear; `getDesign` gives a link's `timeLimits`. A link's protocol, interaction, security and
  channel role are not edited. A template that consumes a link keeps its own decision.
- **What reads them.** `outside-call` quotes the Timeout, `outside-repeat` and
  `gateway-wait-and-resend` the tries and the wait, and two links in a row that both try again
  raise `retry-layer`. The builders' page prints "Time limits: Timeout: 2000 ms. Tries again: up
  to 2 more times, 200 ms apart." under the link.

## Every kind's settings

`?` marks an optional setting, unset until chosen. Legacy kinds keep working on saved tiles but
are never added.

| Kind | Settings |
| --- | --- |
| Microservice | Execution, Language, Host, Exposure, Front door; Minimum replicas?, Maximum replicas?, Autoscale on?, Request timeout?, Concurrency limit? |
| Worker service | Execution, Language, Host; Concurrency?, Minimum replicas?, Maximum replicas?, Autoscale on? |
| Gateway | Execution, Host, Exposure, Front door, Routing, Gateway product; Minimum replicas?, Maximum replicas?, Autoscale on?, Request timeout?, Concurrency limit? |
| Identity | Execution, Language, Host, Exposure, Front door, Identity provider; the same optional numbers as a Microservice |
| Uploads | Execution, Language, Host, Exposure, Front door, Transfer; the same optional numbers as a Microservice |
| Database | Engine, Provider; Split?, Split key?, Number of stores?, Read replicas?, Copies?, Copies that must confirm?, When the primary stops?, Promoted by?, Backups? |
| Cache | Engine, Provider; Cache lifetime?, Topology?, Eviction? |
| Message channel | Mode, Provider; Retention?, Partitions or shards?. Where it is kept is a line, not a setting: a queue kept in a database is linked to it (see the [studio guide](studio-guide.md)) |
| Object storage | Provider, Access |
| Search index | Engine, Provider |
| CDN | Provider; Image resizing?, Origin?, Cache redirects? |
| External API | Category, Provider |
| Billing, Redirect, Notifications (legacy) | as a Microservice, with their provider or lookup settings |

A module's Options (a Data access's Pool size, an External call's Circuit breaker and the like) are
settings on the same terms where the module is one the designer writes; `module-settings.test.ts`
lists them.
