# Handoff

## 2026-11-28: Munkee set up from Jeeves

**Done.** Took Jeeves at commit `41109e13` and kept the Studio (lane canvas, inspector, projects),
the chat agent, the read-only blueprint API and their tests. Removed the code generator, every
route, panel and button that generated or exported code (Generate project, the preview and ZIP
routes, archive building), the chat evals, field projects, the old documents and the Docker image.
Removed the built-in studies and the New project chooser: a new install shows "No projects yet"
and New project makes an empty design. The inspector and chat read a fixed copy of the generator's
installed support (`installed-support.json`) so the catalogue behaves as before. Renamed Jeeves to
Munkee (packages, interface, chat instructions, `~/.munkee`, `MUNKEE_*` variables, folder
`studio/`), moved to ports 4400/4410 (4401/4411 in Playwright) and Postgres 54339 with databases
`munkee` and `munkee_e2e`, and squashed the database migrations into one. Tests that used the
studies or field-project designs now seed copies of those designs from the spec package's
fixtures; tests that drove Generate project keep their mouse steps and lose their export steps.
Where they switched Runnable processes on in its dialog, they now save chat's
`setRunnableProcesses` command through the API (`setRunnableProcesses` in `e2e/studio.ts`, which
waits for the mouse's edits to be saved first).

**Checked.** `pnpm install`, `pnpm check`, `pnpm test:e2e`, `pnpm --filter @munkee/web build`,
and `first-run.spec.ts` in a browser: the Studio loads with no projects, New project makes one, a
tile is added by mouse and the chat panel opens.

**Next.** See [follow-ups](follow-ups.md).

## 2026-11-28: Gateway tiles can be added, with their routing and product

**Done.** A Gateway (a front door: a ready-made proxy that routes requests to the services behind
it) is the twelfth kind in the link fan, last in the edge row, so the mouse and chat can add one;
before, only tiles saved earlier could be gateways. A new Gateway is public and asks for no front
door of its own. Its Routing and Gateway product are normal settings, in the inspector and through
chat's `setSetting`, because no generator ever consumed them (`gatewayControls` in
`studio/packages/spec/src/supported-authoring.ts`). Nothing else about settings changed: other
kinds' engines, providers and replica counts are still refused. Needed to draw the "Ride dispatch"
design, whose front door is an Envoy proxy.

**Checked.** `pnpm check` (new `gateway-tile.test.ts`, a chat test, and the fan tests updated to
twelve kinds), `pnpm test:e2e` (`spawn.spec.ts` adds a Gateway by mouse and picks Envoy in its
inspector), `pnpm --filter @munkee/web build`, and by mouse in the running Studio: the fan shows
Gateway, and the Front door's inspector shows Routing and Gateway product.

## 2026-11-28: pilots folder added

- **What changed.** `pilots/` now holds the three pilot briefs, routes and checks, the two ride
  dispatch designs, the generic guardrails and the scripts the agents were run with. It was moved
  here from a separate folder at the owner's request. `tooling/biome.config.json` leaves `pilots/`
  out of lint and formatting, and `AGENTS.md` has a short section on it.
- **Earlier the same day,** a pilot architect made Gateway tiles addable (commit `02a5430`, its
  own tests and checks).
- **How it was checked.** `pnpm check` passes. No code under `studio/` changed.

## 2026-11-29: ride dispatch results

- **What changed.** `pilots/ride-dispatch/RESULTS.md` gives the numbers of the two ride dispatch
  builds and the design or code behind each difference. `pilots/ride-dispatch/results/` holds the
  four result files, and `pilots/ride-dispatch/builds/` the two builders' decision logs. The
  builds, the test suite and the recorded events moved to
  `/home/ash/github/munkee-pilot-lanes/ride-dispatch/`; `pilots/tools/ride-dispatch/measure.sh`
  points there.
- **Lint.** `tooling/biome.config.json` now leaves `.docs/` out, because an image there failed
  the SVG title rule.
- **How it was checked.** `pnpm check` passes. No code under `studio/` changed, so the browser
  tests and the web build were not run.
- **For the next unit.** The test suite's checker has three known faults, listed at the end of
  `RESULTS.md`. Fix them before the test suite is used on another pilot.

## 2026-11-29 GitHub publication

Created the private `ashfordhill/munkee` repository as `origin` for `master`. The upload includes
the owner's pending README edits and the files in `.docs/`. `pnpm check` (667 unit tests),
`pnpm test:e2e` (84 browser tests) and `pnpm --filter @munkee/web build` passed. All ten local
README link targets exist.

## 2026-11-29 Default branch renamed to main

Renamed `master` to `main` on GitHub and in the local checkout. `git remote set-head origin -a`
confirmed GitHub's default is `main`, and `git status -sb` showed the checkout tracking `origin/main`.
## 2026-11-29: notes, and any product name

Unit 1 of 3 (unit 2, questions Munkee asks, and unit 3, a review, are for other agents).

- **Notes (commit A).** A plain-text note (line breaks kept, up to 10,000 characters) on the
  design as a whole, a tile, a module, a link (a connection or a lane entry) and a lane's action.
  One studio command, `setNote {on, note}` (`studio-operations.ts`, targets in
  `studio-notes.ts`, text rules in `note.ts`), is what the inspector's Note field, chat's
  `setNote` and the operations API all send; blank text removes the note, and Undo/Redo take it
  like any edit. The design's note is `architecture.system.note`; every other note sits on its
  studio record (binding, module, connection binding, entry, action), so renames and removals
  carry it. The blueprint (v2 and v3) serves `note` on the system, services, resources, externals,
  modules, connections, entries and actions; chat's `getDesign` shows them. On the canvas a piece
  with a note carries a small mark: tiles, actions, the user (for the design's note, whose
  inspector the user opens), Detailed module rows, module cards and lines (the board gained
  `LineSpec.mark`, drawn outside the layout). Diagram exports leave the marks out.
- **Any product name (commit B).** Every setting that names a ready-made product, engine or
  provider (`studioProductSettings` in `studio-definitions.ts`: Gateway product, Database engine and
  provider, Cache engine and provider, Queue provider, Object storage provider, Search engine and
  provider, CDN provider, External API provider, Identity/Billing/Notifications provider, an
  application's managed Host, and the Browser's provider) takes one of its listed values or a
  typed name (`studioProductSchema`, one line, 80 characters). The inspector's select keeps the
  list and adds "Other (type its name)…", which opens a box for the name; chat's `setSetting`
  takes the name and `getDesign.editableSettings` marks those rows with `alsoTakes`. A name that
  is a listed value or its label in any case ("envoy", "Amazon S3") is stored as that value;
  anything else is kept as typed. Listed engine/provider pairs are still checked by the table; a
  typed engine goes with any provider and the reverse. A plain tile now has a line under its kind label
  for the products it names, listed or typed ("HAProxy", "PostgreSQL · Neon"; its name keeps to
  one line then), and a container's header puts them after its kind ("Service · Fly.io");
  Unspecified, External and Self-hosted name none. Before, no tile showed its product.
- **Why the refusals were there.** Jeeves's YV2-17 (`docs/studio-settings.md` in the Jeeves
  repository: "The normal editor exposes only useful settings with actual consumers in the
  executing installed registry … exact providers … are fixed") hid every setting no installed
  generator consumed. Munkee generates nothing, so these are now design controls
  (`designControls` in `supported-authoring.ts`) wherever nothing generated traces the setting.
  An application's Execution (Docker or managed) was lifted with them, because Host only exists
  while execution is managed.
- **Left refused, and why.** (1) Where a module's template is selected, the stores it uses keep
  its fixed engine and provider (self-hosted PostgreSQL, Redis-compatible, OpenSearch; queue and
  object storage provider self-hosted) and its host keeps Docker: the template consumes them
  (`resourceRules` and `host.execution` in `generation-support.ts`), and another value would be
  an export blocker. (2) An Identity that a template uses as its issuer keeps Keycloak or Auth0
  only (`identity.provider` in `generation-resolver.ts`). (3) A Queue only stubs use, with
  Runnable processes on, keeps unspecified, self-hosted RabbitMQ or Google Cloud Pub/Sub (what
  its processes run). (4) While a design's generation model is refused, these controls wait with
  the rest, as before (V3-18). (5) Not product names, so unchanged: languages, Queue mode, Object
  access, cache topology and eviction, replica counts, CDN options, connection protocols, and
  module settings such as the Rate limiter's Store (memory or Redis) and the Webhook receiver's
  signature format, which templates consume.
- **Decided without asking.** Note limit 10,000; control characters other than tab and line
  breaks are refused, CRLF is stored as LF, and a blank note is removed, never stored. The user's
  line to an action has no ID, so it holds no note (its action does). A design note on a design
  with no system yet names the system with the project's name in the same edit (by mouse); chat
  is told to `editSystem` first. Notes are part of the readiness subject, like all studio intent.
  A typed product name is stored as the setting's value itself; the blueprint has no separate
  flag for it (a listed value is one of the JSON schema's enum options). The Browser's provider
  takes a typed name in the schema, but browser apps aren't tiles, so nothing offers it.
- **Checked.** `pnpm check` (new `notes.test.ts`, `product-names.test.ts`, `routes/notes.test.ts`,
  `note-drafts.test.ts`, `NoteMark.test.tsx`, chat tests, and the Gateway, queue-provider,
  process-settings and OpenAI tool tests updated to the lifted refusals), `pnpm test:e2e` (new
  `notes.spec.ts` and `product-names.spec.ts`; page outlines now include Note and the lifted
  Options; 86 passed), `pnpm --filter @munkee/web build`, and by mouse in the running Studio:
  notes written on the user, a tile, a module, a link, an entry and an action with their marks in
  Detailed and Simple; a Gateway set to HAProxy and a Database to CockroachDB / PlanetScale,
  and a service's host to Fly.io, shown on their tiles in both views.

## 2026-11-29: questions Munkee asks about a design

Unit 2 of 3 (unit 1 was notes and product names; unit 3 is a review by another agent).

- **One home (commit 1).** The 39 questions, the sets of kinds and the 58 situations that raise
  them moved from `pilots/guardrails/rules.json` to `studio/packages/spec/src/design-questions.json`
  (ids kept), matched by `design-questions.ts`: plain, erasable TypeScript that imports only its
  data, so plain Node 24 loads it. `pilots/guardrails/apply.mjs` takes the questions, the sets and
  each asking rule's summary and match from there (a rule names its `situation`); it keeps its own
  matcher for the guardrails. Its output for the sample, the version 2 sample and the wide design
  is byte for byte what it was, and `node test/run.mjs` passes its 17 checks. Nothing in `studio/`
  reads `pilots/`.
- **A design's questions.** `designQuestions(design)` (`studio-blueprint.ts`, layer in
  `studio-questions.ts`) works them out from the design's blueprint. Each has a key (the question's
  id, then `@` and the IDs of its pieces joined by `+`, as `outside-call@orders+payments`), its
  words with the pieces' names, why it matters, what a complete answer says, choices, what the
  settings already say, a place and a state. **Place:** the design's own questions are the design's
  (the system inspector, counted on the user); one whose first piece is a module is that module's;
  one about two tiles with a link drawn between them is that link's; any other is its first tile's.
  Each question has one place. **State:** `does-not-apply` (a reason is stored), `answered` (an
  answer is stored, or every `settledBy` setting has a value), else `open`. IDs never follow names
  in Munkee, so keys survive renames; `rekeyDesign` also rewrites them should an ID ever change.
- **Answering.** `studio.answers` holds `{key, answer?, doesNotApply?}`. One studio command,
  `answerQuestion {key, answer?, doesNotApply?}`, sets either as a `setStudio` edit, so Undo and
  Redo take it; blank text removes that part, an edit that changes nothing is refused, and only a
  question the design raises now can be answered. An answer whose question stops arising stays
  stored, is not shown or served, and is back when the question returns.
- **Studio (commit 3).** A Questions section in the inspector of a tile, a module, a link and the
  design (`QuestionList.tsx`): open ones first and unfolded; each shows the pieces it is also about,
  why it matters, a complete answer, what settings say, suggested choices (a click puts the choice
  in the answer box and saves; the text stays editable), the answer box (autosaves like a note,
  `question-drafts.ts`) and "Doesn't apply here…" with a reason box. The system inspector lists
  every open question grouped by piece with a count (`OpenQuestions`); a click selects the tile,
  module or line. A header button shows the open count and opens that panel. On the canvas a
  small blue count sits in the top-left of a tile, the user and a container, after a module's name
  on its row and card, and on a line beside its note mark (`QuestionMark.tsx`); exports leave it
  out.
- **Chat (commit 2).** `listQuestions {state?, on?}` lists them; `answerQuestion` is a chat command
  that compiles to the same studio command; `getDesign.questions` counts them by state.
- **Blueprint (v2 and v3).** Each question is served on its place (`system.questions`, a service's,
  resource's, external's, component's or connection's `questions`) with its state, answer or
  reason and `answeredBySettings`; `openQuestions` lists the open ones with where each is served.
- **Export fix.** Diagram export wrote the board snapshot's lines into its capture details as
  JSON, and a line's `mark` (a React element, since unit 1's note marks) made that fail with
  "Converting circular structure to JSON". It showed only once questions put marks on most lines;
  `ExportDiagram.tsx` now leaves marks out of the details.
- **For builders.** `pnpm design-notes <blueprint.json>` (`design-notes.ts`,
  `design-notes-cli.ts`, plain Node) prints one Markdown page: the open questions, then the design,
  each tile and module, and each link or entry with something to say, with its note and its
  questions and answers. It refuses a blueprint served before questions existed, in plain words.
- **Decided without asking.** Nobody could answer questions in this run, so every question in the
  test designs is left open except those the tests answer to check answering. A question that
  settings answer outright counts as answered, shown with the settings and "Confirm these were
  chosen", even where Munkee wrote the value itself (a new Rate limiter's limit and window): Munkee
  cannot tell a default from a choice (`pilots/guardrails/README.md`, point 6). The place rules
  above are mine; the guardrails' author files a link question under its first piece. Answer text
  follows the note's rules (10,000 characters); a reason is up to 2,000; a design keeps up to 2,000
  answers. Answers are never pruned. Chat is told to answer with what the person says, or to choose
  when asked and say what it chose.
- **Checked.** `pnpm check` (714 tests; new `design-questions.test.ts`, `questions.test.ts`,
  `design-notes.test.ts`, `routes/questions.test.ts`, `question-drafts.test.ts`,
  `QuestionMark.test.tsx`, a chat test, and the frozen v2 fixture updated for the added fields),
  `pnpm test:e2e` (new `questions.spec.ts`; the page outlines in `inspector.spec.ts` and
  `edit-history.spec.ts` now include Questions; 87 passed, after two earlier runs had three
  unrelated tests fail once each and pass when rerun), `pnpm --filter @munkee/web build`, `node
  pilots/guardrails/apply.mjs --check` and `node pilots/guardrails/test/run.mjs`, and by mouse in the
  running Studio on the `munkee_e2e` database: a design with a gateway, two services, a database, a
  cache, a worker (from the download lane, with its Scheduled task) and an outside API raised 16
  questions (3 for the design, 2 on the gateway, 1 on each service, 2 on the database, 2 on the
  cache, 1 on each gateway link, 2 on the outside API's link, 1 on the worker's Scheduled task);
  adding a Rate limiter added one more, answered by its settings. Counts in Simple and Detailed,
  the panel, a choice, an answer, a reason, Undo and Redo, and `pnpm design-notes` on the served
  blueprint. Chat was not tried in the browser (no model is configured here); its tests cover it.
  The projects made for this were deleted.

## 2026-11-29: review of notes, product names and questions

Unit 3 of 3: a review of units 1 and 2 against their briefs, by reading every commit and by using
the Studio as a designer would. The design made for it, "Review design" in the `munkee` database
(Event tickets: a way in, a gateway, Booking API with a Rate limiter, Catalog API with a Cache
reader, a database, a cache, a queue, a worker and an outside payment provider), is left there.

- **Found and fixed.**
  - *Settings answered questions by themselves.* A question whose settings held every value it
    asks for counted as answered, so a new Rate limiter's limit-and-key question, Munkee's own 100
    requests in 60 s, was "answered" although nobody chose it, the inspector showed no Limit or
    Window for that limiter, and the designer's note said something else. Runnable processes did
    the same for every service's limits. This is the pilot's failure again (values nobody chose),
    and the guardrails' author lists such questions "to be confirmed". Now such a question stays
    open; it is served and listed with `confirmSettings: true` (was `answeredBySettings`), the
    inspector says Munkee may have filled the values in and offers "Confirm the settings" as a
    suggested answer (one click writes "As the settings say: …", still editable), chat is told to
    ask the person, and the builders' page says nobody confirmed them.
  - *A removed tile's answers passed to the next tile with its ID.* The next "Microservice" is
    `microservice` again, so it inherited the removed one's answers. An edit that removes a tile or
    a module now drops the answers about it (`forgetRemovedAnswers` in `studio-operations.ts`);
    Undo brings them back with the piece. Answers about a link still come back when the link is
    drawn again. Unit 2's test that expected the old behaviour now checks it with a link.
  - *Raw values in questions.* "the provider of Front door is set to traefik", "Rate limiter tells
    callers apart by policy", a webhook's "jeeves". Settings are now quoted in the inspector's words
    (Traefik, Self-hosted RabbitMQ, a typed name as typed; the limiter's `policy` reads "Signed-in
    account"), through an optional `label` in the questions' catalogue; `apply.mjs` passes none, so
    the pilots' output is unchanged.
  - *The builders' page.* A tile whose questions all sit on its links said "No note and no
    questions" (the worker, the outside API); every tile and module now ends with where else it is
    asked about. A store link's heading gave only its label ("Reads & writes" on a read-only link);
    it now adds its access.
  - *Chat said "Saved 0 design changes"* after saving an answer: the review's change count now
    counts answers, and says "1 design change".
- **Left** (in `docs/follow-ups.md`): Rate limiter settings the inspector doesn't show; answers
  about removed links kept for good; `stop-time` and `dead-copy` leave workers out, and
  `outside-repeat` can't say "both" (the guardrails' wording). Every brief point and bullet of
  units 1 and 2 was found met otherwise.
- **The design's questions.** 24, read as a builder would: 3 for the design, 2 on the gateway, 1 on
  each service, 2 on the database, 2 on the cache, 2 on the queue, 2 on the Rate limiter, 1 on each
  gateway link, 2 on the payment link, 1 on the publish link, 3 on the consume link and 1 on
  Catalog API's read link. None asked twice or named the wrong piece. Answered 21 (by mouse, by a
  choice, by "Confirm the settings" and through chat), 1 marked as not applying, 2 left open
  (`way-in-limits@gateway`, `consumer-pace@worker-service+message-channel`).
- **Checked.** By mouse in the running Studio: notes on the design, a tile, a module and a link;
  a queue's provider typed as NATS JetStream; answers, choices, a reason; Undo and Redo of answers
  and a note; a link removed (its answer kept, not served) and drawn again (answer back); the open
  questions panel selecting a module; Simple and Detailed counts. Chat through a second server with
  a scripted model on the same database (`listQuestions`, `answerQuestion`, `setNote`,
  `setSetting` with a typed engine, a mark as not applying). `pnpm design-notes` on the served
  blueprint. `pnpm check` (717 tests), `pnpm --filter @munkee/web build`,
  `node pilots/guardrails/apply.mjs --check` and `node pilots/guardrails/test/run.mjs` pass.
  `pnpm test:e2e`: three full runs; each time two to five tests that this work doesn't touch
  (canvas, connect, module menu, product names) failed waiting for the page to load, different
  ones each run, and all passed when run again; every test passed in at least one full run.

## 2026-11-29: a tile's optional numbers and choices are design settings

Made by the architect of the "Card payments" pilot design, which has a database with one read
replica, services at one to four copies and stated time and concurrency limits.

- **What changed.** The optional settings each kind already lists (`studioPerformanceFields` and a
  kind's own optional number fields) are normal settings wherever no template or process consumes
  them (`optionalFields` in `studio/packages/spec/src/supported-authoring.ts`): Minimum and Maximum
  replicas, Autoscale on, Request timeout and Concurrency limit on a service or gateway; Concurrency
  and replicas on a worker; Read replicas on a database; Cache lifetime, Topology and Eviction on a
  cache; Retention and Partitions on a queue; Cache redirects on a CDN. Each is unset until chosen
  and can be cleared; nothing is filled in. The inspector's Options and chat's `setSetting` take
  them, since both read the same controls. Before, they were refused unless a template or Runnable
  processes consumed them, so a design could not say "one read replica" or "four copies" except in
  a note. A setting a process runs (a stub tile's Request timeout with Runnable processes on) stays
  that process's control, with the value it runs.
- **Left refused.** A database's Partition key (a text setting: controls take a number or a listed
  value), a queue's Mode, languages and an External API's category.
- **Checked.** `pnpm check` (new `optional-settings.test.ts`; `gateway-tile`, `stub-queue-provider`,
  `module-generation` and two chat tests updated to the lifted refusals), `pnpm test:e2e` (new
  `optional-settings.spec.ts` sets Read replicas, Maximum replicas and Request timeout by mouse
  with Undo and Redo; the page outlines in `inspector.spec.ts` and `edit-history.spec.ts` and the
  "off" case in `module-authoring.spec.ts` updated), `pnpm --filter @munkee/web build`.

## 2026-11-29: the options of a module you write are design settings

Made by the architect of the "Card payments" pilot design, right after the entry above.

- **What changed.** A module that is declared as a Stub and could not lead a template in its tile
  (a Data access, Event publisher or Event consumer that no Generated module uses, an External
  call, an ID generator, a Redirect responder) now offers its own Options as normal settings
  (`moduleDesignControls` in `studio/packages/spec/src/supported-authoring.ts`): Pool size, Read
  routing and Statement timeout; Batch size, Linger and Transactional outbox; Concurrency, Batch
  size, Retry limit and the replay and receipt days; Circuit breaker; and the like. A number is
  unset until chosen and can be cleared; a choice keeps one of its listed values. The module page
  and chat's `setSetting` take them. Before, they were refused, so a design could not say "this
  publisher has an outbox", "this call has a breaker" or "these reads go to the replica", and the
  questions that depend on those settings (`saved-message-delay`, `breaker-numbers`, the
  replica's `read-promise`) could never be raised by mouse or chat.
- **Left as they were.** A module a template covers keeps only what its template consumes. A
  module that leads a template but is still a Stub because it lacks a connection (an Auth guard
  with no identity service, a Rate limiter with no cache) shows nothing more until it is a
  Template. A module in a design with no module declarations (status Custom, the historical
  designs) keeps its saved settings unshown and unchanged. A consumer's Dead-letter queue is a
  reference, not a number or a listed value, so it stays refused; so do settings on links.
- **For the follow-ups.** "Settings shown nowhere" (a Rate limiter that is not Generated) is not
  changed by this: a Rate limiter leads a template in a service, and in a worker it is a Stub that
  now does show its Limit and Window.
- **Checked.** `pnpm check` (new `module-settings.test.ts`, which also checks that the three
  questions follow the settings; `module-generation.test.ts` updated for a stub's Data access),
  `pnpm test:e2e` (new test in `module-authoring.spec.ts`: an External call's Circuit breaker and a
  Data access's Pool size and Read routing by mouse, with Undo), `pnpm --filter @munkee/web build`.

## 2026-11-29: the "Card payments" design

- **What was made.** A project named "Card payments" in the `munkee` database, drawn for the
  card payments pilot by its architect: a Gateway (HAProxy), two Services, a Worker, a Database
  (PostgreSQL with one read replica), a Queue (typed provider: a table in that database) and an
  External API, with nine modules, a note on the design, on every tile, module and link, and all
  25 of its questions answered. It was built through the operations API with chat's commands
  (`Workspace.applyStudioCommands`), never by writing to the database. The other projects
  ("Review design", "Ride dispatch") were not touched.
- **What it showed about Munkee.** Blueprint version 2 refuses this design (module declarations
  and explicit ownership), so `pnpm design-notes` was run on version 3. A queue that lives in a
  database, a link's own time limits and a tile with entries from both lanes cannot be drawn; the
  design says them in notes.
- **Checked.** The served blueprint has no open question; the Detailed view was exported to PNG
  from the running Studio by its own Export diagram button.

## 2026-11-30: questions on growth, losing a store and running the system

Munkee 2.0, unit 1 of 4 (unit 2 adds database settings and growth-ceiling marks, unit 3 product
lists and three things that cannot be drawn, unit 4 reviews them). The 46 questions of
`pilots/tools/munkee-2/questions-source.md` (S1 to S3 from the owner, A1 to H4 from a review) are
now Munkee's, in `studio/packages/spec/src/design-questions.json`: 52 questions where there were
39, all generic, each choice with when it fits and what it costs.

- **Where each source question went.** New: S1 `write-growth`; S2, S3, G1 and G3 `primary-stops`
  (every database, queue and object storage); G2 `backups` (the design, for its databases and
  object storage); A1 and A5 `record-history`; A8 and B4 `row-growth`; A2, F1 to F5, B2 and half
  of A6 `data-split`; A7 `shape-changes` (the design, for its databases); A9 and H4
  `shared-rules`; A10 and A11 `units-and-facts` (the design); H1, H2 and H3 `watching`; E1 and E2
  `front-door-copies` (each gateway); E3 `caller-identity` (each gateway and each tile an action
  enters); C2 `outside-route` (a tile that calls two or more outside parties). Extended, ids kept:
  E5 `stop-time` (and it now lists workers); A6 and D5 `request-identity-memory`; E4
  `way-in-limits`; C3, C4 and A12 `outside-call`; C1 and C5 `outside-repeat` and `provider-repeat`
  (both now offer "Both"); D1 `message-order`; C1, D2 and D4 `failing-message`; D3
  `consumer-pace`; B1 and B3 `read-promise`; A3 and A4 `own-logic-waits`, now also asked of every
  tile that writes a database. Every database is asked S1 and S2/S3 whatever is drawn to it;
  `write-growth` and `record-history` list the tiles that write to it.
- **The machinery.** A question may have a list of matches of its own (`attachesTo`), and a usual
  reason it does not apply (`notHere`, for `data-split`, `units-and-facts`, `shared-rules` and
  `outside-route`). The inspector offers that reason as one click ("Doesn't apply: Database is one
  store: its data is not split."), which leaves it editable and Undo takes back; chat's
  `listQuestions` gives it as `usualReasonItDoesNotApply` while the question is open. Nothing else
  changed in how questions are shown, counted, served or printed: the inspector, the open
  questions panel, the counts on the canvas, chat, the blueprint (v2 and v3) and `pnpm
  design-notes` all carry the new ones. `pilots/guardrails/apply.mjs --check` reads the list of
  own matches; its sample output, tests and README follow the new questions.
- **The count.** A design of seven tiles (a gateway in front of two services, a database written
  by one and read by the other, a queue between the first and a worker, and an outside API the
  worker calls) raised 20 questions before and 34 after: the design 3 → 8, the gateway 2 → 4, the
  database 2 → 7, the queue 2 → 3, the writing service 1 → 2, the links unchanged at 9 (their
  questions grew instead). Merged to keep it down: S2, S3, G1 and G3; the two split questions; A1
  and A5; A8 and B4; A9 and H4; H1 to H3; E1 and E2. Of the 14 added, three take one click in a
  design with one store (`data-split`, `units-and-facts`, often `shared-rules`). The guardrails'
  nine-tile sample, with two databases, went from 29 to 48 open questions; its test now allows 50
  where it allowed 40.
- **Decided without asking** (also in `docs/follow-ups.md`): one choice list per question, so a
  merged question names its second source's choices in its complete answer; `data-split` is asked
  of every database until unit 2's split setting exists; `primary-stops` covers queues and object
  storage too; the conventions (`shape-changes`, `units-and-facts`, `backups`) are asked once for
  the design, "the same for every store listed unless one is named"; `watching` and
  `shared-rules` arise in any design with a tile. Nobody answered any question in this run.
- **Checked.** `pnpm check` (734 tests; `design-questions.test.ts` checks where each new
  question arises and what it lists, the wording rules (no line of business, every choice says
  when it fits) and the usual reason; `questions.test.ts`, a chat test for
  `usualReasonItDoesNotApply`, and the frozen `nc01-schema2.json` fixture, whose served
  questions were regenerated and nothing else changed). `pnpm test:e2e`: one full run, 88 passed
  and 1 failed (`edit-history.spec.ts:108`: the page never finished loading, the WSL fault in the
  follow-ups), which passed when run again; `questions.spec.ts` now marks a split as not
  applying by its one click, with Undo and Redo, and the page outlines in `inspector.spec.ts` and
  `edit-history.spec.ts` include the new questions. After that run the settings quoted beside
  the new questions were reworded to the inspector's labels ("Read replicas of Database: 1"), and
  `pnpm check` and the three question specs were run again and passed. `pnpm --filter @munkee/web
  build`. `node pilots/guardrails/apply.mjs --check` and `node pilots/guardrails/test/run.mjs`
  (17 checks). By mouse, in a Studio run on the `munkee_e2e` database and driven through
  Playwright: the small design drawn with the link fan and Connect mode raised 34 (the user 8,
  Gateway 4, Orders 2, Catalog 1, Database 7, Message channel 3, the links 9), in Simple and
  Detailed; the database's seven questions in its inspector; a choice and an answer on `write-growth`, the one
  click on `data-split` with Undo and Redo, a choice on `front-door-copies`; the open questions
  panel (31) selected the queue from its question; the served blueprint listed 31 open, and `pnpm
  design-notes` printed the answer, the reason and the open ones. Chat was not tried in the
  browser (only a scripted model runs here); its tests cover it. The check's project was deleted,
  and none is left in `munkee_e2e`; the `munkee` database was not touched.

## 2026-11-30: database settings and growth marks

Munkee 2.0, unit 2 of 4 (unit 1 added the questions; unit 3 does product lists and three drawing
gaps; unit 4 reviews). Commits `8fe4a98` (the settings), `1799d6d` (the marks, worked out and
served), `f839261` (the marks on the canvas and in the inspector) and this one.

- **A database's settings.** Split (One store, or Split by a key with its Split key and Number of
  stores), Copies (None, Asynchronous, or Synchronous with Copies that must confirm), When the
  primary stops (Writes refused until it is back, A copy is promoted with Promoted by in words, or
  No single primary) and Backups (None, Continuous with restore to a point in time, Snapshots).
  Each is optional, unset until chosen (Munkee never fills one in) and clearable, in the
  inspector's Options, chat's `setSetting` and `getDesign.editableSettings`, the blueprint (the
  tile's `settings`) and the builders' page (a "Settings:" line under the database). A setting
  that goes with another's value (`when` on a performance field) shows only while it holds, is
  cleared when it changes (by mouse and chat, `studioSettingsClearedBy`) and is refused through
  chat until it is chosen; the schema refuses contradictions (Copies None with read replicas or
  with a promoted copy). Text controls are new (`supported: {text}`), for the key and Promoted by.
  Read replicas and the old Partition key (now shown as Split key) are where they were.
- **The questions they answer.** A question may now list `answeredBy` settings: settings only the
  designer sets, so a value answers it (`settingsAnswer`, served in the blueprint, chat's
  `listQuestions` and the builders' page; the inspector shows "Settings answer"). An answer in
  words comes first. `write-growth` is answered when the database is split or has no single
  primary, `primary-stops` once When the primary stops and Copies are chosen (with Promoted by
  for a promoted copy), `backups` once every store it lists has Backups. `data-split` is no longer
  asked of a database whose Split is One store. The settings are quoted (`known`) in
  `write-growth`, `primary-stops`, `data-split`, `backups` and `read-promise`; "Partition key of"
  now reads "Split key of".
- **Growth marks** (`growth-marks.ts`, from the blueprint alone). A *growth ceiling*: a part whose
  count cannot grow (a database not split and with a single primary, a standalone cache, a tile
  whose Maximum replicas is no more than its Minimum) that the requests of a lane's action pass
  through, while parts on those paths run more copies than it does. A *single holder*: a database
  with one copy (Copies None, or unset with no read replica) and nothing that takes over. Each says
  in a sentence what is capped or held, why, for which actions, from which tiles, and whose extra
  copies add nothing. Each names its question (`write-growth`, `primary-stops`,
  `front-door-copies`, `service-limits`, `ready-made-part`); once that is answered in words, the
  mark carries the answer and is drawn hollow. No mark can be dismissed. On the canvas a small ink
  glyph sits before a plain tile's kind label (an arrow up to a bar, a 1) or after a container's
  title, with its words as the tooltip; the tile's inspector lists them under its header; exports
  keep them. The blueprint (v2 and v3) serves them as each tile's `marks`, `pnpm design-notes`
  lists them at the top and under their tile, and chat's `getDesign` gives each tile its `marks`.
- **Docs.** `docs/studio-settings.md` (how a setting is added, every kind's settings, the database's
  in full) and `docs/studio-guide.md` (the marks on a tile, the growth marks' rules), both new and
  linked from `AGENTS.md`, which also states the settings convention. `docs/follow-ups.md` lists
  what was decided.
- **Decided without asking** (more in the follow-ups): the settings answer `primary-stops` and
  `backups` outright although those questions ask more details; the Split key is the old
  `partitionKey`; a fixed count is a ceiling only beside parts that run more copies, and parts
  whose copies the design doesn't state count as none; a split database and "No single primary"
  are not ceilings, read replicas and queue partitions are not marked, and only databases can be
  single holders; only a written answer explains a mark; exports keep the marks.
- **Checked.** `pnpm check` (lint, types, 762 unit tests; new `database-settings.test.ts`,
  `growth-marks.test.ts`, `GrowthMark.test.tsx`, a chat test for the settings, the answers and
  `getDesign.marks`, builders' page tests; `optional-settings.test.ts` and
  `design-questions.test.ts` updated; the frozen `nc01-schema2.json` blueprint regenerated: its
  questions say "Split key" and quote read replicas, and its two databases carry their marks).
  `node pilots/guardrails/apply.mjs --check` and `node pilots/guardrails/test/run.mjs` (17
  checks; `sample/questions.md` gains one quoted setting). `pnpm --filter @munkee/web build`.
  `pnpm test:e2e`: one full run, 88 passed and 2 failed (`connection-dots.spec.ts:223` and `:286`, both waiting for the page to load at all: the WSL fault in the follow-ups), which passed when run again; the specs most touched (`optional-settings`, `questions`, `inspector`) passed in it. New `growth-marks.spec.ts` draws the brief's design by mouse and follows the marks
  through the split, the promoted copy and Undo.
- **By mouse**, in a Studio run on the `munkee_e2e` database through Playwright: User → Consume →
  Microservice and Microservice 2 (Connect mode drag) → one Database. With no copies stated the
  database showed only the single holder; with Maximum replicas 4 on both services it showed the
  ceiling too, its inspector saying "Database is one store with a single primary, so every read
  and write to it goes to one copy. Reads and writes come from Microservice and Microservice 2,
  for Consume. More copies of Microservice (up to 4 copies) and Microservice 2 (up to 4 copies)
  add nothing to them." Split by a key (customer_id, 4 stores): the ceiling went, the single
  holder stayed ("Each of the 4 stores …") and `write-growth` turned Answered. Copies
  Asynchronous, A copy is promoted, Promoted by Patroni: no marks, and the open count fell from 23
  to 21. A gateway at up to 4 copies in front of a Microservice pinned to 1 marked the service's
  container in the Detailed view. Answering `write-growth` with its "One primary is enough" choice and a reckoning turned the ceiling hollow, its tooltip ending "Answered in its question: …", and `pnpm design-notes` on the served blueprint listed both marks at the top (`answered`, `open`). The projects made for this were deleted, with
  the four my runs left in `munkee_e2e` (two by a script that timed out, two by the failed tests);
  the 41 older projects there are not this unit's and were left. The `munkee` database was not
  touched.
- **Left.** No mark for a queue's fixed partitions or for a queue or object storage holding data
  alone (no settings say their copies); a worker or notifications tile pinned to its copies has no
  question that can explain its ceiling. The system inspector does not list every mark of the
  design (the canvas does). Chat was not tried in the browser (only a scripted model runs here);
  its tests cover it.

## 2026-11-30: product lists, and three things a designer could not draw

Munkee 2.0, unit 3 of 4 (unit 1 added the questions, unit 2 database settings and growth marks;
unit 4 reviews). Commits `8abfb9a` (product lists), `afe254c` (both lanes), `107451a` (a queue
kept in a database), `5160174` (a link's time limits), `ee66793` (a fix the browser tests found) and this one.

- **Product lists.** Every setting that names a product, engine or provider lists the common
  offerings of its kind, open source and hosted, from `studio-products.ts`: 29 gateways (HAProxy,
  Apache APISIX, Caddy, Tyk, the clouds' gateways and load balancers among them), 39 database
  engines and 28 database providers, 10 cache engines and 11 providers, 29 brokers and queues, 20
  object stores, 15 search engines and 14 providers, 11 CDNs, 27 hosts, and outside APIs by
  Category (payments, email, sign-in, recognition, workflow, and Generic, which lists them all),
  plus the legacy kinds' providers. Each list reads Unspecified, Self-hosted, the products in
  alphabetical order, then External and "Other (type its name)…", which works as before. No list
  value was renamed or removed. A store's Provider list narrows to the providers that run its
  Engine (rows only of pairings Munkee is sure of), an External API's to its Category. A new
  Gateway and CDN name no product; a new Identity keeps Keycloak, which the sign-in templates
  consume. A name typed before its list held it (the Card payments design's "HAProxy") shows in
  the inspector as the listed choice; the design keeps it until that form saves. Chat's
  instructions say the order prefers none and that chat names a product only when asked.
- **A tile both lanes enter.** What stopped it was one rule, "a tile has one entry", in the lane
  commands and the lane findings. A tile now has at most one entry in each lane: both actions
  can reach a front door directly (Connect mode, or `linkTiles` from the other lane). A second
  entry in the same lane, or moving an entry into the lane the tile's other entry holds, is
  refused in plain words; the tile sits in the band both lanes share. Designs stored before read
  as they did, a stored `both` entry still as download.
- **A queue kept in a database.** A solid line from the queue to the database, labelled Kept in,
  says the queue is a table there that its publishers write inside their own transactions and its
  consumers drain (an outbox): drawn in Connect mode, from the queue's link fan (Database) or by
  `linkTiles`; one per queue; no channel role, no store access. The questions of both then apply:
  the queue's `primary-stops` and `ready-made-part` are answered by the line, so is
  `publish-when-queue-away` for a service that writes the same database ("Refused, with the
  change"), and the database's `write-growth` and growth marks count the queue's publishers and
  consumers among its writers. The line's inspector says what it means, `getDesign` marks it
  `keptIn`, and the builders' page says it under the queue, the database and the line. The
  inspector's "Settings answer" now reads "The design answers", since a line answers too.
- **A link's own time limits.** A request link from a tile the design runs takes Timeout (how long
  the caller waits on it), Tries again (0 for never) and Wait between tries, each unset until said,
  in the link's inspector (Time limits) and through chat's `setSetting {link, setting, value}`
  (rows of `getDesign.editableSettings`; `getDesign` gives a link's `timeLimits`). They are stored
  as before (`timeoutMs`, `retry`; a fixed retry's wait is optional now) and served on the
  connection. A Gateway's links take no Timeout: its Request timeout says how long it waits, and
  the link's inspector says so. Links from an External API, asynchronous links and a Kept in line
  take none. The HTTP/HTTPS/gRPC limit (the generator's) is gone, so database and cache links take
  them too. `outside-call`, `outside-repeat` and `gateway-wait-and-resend` quote them,
  `retry-layer` is raised where two links in a row try again, and the builders' page prints
  "Time limits: …" under the link.
- **Docs.** `docs/studio-settings.md` (Product lists, A link's time limits, the queue's line in
  the kinds table), `docs/studio-guide.md` (Lines that say more than a call: both lanes and Kept
  in), `docs/follow-ups.md` ("Product lists" removed as done; what was decided without asking).
- **Decided without asking** (more in the follow-ups): which names the lists hold and leave out
  (no warehouses, no queue libraries, no vendor clouds whose current name was uncertain); rows
  that refuse a listed pairing they lack; Identity keeps its Keycloak default; a typed name is
  shown as the listed one but not rewritten in stored designs; Kept in is a line, not a setting,
  and answers three questions outright; "where the caller's own settings already say them" is the
  Gateway's Request timeout (not a Data access's Statement timeout); Tries again is one number.
- **Checked.** `pnpm check` (lint, types, 784 unit tests; new `product-lists.test.ts` (order, no value
  dropped, rows, categories, no default), `both-lanes.test.ts`, `kept-in.test.ts`,
  `link-settings.test.ts`, chat tests for Kept in, link settings and a listed HAProxy;
  `product-names`, `gateway-tile`, `studio-operations`, `studio-lanes`, `studio-lane-commands` and
  `design-notes` tests follow the new rules). `pnpm --filter @munkee/web build` (the usual chunk
  size warning). `node pilots/guardrails/apply.mjs --check` and `node pilots/guardrails/test/run.mjs`
  (17 checks; `sample/questions.md` regenerated: one more quoted setting, the wait between tries).
  `pnpm test:e2e`, three full runs: the first had 3 failures, a real one (an Identity saved without
  a provider showed Auth0, the alphabetical list's first choice, instead of its template's
  Keycloak: fixed in `ee66793`, a select now shows its template's default) and two spawn tests
  that encoded the old rules (updated); the second had 1 (`questions.spec.ts` read the header's
  count once, before it settled, also seen earlier under load: it now reads the count when the
  header and the panel agree, and passed twice alone); the third passed all 93. New browser tests:
  `both-lanes.spec.ts`, `kept-in.spec.ts`, `link-limits.spec.ts`; `product-names.spec.ts` picks
  HAProxy from the list and narrows a MariaDB's providers.
- **By mouse**, in a Studio run on the `munkee_e2e` database through Playwright: Produce → Gateway;
  the Gateway's product read Unspecified, its list ran Unspecified, Amazon API Gateway … Zuul,
  External, Other (29 products), and HAProxy picked from it showed under the tile. Gateway →
  Microservice → Database (PostgreSQL: 16 providers, Aiven to Supabase), → Message channel →
  Worker service, → External API. A Consume action dragged onto the Gateway in Connect mode gave it
  a second entry; it sat between the lanes with a line from each action. The Message channel
  dragged onto the Database drew a solid Kept in line, whose inspector explained it; the queue's
  two questions turned answered, its count fell from 3 to 1. The call to the External API took
  Timeout 2000, Tries again 2 and Wait 250 (the wait appeared with the tries); the Gateway's link
  showed "How long it waits is Gateway's Request timeout, not set yet." and Tries again only. The
  Detailed view drew it all. A gateway saved with the typed name "HAProxy" showed as the listed
  HAProxy, with no Other box, while the design kept "HAProxy". `pnpm design-notes` on the served
  blueprint said where the queue is kept, the outbox answer and the time limits. The projects my
  runs made, and six that failed runs left in `munkee_e2e`, were deleted; the 41 older ones there
  were left. In the `munkee` database the stored product names were only read, to check that no
  typed name equals a new listed value (none does); nothing was written there.
- **Left.** Stored designs are not rewritten: a name typed before its list held it stays typed
  in the blueprint until the inspector saves that tile. Rows refuse a listed pairing they lack (see
  the follow-ups). Nothing checks a link's Timeout against its caller's Request timeout or a
  deadline, and a Gateway's per-route waits go in a note. `studioConnectionFields` and
  `studioConnectionFieldGroups` (Jeeves's link-field metadata) are still exported but the inspector
  no longer reads them. For a queue kept in a database, no question asks how consumers claim rows
  beyond the queue's own consumer questions, and `row-growth` doesn't quote the queue's Retention.
  Chat was not tried in the browser (only a scripted model runs here); its tests cover it.

## 2026-11-30: review of Munkee 2.0

Munkee 2.0, unit 4 of 4: a review of units 1 to 3 against their briefs (`pilots/tools/munkee-2/`),
by reading every commit and by drawing a system of my own by mouse. The design, "Review design 2"
in the `munkee` database, is left there: a video library. Watch and Upload both enter Front door
(HAProxy, a fixed 2 copies), which calls Catalog API (2 to 8 copies) and Upload API (2 to 4);
Library DB (PostgreSQL, self-hosted, written by Upload API, split by `library_id` into 4 stores,
asynchronous copies promoted by Patroni, a read replica, continuous backups, and a note on its
other writer); Catalog cache (Valkey); Transcode jobs, a queue kept in Library DB, drained by the
Transcoder worker, which calls Moderation API (typed: Sightengine) with its own time limits.

- **Met.** Every numbered point and bullet of the three briefs has its place: the 46 source
  questions merged into the catalogue, generic and with when each choice fits; the database
  settings in the inspector, chat, the blueprint and the builders' page, unset until chosen and
  clearable; the two marks worked out from the graph, on the canvas, in the inspector, the
  blueprint and the builders' page, never dismissible; the product lists, alphabetical; Kept in,
  link time limits and both lanes, each with schema, form, validation, blueprint, chat and page.
  No question names a line of business or calls a choice right.
- **Found and fixed.**
  - *The marks claimed more than the graph.* A ceiling ended "More copies of Catalog API … add
    nothing to them", a claim about capacity (and "them" was unclear), and both marks read unset
    settings as facts without saying so. A ceiling now says "… so every read and write to it goes
    to one copy, however many copies of Catalog API (2 to 8 copies) and Upload API (2 to 4 copies)
    run.", and each database mark names the settings it rests on, set or not ("(Split and When
    the primary stops not set)"). The builders' page's intro follows (`growth-marks.ts`,
    `design-notes.ts`).
  - *The writer of a store could not be chosen by mouse.* The tile whose fan added a database
    became its only writer, settable only through chat's `editTile owner`. In my design that made
    Catalog API (a reader) the writer: `write-growth`, `record-history` and `own-logic-waits` named
    it and missed Upload API, and `read-promise` asked about Upload API's reads. The inspector's
    Options now start with **Written by** (the applications drawn to the store, or Unspecified) on
    a database, cache, search index or object storage in a design not built from modules, with
    Undo (`InspectorForm.tsx`, `writerChoices`). One writer per store is still the model (left).
  - *Questions, reworded with their ids kept.* `stop-time` said "a copy of a service" and
    `round-trips` "one step of a request" while listing a worker ("each part listed"; "handling a
    request or a message"); `front-door-copies` asked a gateway's load a third time after
    `ready-made-part` and `way-in-limits` (now it points to the first); `shared-rules`' "a setting
    for one caller" and `message-order`'s "several copies" said what they meant.
  - *A favourite in a list, and in a placeholder.* A queue's Self-hosted read "Self-hosted
    RabbitMQ", above every other broker and beside RabbitMQ's own entry; the typed-name box said
    "such as HAProxy" for every kind. Now "Self-hosted" (no stored value changes) and "Type its
    name"; `product-lists.test.ts` checks that no entry above the alphabetical ones names a product.
  - *Products never reached builders.* The page quoted a product only inside some questions; a
    typed provider (Sightengine) appeared nowhere. Each tile now has "Settings: Gateway product:
    HAProxy." and the like, in the inspector's words (`productWords`).
  - *A Kept in line read "Transcode jobs calls Library DB"* in a tile's connections; now "is kept
    in".
- **Left** (in `docs/follow-ups.md`): one writer per store; a store link labelled "Reads & writes"
  when its tile only reads; no merges (each would hide answers stored under the merged id);
  Identity's Keycloak default, the one list with a default.
- **The design's questions.** 37: 8 for the design, 4 on Front door, 1 on Catalog API, 2 on Upload
  API, 2 on the cache, 7 on Library DB, 3 on the queue, 10 on the links. 31 answered (24 by mouse,
  most by a choice then details, 1 through chat, 6 by the settings or the Kept in line), 3 marked
  as not applying (`units-and-facts` through chat, `message-age`, `outside-repeat`), 3 left open
  (`watching`, `shared-rules`, `front-door-copies@gateway`, so the front door's ceiling stays
  unexplained). About 7,000 words to read; I'd put a designer at about 80 minutes, two a question;
  entering the answers by mouse took 30 s scripted.
- **By mouse**, in the Studio on the `munkee` database through Playwright: the drawing (fans,
  Connect mode, the second lane's entry), renames, copies, products picked from the lists and
  Sightengine typed, the marks before and after Copies, a promoted copy and the split (Front door's
  ceiling, Library DB's ceiling and single holder) with four Undos and Redos, Kept in, link time
  limits, Written by with Undo, answers with Undo and Redo, the Detailed view. Chat through a
  scripted model on the same server: `editTile owner`, `listQuestions`, `setSetting` on the
  database and on a link, two `answerQuestion`. `pnpm design-notes` on the served blueprint, read
  as a builder.
- **Checked.** `pnpm check` (787 tests; `growth-marks`, `design-notes`, `questions`,
  `product-lists`, `TileInspector`, `GrowthMark` and chat tests follow the new words; the frozen
  `nc01-schema2.json` blueprint regenerated). `pnpm test:e2e`: one full run, 92 passed and
  `inspector.spec.ts` failed on the new Written by in a cache's outline, which I added; a second
  full run passed all 93. `pnpm --filter @munkee/web build` (the usual chunk size warning). `node pilots/guardrails/apply.mjs --check` and
  `node pilots/guardrails/test/run.mjs` (17 checks; `sample/questions.md` regenerated).
