# Follow-ups

Left for the owner to decide. The catalogue (tile kinds, modules, settings and canvas rules) was
copied from Jeeves unchanged, so much of it still speaks of templates and generated code although
Munkee generates nothing.

## Catalogue wording and rules that come from the code generator

- **Installed support.** `studio/packages/spec/src/installed-support.json` is a fixed copy of what
  the retired generator's registry reported as installed (templates, their consumers and output
  paths, callables, the `video-feature` preset, Runnable processes). The mouse and chat still check
  every command against it (`buildSupportedAuthoringCommand`), and it decides which settings the
  inspector offers. Decide whether settings and refusals should stop depending on "installed".
- **The generation model in the design format.** `generation.ts`, `generation-catalog.ts`,
  `generation-support.ts`, `generation-resolver.ts`, `module-generation.ts` and `module-status.ts`
  in `studio/packages/spec/src/`: a design's `generation` section, template selections derived
  from modules, and refusals worded as missing templates ("has no installed adapter", "requires a
  generation gap", "Runnable processes aren't installed in this studio's generator").
- **Words in the Studio.** The module menu's dots and the module page say Generated, Building block
  and You write it; statuses are Template, Stub, Custom and Refused; a module nothing covers says
  "Munkee doesn't generate this; you write it." (`studio/apps/web/src/studio/module-status.ts`,
  `studio/packages/spec/src/module-status.ts`).
- **Runnable processes.** An export option (`generation.processes`) whose only mouse control was a
  checkbox in Generate project, which is gone. Chat can still set it (`setRunnableProcesses`), and
  it still changes what the inspector shows (Request timeout, Concurrency limit, Concurrency, Front
  door, a stub-only queue's Provider). The chat agent's instructions still say it can do "exactly
  what the mouse can". Give it a mouse control, or remove it and the settings that depend on it.
- **Template-only kinds.** YouTube's bindings (`youtube-upload`, `youtube-watch`,
  `youtube-search`), the video modules (Video encoder, Video packager, Video thumbnailer,
  Multipart uploads, Lifecycle writer) and the legacy tile kinds (Billing, Notification, Redirect,
  Gateway) exist for the old templates and studies.
- **Readiness.** `design-readiness.ts`, `readiness-artifacts.ts` and `readiness-subject.ts` check
  designs against template manifests, generated receipts and runtime evidence, and the design scope
  keeps a built-in `tinyurl-create-resolve` profile (`design-scope.ts`,
  `tinyurl-readiness-profile.json`). Blueprint v3 reports this readiness.
- **The blueprint** is still described as "the read-only code-generation boundary", with a JSON
  schema "for a generator outside this repository" (`studio-blueprint.ts`,
  `studio/apps/server/src/design/service.ts`).
- **Old names inside formats.** These keep "jeeves" because they are hashed or stored identities:
  `jeeves.tinyurl.composition.v1`, `jeeves.tinyurl.profile.v1`, `jeeves.template-manifest.v1`,
  `jeeves.generated-receipt.v1`, `jeeves.runtime-evidence.v1`, `jeeves.runtime-suite.v1`/`v2`, the
  generated identities `jeeves-workload-<tile>` and `jeeves-service-<tile>`, and the webhook
  receiver's signature format value `jeeves` (its label now reads Munkee).
- **Comments** across `studio/packages/spec` and `studio/packages/board` cite the old studies
  (TinyURL, marketplace, YouTube v3), plan unit codes (RG05, V3-19, QL04, SD03 and others) and
  generated code.

## Questions (unit 2)

- **Settings shown nowhere.** A question's settings can hold values the inspector does not show:
  a Rate limiter that is not Generated has no Limit or Window field, yet its question quotes them
  ("allows 100 requests in a window"). The question stays open (unit 3), but the designer can't
  change those values by mouse, only answer otherwise in words. Show them, or stop quoting them.
- **Where a question is shown.** The place rules (the design, a module, a drawn link, else the first
  tile) are Munkee's choice, not the guardrails author's. A worker that consumes no queue and has no
  logic of its own raises no question of its own: the guardrails ask a worker only about the queues
  it consumes.
- **Answers about removed links are kept for good.** Answers about a removed tile or module are
  dropped with it (unit 3), but an answer about a link that is removed stays stored (so it comes
  back when the link is drawn again), up to 2,000 answers.
- **Questions that leave a piece out.** `dead-copy` concerns only tiles that answer requests, so a
  worker's copies are not listed. (`stop-time` lists workers, and `outside-repeat` and
  `provider-repeat` offer "Both", since Munkee 2.0 unit 1.)
- **Two matchers for one language.** `pilots/guardrails/apply.mjs` matches the guardrails with its
  own code, and the spec matches the questions with `design-questions.ts`. They read the same match
  language; `apply.mjs` could import the spec's matcher for the rules too.
- **Old pilot blueprints.** The blueprints under `pilots/guardrails/` were built before questions
  were served, so `pnpm design-notes` refuses them; rebuild them with
  `tools/build-blueprints.mjs` to use them there.

## Questions on growth and running (Munkee 2.0, unit 1)

Decided without asking, in the unit that added the 46 questions of
`pilots/tools/munkee-2/questions-source.md` (52 questions now; see the handoff for where each
went).

- **One choice list per question.** The inspector puts one choice in the answer box, so a merged
  question keeps the choices of its main decision, and the other source's choices and their costs
  are named in its complete answer or its why: the clocks of A3 (in `own-logic-waits`), the
  retry and record-keeping choices of C1 and C5 (`outside-repeat`), the cursor choices of B3
  (`read-promise`), the scan choices of B4 (`row-growth`), the operator tools of D4
  (`failing-message`) and the cross-store reads of F5 and B2 (`data-split`). Making each a choice
  of its own needs a second list in the inspector, or more questions.
- **The split is asked of every database whose Split is not One store.** `data-split` (F1 to F5,
  A2, B2 and half of A6) is raised for each database, with "is one store: its data is not split"
  as one click, until its Split is chosen; since unit 2 a database whose Split is One store does not
  raise it.
- **Where the new questions sit.** Once for each database: `write-growth`, `primary-stops`,
  `record-history`, `row-growth`, `data-split`. Once for the design, as conventions for every store
  listed: `shape-changes`, `units-and-facts`, `backups` (databases and object storage). Also
  `primary-stops` for each queue and object storage, since losing one loses work or data (G1
  says "each store"). `watching` and `shared-rules` arise for any design with a tile.
  `caller-identity` is asked of every gateway and every tile an action enters directly.
- **The count.** A design of seven tiles (a gateway, two services, a database, a queue, a worker
  and an outside API) raised 20 questions before and 34 after. A database now carries seven
  questions of its own, so a design with two pays for them twice: the guardrails' nine-tile sample
  went from 29 to 48 open questions, and `pilots/guardrails/test/run.mjs` now allows 50 where it
  allowed 40. Fewer would mean folding more into fewer, longer questions.
- **The usual reason it does not apply** (`notHere`) is offered for `data-split`,
  `units-and-facts`, `shared-rules` and `outside-route`. The blueprint doesn't serve it; builders
  see the reason only once someone has chosen it.

## Checks a picture can't do (card payments pilot, 2026-11-30)

The owner's aim: Munkee must do better than a Mermaid drawing and a prompt, by taking verification
off people. Munkee knows the graph, which tiles have copies and which are ready-made software with a
fixed count; a drawing doesn't. Both ideas below come from the card payments pilot. Like the product
lists (done in Munkee 2.0 unit 3), change Munkee between pilots, never while an architect is
drawing one.

- **Growth ceilings.** (Asked since Munkee 2.0 unit 1: `write-growth` on every database. Marked
  on the canvas, with a database's Split, Copies, When the primary stops and Backups, since unit 2:
  see the next section.) A tile with a fixed count that every request of some kind passes through caps
  that work: more copies of the services in front of it do no more. Munkee can find each such tile
  from the graph and ask the designer what carries more work when copies grow: nothing, with the
  reckoning that the stated load fits; the data split by key across several stores; or a store that
  grows by itself. It could also mark the ceiling on the canvas. In the pilot the Munkee design put
  every decision through one PostgreSQL primary. In the first of three measured runs it held 400
  payments a second at 1, 2 and 4 copies alike, while the Mermaid design, which split cards across
  three databases, held 1,600. The ground rules say more copies should mean more work done. Nothing
  in Munkee asked about it: its 92 guardrails and 39 questions concern correctness, and a database
  tile offers Read replicas, which only spread reads.
- **Losing the primary.** (Asked since Munkee 2.0 unit 1: `primary-stops` on every database,
  queue and object storage; a database's settings say and answer it, and the canvas marks a
  single holder, since unit 2.) For a database with a read replica, ask what happens to writes when the
  primary stops (refused until it is back, or a replica promoted, and by what) and whether
  replication is synchronous or asynchronous (what a promotion may lose). Neither design in the
  pilot fails over. A pilot can only tell failover apart if a container stays down longer than
  failover takes; the current stop test keeps it down 30 s, about as long as failover takes to act.

## Database settings and growth marks (Munkee 2.0, unit 2)

Decided without asking; the rules are in [studio-settings.md](studio-settings.md) and
[studio-guide.md](studio-guide.md).

- **The settings answer questions outright.** Only the designer sets Split, Copies, When the
  primary stops and Backups, so a set value counts as an answer (`answeredBy`), unlike settings
  Munkee may fill in (`confirmSettings`). `primary-stops` is answered once When the primary stops
  and Copies are chosen (and Promoted by, for a promoted copy), although the question also asks
  where the copies are, how the old primary is fenced off and which writes a promotion may lose;
  `backups` once every store it lists has Backups (object storage has none, so a design with
  object storage keeps it open). If the owner wants those details asked, make the settings only
  quoted (`known`) there.
- **The Split key is the old Partition key** (`partitionKey`), shown only while Split is "Split by
  a key". Designs saved with a key and no Split still load and are quoted ("Split key of …").
- **What a ceiling compares.** A part with a fixed count N is a ceiling only when parts on its
  requests' paths run more than N copies, as their Minimum and Maximum replicas say. Parts whose
  copies are not stated count as none, so a design that says nothing about copies shows no
  ceiling; one that fixes every count at the same number shows none either. A database compares
  its writers (and readers, when reads are capped) and what is in front of them; any other part,
  what is in front of it and behind it.
- **What is not a ceiling.** A database split by a key (its number of stores is fixed, but the
  brief counts a split store as one that grows; `data-split` asks whether stores can be added), a
  database with "No single primary" (a multi-primary store that copies every write everywhere does
  not grow writes, but the design cannot say which kind it is), read replicas (a fixed count for
  reads), and a queue's fixed partitions (more consumers than partitions add nothing). The last is
  the clearest candidate for a third mark.
- **Single holders are databases only.** A queue or object storage has no setting for its copies,
  so the graph can't say it holds its data alone; a cache holds copies of data kept elsewhere.
- **Which question explains a mark.** `write-growth` (a database's ceiling), `primary-stops` (a
  single holder), `front-door-copies` (a gateway), `service-limits` (a service, uploads, redirect,
  billing) and `ready-made-part` (a cache, an identity provider). A worker or a notifications tile
  pinned to its copies has no such question, so nothing explains its ceiling but a note. Only an
  answer written in words explains a mark; a reason for not applying does not.
- **Exports keep the growth marks**, unlike the note and the open-question count: they describe
  the design, and a reviewer may only see the picture.

## Product lists and three drawing gaps (Munkee 2.0, unit 3)

Decided without asking; the rules are in [studio-settings.md](studio-settings.md) and
[studio-guide.md](studio-guide.md).

- **What the lists hold.** Written from what was known, without the web, keeping only names
  certain to exist and in real use (`studio-products.ts`). Left out on purpose: data warehouses
  (Snowflake, BigQuery, Redshift) from Database engines, as a Database is a store services read and
  update; queue libraries kept in a database (pg-boss, River, Oban and the like) from Message
  channel providers, since the Kept in line says that now; vendors whose current product name was
  uncertain (Crunchy Data, Yugabyte's and SingleStore's clouds, Timescale's). Vector stores are
  Search index engines. Each can be typed, and a list may grow.
- **Engines and providers.** A row lists only pairings Munkee is sure of, so a real pairing of a
  listed engine and a listed provider that the row lacks is refused ("Provider … is incompatible
  with database engine …"); typing the provider's name doesn't help, because a typed name that is
  a listed one's words becomes that listed value. If this bites, make the rows narrow the list
  without refusing.
- **Order and no default.** Unspecified and Self-hosted first, External last, the products
  alphabetically between. A new Gateway and CDN start Unspecified; a new Identity still starts
  with Keycloak, because the sign-in templates consume it and an Identity without Keycloak or Auth0
  refuses the modules that verify sign-ins. The legacy Billing and Notifications kinds keep their
  defaults (they are never added now). An External API's providers narrow to its Category.
- **Names typed before.** A design keeps a name typed before its list held it ("HAProxy" in the
  Card payments design, "Valkey" in another): the inspector shows it as the listed choice, and the
  stored value becomes the listed one only when that form next saves. The blueprint serves what is
  stored.
- **A queue kept in a database is a line, not a setting.** A solid link from the queue to the
  database (Kept in), drawn like any other, so the canvas, notes, Undo, chat and the blueprint all
  work as for any link. Its meaning comes from its ends, not its label; it has no channel role and
  no store access, and a queue is kept in one database at most. It answers the queue's `primary-stops` and
  `ready-made-part` (the database's copies, product and allowance) and, for a service that writes
  the same database, `publish-when-queue-away` ("Refused, with the change"); `write-growth` and the
  growth marks count the queue's publishers and consumers as the database's writers. The inspector
  label "Settings answer" now reads "The design answers", since a line can answer too.
- **A link's time limits.** Offered on request links from tiles the design runs. "Where the
  caller's own settings already say them" was read as the Gateway's Request timeout (its question
  reads it as the gateway's wait), so a Gateway's links take Tries again only. A Data access
  module's Statement timeout was not read as saying the link's wait (a query's limit on the
  server is not the caller's wait), so database links take a Timeout too; the HTTP/HTTPS/gRPC
  limit, the generator's, was dropped. Retries are one number (0 for never) and an optional wait;
  chat's keys are `timeoutMs`, `retries` and `retryDelayMs`. Nothing checks that a link's Timeout
  fits inside its caller's own Request timeout, or that tries times the timeout fits a deadline,
  and a Gateway with different waits for different routes can say them only in a note.
- **Entries from both lanes.** A tile has at most one entry in each lane. Entries stored as
  `both`, from before Munkee, still read as download, not as two entries.

## Review of Munkee 2.0 (unit 4)

Found by reviewing units 1 to 3 and drawing a video library by mouse; left for the owner.

- **One tile writes a store.** Munkee's access model (from Jeeves) gives a store one writer, its
  owner; every other tile drawn to it reads it. A design where two services and a worker all write
  one database can name only one of them (Written by, since unit 4), so `write-growth`,
  `record-history` and `own-logic-waits` are about that one, and a database whose reads go to a
  read replica has a write ceiling that names only it. Several writers need a choice on each store
  link (reads, writes, or both) in the design format, its schema, form, chat and blueprint; or
  packages, which nothing draws. Until then, say the other writers in a note.
- **A store link's label.** A link into a store is labelled "Reads & writes" when drawn, whether
  its tile writes or only reads; the inspector's connection list and the builders' page add the
  access ("reads from", "read access"). Labelling a reader's link "Reads" would need the label to
  follow Written by.
- **The count.** The review's design (a front door both lanes enter, two services, a database, a
  cache, a queue kept in the database, a worker and an outside API: 8 tiles) raised 37 questions:
  8 for the design, 4 on the front door, 7 on the database, 3 on the queue, 2 on the cache, 1 or 2
  on each service and 10 on the links. About 7,000 words to read (about 190 a question) and some
  80 minutes for a designer to answer them, settings and the Kept in line answering 6 at once.
  Narrowed: `front-door-copies` no longer asks the load that `ready-made-part` and `way-in-limits`
  ask. Not merged, because a merge stops serving answers stored under the merged id (the owner's
  designs have them): `message-age` into `failing-message` (both about a message that should not
  be acted on), `round-trips` into a database's `ready-made-part` (both about its load), and the
  gateway's three questions that each touch its load.
- **Identity still starts with Keycloak** (see unit 3 above): the one product list with a default.
  The sign-in templates and the generation resolver read an unset provider as Keycloak, so
  removing it touches them and the sign-in browser tests.

## Left as they were

- **Test designs.** Tests bring their own designs: the old studies and the small field-project
  designs some tests used were moved into `studio/packages/spec/src/fixtures/` (`studies/`,
  `workload.ts`, `youtube-v2-design.json` and others). Nothing in the product offers them. Some
  test names still carry their old unit codes (RG12, WD10 and others).
- **Unused CSS from Jeeves**, unused there too: `msg-u`, `lane-kind-icon`, `lane-kind-name`,
  `lane-owner-fallback`, `w3`, `studio-component-meta`, `studio-inspector-tabs`,
  `studio-legacy-access`.
- **CI.** `.github/workflows/ci.yml` runs the checks on GitHub, but the repository is local only.
- **No Docker image.** Jeeves's single-container image packaged the generator and field-project
  inputs, so it was not carried over. `pnpm test:e2e:docker` (Playwright in Docker) remains.
- **E2E under WSL.** A run can fail when WSL reports `net::ERR_NETWORK_CHANGED` while Vite serves a
  module, leaving a blank page; the same tests pass when run again.
