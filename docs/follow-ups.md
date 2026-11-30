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

## Product lists (owner's idea, 2026-11-29)

- **Offer many products, not one or two.** In the ride dispatch pilot the front door's product
  explained much of the difference between the builds, and the product the other architect chose
  (HAProxy) was not on Munkee's list. Each setting that names a product, engine or provider should
  list the common offerings for its kind, as many as are in real use, and keep the typed name.
- **Keep the lists neutral.** Sort them alphabetically, with no default picked and no claim about
  which is better: the owner wants nothing in Munkee that metrics have not backed.
- **Not during a pilot.** Change the lists between pilots, never while an architect is drawing one.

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
lists, change Munkee between pilots, never while an architect is drawing one.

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
