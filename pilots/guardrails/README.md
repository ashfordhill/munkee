# Guardrails for Munkee designs

A Munkee design says which pieces exist and how they are linked. It does not say what must
happen when a message arrives twice, a copy stops halfway or an outside party goes quiet. These
guardrails are that missing part, as text. Each one holds for any system drawn with Munkee's
catalogue, attaches to a kind of piece or to a pattern of pieces, and can be picked out for a
design by a script, so the right ones are handed to whoever writes the build plan and the code.

Many guardrails leave a value open: a time limit, a choice between two ways, the name of a store.
Each such gap is also a question for the designer, to be answered in Munkee while the design is
drawn, so that builders get the answer with the design and do not have to guess.

| File | What it is |
| --- | --- |
| `rules.json` | The 92 guardrails and the kinds left without a guardrail. |
| `apply.mjs` | Picks the guardrails, or the questions, for one blueprint. Needs only Node 24, the two JSON files beside it and Munkee's questions (below). |
| `catalogue.json` | A snapshot of Munkee's kinds and module slots, read from Munkee's code by `tools/extract-catalogue.mjs`. |
| `sample/` | A small blueprint in the real format (versions 3 and 2 of the same drawing) and the output for it. |
| `test/` | `run.mjs` checks the rules and the script against blueprints that Munkee's own code produced. |
| `tools/` | The two scripts that read the Munkee repository. |

The questions (the 39 the guardrails raise, and 13 that Munkee 2.0 added on growth, losing a store
and running the system), the named sets of kinds the matches use, and the 58
situations that raise questions now live in Munkee itself, in
`studio/packages/spec/src/design-questions.json`, matched by `design-questions.ts` beside it, so
that the Studio asks them while a design is drawn. `apply.mjs` reads them from there (Node 24
loads that TypeScript file as it is): there is no second copy here. A guardrail that asks
questions names its situation (`attachesTo.situation`, the guardrail's own id), and finds its
places by that situation's `summary` and `match`.

## Use

```sh
node apply.mjs <blueprint.json>               # the guardrails for that design, as Markdown
node apply.mjs <blueprint.json> --unmatched   # the kinds in the design that no guardrail matched
node apply.mjs <blueprint.json> --questions   # what a designer must answer before it is built
node apply.mjs --check                        # checks rules.json against itself and the catalogue
node test/run.mjs                             # seventeen checks on Munkee-built blueprints
```

A blueprint is what Munkee serves at `GET /projects/:id/blueprint` (version 2) or with
`?version=3`. Both work. A design drawn with modules in today's Studio is saved as schema 3, and
Munkee refuses to serve that as version 2, so in practice expect version 3.

The output puts each guardrail under the piece whose builder has to act on it (a tile, or a
module inside a tile), with the real names filled in. Under each piece the guardrails are grouped
by flow where the blueprint has flows. A guardrail appears once for each place it applies; "with"
names the other pieces that place involves.

## What a guardrail holds

```json
{
  "id": "change-and-message-together",
  "covers": ["change-plus-message"],
  "attachesTo": {
    "summary": "an event-publisher module with its outbox enabled, linked to a queue through its channel slot and to a database through its outbox slot",
    "kinds": { "tiles": ["queue", "database"], "modules": ["event-publisher"] },
    "match": [
      { "bind": "channel", "from": "moduleLinks", "where": { "$module.kind": "event-publisher", "$module.settings.outbox": "enabled", "$slot": "channel" } },
      { "bind": "outbox", "from": "moduleLinks", "where": { "from": { "ref": "channel.from" }, "$slot": "outbox" } },
      { "bind": "publisher", "is": "channel.$module" },
      { "bind": "service", "is": "channel.$host" },
      { "bind": "queue", "is": "channel.$target" },
      { "bind": "database", "is": "outbox.$target" }
    ],
    "attach": ["publisher", "queue", "database"],
    "anchor": "publisher"
  },
  "text": "Because {service} must change {database} and announce the change on {queue} as one decision, …",
  "why": "Writing to a store and to a queue as two separate steps leaves them disagreeing whenever a stop or an error falls between the two.",
  "observe": "While {service} is making changes, make {queue} unreachable and kill {service} right after a change has been stored: …"
}
```

- `text` has one of the two forms: "When *edge case* happens, *what must happen*." or "Because
  *piece A* must *coordinate what* with *piece B*, *the behaviour*."
- `why` is the failure it prevents, in one sentence.
- `observe` is one sentence a tester can act on without seeing the code. It is the seed for a
  test that does not depend on the language the system is written in.
- `covers` says which of the eleven topics it serves (the list is under `topics` in `rules.json`).
- `attachesTo.summary` says in words what `match` says for the script.

A guardrail never states a number the designer did not choose. Where the design has the number,
the text quotes it (`{link.timeoutMs[ ms]|…}` becomes "800 ms"). Where it has none, the text says
that one must be chosen and written down. `--check` refuses any digit in a rule's own words.

## How matching works

`apply.mjs` reads the blueprint into eight collections. A field whose name starts with `$` is
worked out by the script. Every other field is the blueprint's own, by its own name.

| `from` | Blueprint source | Worked-out fields |
| --- | --- | --- |
| `services` | `services[]` | `$type` `"service"`, `$kind`, `$lanes` |
| `resources` | `resources[]` | `$type` `"resource"`, `$kind`, `$lanes` |
| `externals` | `externals[]` | `$type` `"external"`, `$kind` (`external-api` for `source: "element"`, `external-system` for `source: "context"`), `$lanes` |
| `tiles` | the three above together | as above; for a rule about tiles whichever array they are in |
| `modules` | `services[].components[]` | `$type` `"module"`, `$kind`, `$host` (its service) |
| `connections` | `connections[]` | `$from`, `$to` (the tiles at its ends; absent for the `system` end) |
| `moduleLinks` | `componentLinks[]` | `$module`, `$host`, `$target` (a tile or a module), `$via` (the connection it traces), `$slot` |
| `entries` | `entries[]` | `$element` |

A `match` is a list of steps. Each step binds one variable, and a later step may refer to an
earlier one, so a pattern of several pieces is a join.

| Step | Meaning |
| --- | --- |
| `{ "bind": "x", "from": "<collection>", "where": {…} }` | `x` is any row of the collection that passes `where`. |
| `{ "bind": "x", "is": "y.path" }` | `x` is the piece found at that path of an earlier variable. |
| `"optional": true` on either | If nothing fits, `x` is empty and the match goes on. |
| `{ "none": [steps] }` | The match goes on only if these steps find nothing. |

`where` maps a dotted path to a condition, and all must hold:

| Condition | Holds when the value at the path… |
| --- | --- |
| `"queue"`, `300`, `true` | equals it |
| `{ "in": ["a", "b"] }` or `{ "in": "@requestTiles" }` | is one of them (`@name` is a set under `sets` in Munkee's `design-questions.json`) |
| `{ "exists": true }` | is present (`false`: is absent) |
| `{ "gt": 0 }` | is a number above it |
| `{ "ref": "x.path" }` | equals that value of an earlier variable |
| `{ "neRef": "x.path" }` | differs from it |
| `"$or": [where, where]` (as a key) | at least one of the alternatives holds |

Three more fields say what a match means:

- `attach` lists the variables the guardrail attaches to (tiles and modules). One distinct set
  of attached pieces is one place, and the guardrail is printed once for it. A variable that is
  only there to join or to be quoted (a link, a setting) does not multiply the output.
- `anchor` is the attached piece it is printed under.
- `flowOf` lists the pieces whose flows it belongs to. Left out, that is the anchor alone.

A guardrail that asks questions has `"situation": "<its id>"` in `attachesTo` in place of
`summary` and `match`, which are in Munkee's `design-questions.json` under `situations` with the
questions it asks. `change-and-message-together` above is one: its summary and match are as shown,
but they are kept there.

`kinds` repeats, for people and for `--check`, which kinds the attached pieces can be. The
script refuses to attach a guardrail to a piece whose kind is not listed there, so the two
cannot drift apart.

Placeholders in `text`, `why` and `observe`: `{x}` is the name of piece `x`. `{x.path}` is a
value. `{x.path[ ms]|y.path|[words]}` takes the first alternative that has a value, adds its
unit, and falls back to the words in square brackets. A placeholder with no value and no
fallback is an error, not an empty space.

### Flows

A blueprint has no list of flows. It has `actions` (at most one for each of the two lanes,
download and upload) and `entries` (the tiles an action reaches directly). A flow here is one
action together with every tile downstream of its entries, following links in their own
direction. A tile that both actions reach belongs to both, as it does in Munkee's own lane bands.
A guardrail belongs to the flows of its `flowOf` pieces, and a module to the flows of its
service. Pieces are printed in flow order (entries first, then breadth first), each tile followed
by its modules. A blueprint with no actions or no entries gets no flow headings.

### `--unmatched`

Lists every kind of tile or module in the design that no guardrail attached to, with the pieces
of that kind. It tells apart a kind left without a guardrail on purpose (the reason comes from
`uncovered` in `rules.json`) from a kind that has guardrails whose patterns are not drawn here.
A second list names single pieces no guardrail reached although their kind was matched elsewhere.

A gateway, an identity provider, a database, a cache, a queue and a search index are never listed:
the guardrail about a ready-made part's allowance attaches to each of them wherever it is drawn.

## Questions

A guardrail tells a builder what must hold. Where it says that a value "must be chosen and
written down", somebody has to choose it, and in a measured build nobody had: the builders named
a guardrail as the place where an answer should have been for twelve of the things they had to
decide for themselves. A question puts that choice to the designer. The guardrails stay as they
are, as rules for builders. The questions come on top.

There are 52 questions, under `questions` in Munkee's
`studio/packages/spec/src/design-questions.json`. 58 of the 92 guardrails ask at least one. A guardrail that leaves nothing open asks none.
Thirteen come from no guardrail: Munkee 2.0 added them (how the writes of a database grow, what
happens when its primary stops, the history and age of its rows, a split across stores, backups,
the copies of a front door, who is calling, and watching a running system), and they are raised by
matches of their own.

### What a question holds

```json
{
  "id": "outside-call",
  "scope": "link",
  "about": ["service", "external"],
  "ask": "How long does {service} wait for {external}, how many calls to it may be waiting at once and how many a second may all copies of {service} make together, and what becomes of the work in hand when {external} does not answer in time?",
  "why": "With no limit calls pile up behind a slow outside party until {service} answers nothing at all, a limit counted in each copy grows with the number of copies, and with no decided answer each code path fails in its own way.",
  "answer": "A time in milliseconds, a number of calls at once, a rate for all copies together (and for each destination where they differ), whether the call is made before, inside or after the step that saves the change it belongs to, and one of the choices.",
  "choices": [
    { "choice": "It fails in a way that can be tried again", "when": "Fits when the work cannot be done without {external}; nothing is decided blind, but slowness at {external} becomes refusals." },
    { "choice": "It goes on without that part", "when": "Fits when {external} only adds to a result that is still of use without it; nothing waits, but the result is decided with less to go on." },
    { "choice": "It is accepted, and the call is made later", "when": "Fits when nobody needs the result at once and the call can safely be made afterwards; the answer is quick, but the work needs a pending state and a way back if the call fails." },
    { "choice": "It is held for a person to decide", "when": "Fits when neither refusing nor going on without {external} is acceptable; it needs a pending state and someone who looks." }
  ],
  "known": [{ "path": "link.timeoutMs", "says": "{service} waits {link.timeoutMs} ms for {external}" }]
}
```

| Field | What it is |
| --- | --- |
| `id` | Stable. An answer stored against it stays with the question if the wording is improved. |
| `ask` | The question: one sentence, put to the designer, naming the pieces of the design. |
| `why` | One sentence on what goes wrong, in a way that can be measured, when nobody decides. |
| `answer` | What a complete answer says: a number with its unit, one of the choices, the name of a part. |
| `choices` | Where only a few answers are sensible: each one, with a line on when it fits. Left out otherwise. |
| `scope` | `design`: asked once for the whole design. `piece`: once for each piece. `link`: once for each link. |
| `about` | The variables that make up the scope: none for `design`, one for `piece`, two or more for `link` (the ends, and a third piece where the link is a pattern of three). |
| `known` | Settings that bear on the answer. Where the design has one, `says` is printed beside the question. |
| `settledBy` | Settings that answer it outright. Where the design has all of them, the question is not asked. |
| `concerns` | Variables whose pieces are listed under the question, for one that is asked once about several pieces. |
| `notHere` | Where many designs lack what it asks about (a store split across several): the usual reason it does not apply, which the Studio offers as one click. |
| `attachesTo` | A match of its own (`summary` and `match`), or a list of them, for a question that no rule raises or that is also raised where no rule matches. Left out for the rest. |

The words of a question may use only the variables it is `about`, so that it reads the same
whichever rule raises it. Like a guardrail, it states no number of its own: `--check` refuses a
digit, a product or hosting word, a second sentence in `ask` or `why`, and a scope that does not
fit the number of pieces.

### How questions are matched

A guardrail's situation (in `design-questions.json`) names its questions:

```json
"asks": ["gateway-wait-and-resend", { "id": "service-limits", "as": { "service": "caller" } }]
```

Wherever the guardrail matches, each of its questions is raised with the guardrail's own
binding, so the question names the same pieces the guardrail does. `as` says which of the
guardrail's variables stands for a variable of the question when the names differ (here the
caller of a call is the service whose limits are asked for). It may be a path:
`"consumer": "channel.$host"` is the service that holds the module.

- **Once.** A raised question is identified by its id and the pieces it is `about`. Raised again
  for the same pieces, by the same guardrail or another, it is the same question. The output lists
  the guardrails that need the answer ("Needed by"). Four guardrails need the limits of the
  sample's Service A, and it is one question.
- **Not where a piece is missing.** A question about a piece that is not drawn is not raised:
  a webhook receiver whose sender is not on the canvas is not asked how the sender is checked.
- **Answered by the design.** If every `settledBy` setting has a value, the question is moved to a
  short list at the end, with the values, to be confirmed. `unspecified` is not a value. This
  matters because Munkee fills some settings in by itself (point 6 below): the sample's version 3
  says one copy of Service B handles 1000 requests at once, and nobody typed that.
- **A match of its own.** `message-order` is also raised by every queue, because a publisher
  needs the answer even when no consumer is drawn; `stop-time` also lists workers, and
  `own-logic-waits` is also asked of every tile that writes a database. The 13 questions Munkee
  2.0 added are raised only by matches of their own.

`--questions` prints the open questions grouped by piece, in the same order as the guardrails:
first those for the whole design, then each tile and its modules. A question about a link is
printed under the first piece it is about, and "with" names the rest.

### The bar, and how long the list gets

A question is here only if its answer changes the code, or how the system behaves under load or
failure. What a competent builder decides the same way without asking is left out (the wording
of a refusal, the name of the field that carries a request identity, how often signing keys are
fetched), and so is anything about taste.

Questions that are always answered together are one question: the three limits of a service; a
gateway's wait and whether it resends; the size, the time and the signed address of an upload;
the age, the removal and the wait of a cache.

| Design | Tiles | Open questions |
| --- | --- | --- |
| The sample | 9 | 48 (29 before Munkee 2.0) |
| The sample without its second database | 8 | 38 (25) |
| The sample without its outside party and its identity provider | 7 | 43 (24) |
| The sample without all three | 6 | 33 (20) |
| The wide test design | 24 | 103 (76) |

Most of Munkee 2.0's questions are asked once for each database (five) or once for the design
(five), so a design with two databases pays for them twice; `test/run.mjs` now allows 50 open
questions for the sample, where it allowed 40.

### The lessons of the measured build

| Lesson | Question | Guardrail |
| --- | --- | --- |
| Where excess requests are refused, and whether each kind of request has a limit of its own | `way-in-limits`, for each way in | `excess-refused-at-the-way-in` (new) |
| How many round trips to a store one step takes | `round-trips`, for each database | `few-round-trips-for-a-step` (new) |
| How much one group may take in one pass | `consumer-pace`, for each queue and consumer; `task-run`, for each scheduled task | `one-group-cannot-fill-a-pass`, `run-shared-between-groups` (new) |
| Which product a ready-made part is, given its allowance | `ready-made-part`, for each gateway, identity provider, database, cache, queue and search index | `ready-made-part-carries-its-load` (new) |
| Which clock a time limit runs on | `message-age`, for each queue and consumer; `own-logic-waits`, for each service with logic of its own | `message-age-by-one-clock` (new), `later-work-outlives-the-copy` |
| How a copy that stops is noticed | `dead-copy`, once for the design | `dead-copy-stops-getting-requests` (new) |

Elsewhere something expires too, but there the clock is not a choice, and the guardrail already
names it: a session and a scheduled task go by the database's clock, a signed message by its
sender's stamp, a cache entry by the moment it was written.

`ready-made-part-carries-its-load` is the one guardrail that speaks of a product and of an
allowance, which the first bar left out. The owner asked for it. It still names no product.

Going through the catalogue raised three more questions that showed a guardrail was missing:
`upload-terms` (`upload-over-limit-refused`), `failing-message` for how long an attempt may hold
a message (`attempt-ends-before-redelivery`), and `withdrawn-sign-in`
(`withdrawn-sign-in-stops-working`).

### What each kind of piece is asked

| Tile | Questions |
| --- | --- |
| `service`, `uploads`, `redirect`, `billing` | `service-limits`. As a way in: `way-in-limits`. With logic of its own: `own-logic-waits`. Once for all of them: `stop-time`, `dead-copy`, `request-identity-memory`. |
| `worker` | The three questions of each queue it consumes. With logic of its own: `own-logic-waits`. |
| `billing`, `notification` | Also `provider-repeat`. |
| `uploads` | Also `upload-terms`. |
| `gateway` | `ready-made-part`, `way-in-limits`, and `gateway-wait-and-resend` for each service behind it. |
| `identity` | `ready-made-part`. |
| `database` | `ready-made-part`, `database-connections`, `round-trips`, and `read-promise` for each service that only reads it. |
| `cache` | `ready-made-part`, `cache-contract`. |
| `queue` | `ready-made-part`, `message-order`. |
| `search` | `ready-made-part`, `index-source`, and `read-promise` for each reader. |
| `object-store` | None of its own: `upload-terms` and `orphan-objects` are asked of the service that writes it. It is paid for by what is stored, not run on an allowance. |
| `cdn` | `edge-lifetime` for each origin. |
| `external-api` | `outside-call` and `outside-repeat` for each service that calls it; `inbound-proof` for each service it calls. |
| `browser` | None. It has no guardrail either. |

| Module | Questions |
| --- | --- |
| `scheduled-task` | `task-run` |
| `rate-limiter` | `limit-and-key`, `limiter-store-away` |
| `cache-reader` | `cache-contract` (asked of the cache), `in-process-lifetime` |
| `id-generator` | `counter-restore` or `node-numbers`, by its strategy |
| `redirect-responder` | `redirect-change` |
| `event-publisher` | With an outbox: `saved-message-delay`. Without: `publish-when-queue-away`. Sending in batches: `batch-hold`. |
| `event-consumer` | `consumer-pace`, `failing-message`, `message-age` (asked of the queue link) |
| `data-access`, `lifecycle-writer` | `database-connections` (asked of the database), `read-promise` |
| `auth-guard` | `withdrawn-sign-in` |
| `external-call` | `breaker-numbers` when its breaker is on; `outside-call` through its link |
| `custom` | `own-logic-waits` (asked once of its service) |
| `multipart-uploads` | `upload-terms` (asked of its service) |
| `event-counter` | `late-event` |
| `index-writer`, `search-query` | `index-source`, `page-size` |
| `webhook-receiver` | `inbound-proof`, where its sender is drawn |
| `browser-session`, `favorites`, the three video modules | None. A session's two times are settings Munkee always holds, and the rest leave nothing open. |

| Link | Questions |
| --- | --- |
| an action into a tile | `way-in-limits` |
| a tile to a tile | None on the link: both ends are built here, so `service-limits` of each end covers it. `retry-layer` where two links in a row retry. |
| a tile to an external | `outside-call`, `outside-repeat` |
| an external to a tile | `inbound-proof` |
| a tile to a queue | `publish-when-queue-away` or `saved-message-delay` |
| a queue to a tile | `consumer-pace`, `failing-message`, `message-age` |
| a tile to a database | `database-connections`, `round-trips`, `read-promise` |
| a tile to a cache | `cache-contract`; `limiter-store-away` or `counter-restore` where the cache holds counts |
| a tile to object storage or a search index | `orphan-objects`, `index-source` |
| a gateway to a tile | `gateway-wait-and-resend` |
| a CDN to its origin | `edge-lifetime` |

## What in the blueprint made matching hard

1. **A module link does not say which slot it fills**, except `"slot": "workload"`. An event
   publisher's link to a database (its outbox) and to a queue (its channel) look the same. The
   script works the slot out as Munkee does (`moduleLinkSlot` in `studio-modules.ts`): the first
   slot, in catalogue order, that accepts the target's kind. That is why `catalogue.json` exists.
2. **Who writes a store is inferred, not stated.** `connections[].access` is `write` on a link
   from the store's owner and `read` on any other, whatever the service does. So the owner of a
   cache "writes" it, and a tile that writes a store it does not own shows as a reader. Version 3
   adds explicit `ownership` rows beside it, and the two can disagree. The rules use `access`
   only, because both versions have it.
3. **Module links and tile links point differently.** A module link always runs from the module.
   The tile link it traces (`to.via`) runs in the real direction, so a consumer's is queue to
   service. Patterns about direction match the tile link and reach the module through `to.via`.
4. **Tiles are in three arrays and their kinds do not line up with them.** An identity provider
   is in `services`, a CDN is in `resources` although it calls services, and an external has no
   `kind` at all. Externals come from two sources, and a `context` one may be linked to the
   `system` end, which is not a tile.
5. **Some references are settings, not links.** A consumer's dead-letter queue is an id inside
   its settings, as are a CDN's origin and a redirect tile's lookup connections.
6. **A setting does not say who chose it.** An absent setting means unspecified, and the text
   then asks for a choice. But when a module is added, Munkee writes initial values into the
   settings (the sample's version 3 shows a concurrency limit and a pool size nobody typed). A
   guardrail quotes whatever the blueprint holds and cannot tell the two apart.
7. **The blueprint says nothing about single operations.** It does not say which calls change
   something or which requests are writes, so several guardrails say "a call that changes
   something" and leave the list to the builder.
8. **There are two versions**, and Munkee answers 422 instead of version 2 for a design with
   modules. The fields the rules read are the same in both. `apply.mjs` recognises the refusal
   and says to ask for version 3.

## What is covered

| Topic | Guardrails |
| --- | --- |
| Several copies of one service running at once | 17 |
| A part stopping and starting | 24 |
| An outside party that is slow, fails or is away | 14 |
| A message delivered twice, late or out of order | 17 |
| A state change that must also send a message | 6 |
| Timers and deadlines | 24 |
| A cache that goes stale | 11 |
| Many requests for one key at the same instant | 9 |
| Overload and bursts | 21 |
| A request sent twice by its caller | 9 |
| Reads that must stay fast while writes are heavy | 7 |

A guardrail can serve more than one topic, so the column adds up to more than 92.
`node apply.mjs --check` prints these counts and how many guardrails can attach to each kind.

### Kinds with no guardrail

| Kind | Why |
| --- | --- |
| `browser` (tile) | The user's own client. It takes no links, so the blueprint says nothing about what it talks to. |
| `video-encoder`, `video-packager`, `video-thumbnailer` (modules) | They belong to one line of business, which a guardrail may not mention. The links of their service still match (a consumer that writes outputs, for one). |

### Custom modules

A custom module is the designer's own logic: Munkee gives it a name, a one-line purpose and an
empty file. The purpose is free text, and a rule that tried to read it would be guessing, so the
guardrails come from what the blueprint does state about it: where it sits and what its slots
are linked to.

| Guardrail | Attaches to |
| --- | --- |
| `own-logic-reaches-only-what-is-drawn` | Every custom module in a tile with code of its own. |
| `later-work-outlives-the-copy` | The same. |
| `record-before-outside-call` | One that calls an external or another tile (its `uses` slot, through an outgoing link of its service), in a service that writes a database. |
| `redelivered-message-same-call` | One that makes such a call, in a service that consumes a queue. |
| `cached-read-never-decides-a-change` | One that reads through a cache reader of its service (its `read` slot). |
| `admitted-before-anything-happens` | One that asks a rate limiter of its service (its `admission` slot). |

The first two are conditional on purpose. Free-form code is where a dependency that nobody drew
and a timer kept in memory get in, and no other piece of the catalogue would show either. The
blueprint cannot say whether a given module does such a thing, so they are printed for every
custom module and bind only where its logic does.

Nothing is added for the rest of what a custom module can be linked to:

- Its `uses` links to a database, cache, queue, object storage or search index. What holds there
  is already attached to its service's link to that tile, whichever module does the work.
- Its `call` slot (a favorites module). The favorites guardrail already says what a caller needs.
- Its `workload` slot (an identity). Every module kind has that slot, and nothing about it is
  particular to own logic.
- A custom module in a `browser` tile. That code runs on the user's device, where copies,
  restarts and drawn links mean something else. `--unmatched` lists such a module.

### Kinds with a guardrail only in some drawings

- `identity` has the guardrail about a ready-made part's allowance. Otherwise it is attached as
  the other end of an auth guard or a browser session, because there is nothing in it to build.
- `gateway` has that guardrail too, the one about a way in when an action enters it, three about
  its link to a service behind it, and the retry rules when its links carry retry settings.
- `external-system` (an external drawn only in the context view) is matched when a service links
  to it. Linked only to the `system` end, it names no caller, and `--unmatched` lists it.
- `notification` gets the provider rule and, when it consumes a queue, the consumer rules.
- `redirect-responder` is matched only when it answers "permanent" or lets the edge keep answers.
- `external-call` is matched through the link it traces. Its breaker rule needs the breaker on.
- `object-store` is matched through its links. One that is drawn but not linked in a matching
  way is listed by `--unmatched`.

### Settings with no guardrail

Left out because the bar excludes deployment, hosting and product choice: `execution`, `host`,
`language`, every `provider` and `engine`, `exposure`, `frontDoor`, `autoscaleOn`, `minReplicas`,
a cache's `topology`, a link's `protocol` and `security`, an external's `category`. The question
about a ready-made part quotes its `engine` and `provider` where the design has them.

Left out because nothing that holds for every system came to mind: a database's `partitionKey`,
a queue's `partitions` (the ordering rule mentions partitions but does not read the number), a
cache's `eviction`, a CDN's `imageResizing` and `cacheRedirects`, object storage `access`, an
upload tile's `tus` transfer, a scheduled task's `keepDailyTotalsMonths`, the rate limiter's
`algorithm`, `key` and `store`, the cache reader's `pattern` and `transport`, and the identifier
strategies other than the counter in a cache and the time-and-node scheme (the general rule
covers them).

## The sample

`sample/blueprint.json` is a design of four services, four stores and one external, with two
flows that share two databases. Names are abstract (Service A, Queue A). It was not typed by
hand: `tools/build-blueprints.mjs` draws it with the commands the Studio sends (`addTile`,
`addModule`, `connectModule` and the rest), projects it with Munkee's `designBlueprintV3` and
parses the result with Munkee's strict `designBlueprintV3Schema`, which refuses any unknown
field. Its `findings` are the ones Munkee reports for any design with no behaviour profile and no
installed templates. There are no structural errors and no design warnings.

| File | What it is |
| --- | --- |
| `sample/blueprint.json` | The sample as blueprint version 3 (what Munkee serves for a design with modules). |
| `sample/blueprint-v2.json` | The same drawing made with the older component commands, as version 2. |
| `sample/guardrails.md` | `node apply.mjs sample/blueprint.json`: 48 guardrails at 74 places. |
| `sample/unmatched.md` | `node apply.mjs sample/blueprint.json --unmatched`: nothing is unmatched. |
| `sample/questions.md` | `node apply.mjs sample/blueprint.json --questions`: 48 open questions, and one answered by settings. |

Both versions get the same guardrails at the same places and the same 48 questions. Three
sentences of the guardrails and a few notes on what "the design already says" differ, where
version 3 carries an initial value that Munkee wrote and version 2 carries none (point 6 above).

`test/wide-blueprint.json` is a second Munkee-built design that exists only so that every
guardrail has somewhere to apply. It is not meant to make sense as a system. Between it and the
sample, all 92 guardrails match and all 52 questions are raised at least once (`outside-route` in
a copy of the wide design whose Worker B calls a second outside party), and `test/run.mjs` checks
that.

## Keeping it right

- After editing `rules.json` or Munkee's `design-questions.json`, run `node apply.mjs --check` and
  `node test/run.mjs`, and Munkee's `pnpm check` (its `design-questions.test.ts` checks the
  questions and situations on their own). The check
  refuses a rule with a number of its own, a product or hosting word, a placeholder the match
  does not bind, a kind that is not in the catalogue, or a catalogue kind that has neither a
  rule nor a reason in `uncovered`. It also refuses a rule that leaves something to be chosen and
  asks no question about it, and a question that no rule asks and that has no match of its own.
- After Munkee's catalogue changes, regenerate the snapshot and the blueprints. Both scripts
  read a Munkee checkout that has its dependencies installed, and write only here. They need
  Node 24 with a flag, because they load Munkee's TypeScript directly:

  ```sh
  node --experimental-transform-types tools/extract-catalogue.mjs <path-to-munkee>
  node --experimental-transform-types tools/build-blueprints.mjs <path-to-munkee>
  node apply.mjs sample/blueprint.json > sample/guardrails.md
  node apply.mjs sample/blueprint.json --unmatched > sample/unmatched.md
  node apply.mjs sample/blueprint.json --questions > sample/questions.md
  ```

  The blueprints here were built that way on 2026-11-28 and have not been rebuilt since. The
  copy of Munkee read for the questions has no dependencies installed, so its code could not be
  run; its kinds, module slots and hosts were compared with `catalogue.json` and are the same.

  `catalogue.json` records the Munkee commit it was read from.
