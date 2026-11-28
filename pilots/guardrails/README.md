# Guardrails for Munkee designs

A Munkee design says which pieces exist and how they are linked. It does not say what must
happen when a message arrives twice, a copy stops halfway or an outside party goes quiet. These
guardrails are that missing part, as text. Each one holds for any system drawn with Munkee's
catalogue, attaches to a kind of piece or to a pattern of pieces, and can be picked out for a
design by a script, so the right ones are handed to whoever writes the build plan and the code.

| File | What it is |
| --- | --- |
| `rules.json` | The 82 guardrails, the named sets of kinds they use, and the kinds left without one. |
| `apply.mjs` | Picks the guardrails for one blueprint. Needs only Node and the two JSON files beside it. |
| `catalogue.json` | A snapshot of Munkee's kinds and module slots, read from Munkee's code by `tools/extract-catalogue.mjs`. |
| `sample/` | A small blueprint in the real format (versions 3 and 2 of the same drawing) and the output for it. |
| `test/` | `run.mjs` checks the rules and the script against blueprints that Munkee's own code produced. |
| `tools/` | The two scripts that read the Munkee repository. Nothing else here needs it. |

## Use

```sh
node apply.mjs <blueprint.json>               # the guardrails for that design, as Markdown
node apply.mjs <blueprint.json> --unmatched   # the kinds in the design that no guardrail matched
node apply.mjs --check                        # checks rules.json against itself and the catalogue
node test/run.mjs                             # ten checks on Munkee-built blueprints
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

`apply.mjs` reads the blueprint into seven collections. A field whose name starts with `$` is
worked out by the script. Every other field is the blueprint's own, by its own name.

| `from` | Blueprint source | Worked-out fields |
| --- | --- | --- |
| `services` | `services[]` | `$type` `"service"`, `$kind`, `$lanes` |
| `resources` | `resources[]` | `$type` `"resource"`, `$kind`, `$lanes` |
| `externals` | `externals[]` | `$type` `"external"`, `$kind` (`external-api` for `source: "element"`, `external-system` for `source: "context"`), `$lanes` |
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
| `{ "in": ["a", "b"] }` or `{ "in": "@requestTiles" }` | is one of them (`@name` is a set under `sets` in `rules.json`) |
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
| Several copies of one service running at once | 16 |
| A part stopping and starting | 23 |
| An outside party that is slow, fails or is away | 13 |
| A message delivered twice, late or out of order | 15 |
| A state change that must also send a message | 6 |
| Timers and deadlines | 20 |
| A cache that goes stale | 11 |
| Many requests for one key at the same instant | 9 |
| Overload and bursts | 15 |
| A request sent twice by its caller | 9 |
| Reads that must stay fast while writes are heavy | 6 |

A guardrail can serve more than one topic, so the column adds up to more than 82.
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

- `identity` has none of its own, because it is a bought product and there is nothing to build.
  It is attached as the other end of an auth guard or a browser session.
- `gateway` has three, all about its link to a service behind it, and the retry rules when its
  links carry retry settings. Its routing and product settings have none.
- `external-system` (an external drawn only in the context view) is matched when a service links
  to it. Linked only to the `system` end, it names no caller, and `--unmatched` lists it.
- `notification` gets the provider rule and, when it consumes a queue, the consumer rules.
- `redirect-responder` is matched only when it answers "permanent" or lets the edge keep answers.
- `external-call` is matched through the link it traces. Its breaker rule needs the breaker on.
- `queue`, `object-store` and `search` are matched through their links. One that is drawn but
  not linked in a matching way is listed by `--unmatched`.

### Settings with no guardrail

Left out because the bar excludes deployment, hosting and product choice: `execution`, `host`,
`language`, every `provider` and `engine`, `exposure`, `frontDoor`, `autoscaleOn`, `minReplicas`,
a cache's `topology`, a link's `protocol` and `security`, an external's `category`.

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
| `sample/guardrails.md` | `node apply.mjs sample/blueprint.json`: 39 guardrails at 56 places. |
| `sample/unmatched.md` | `node apply.mjs sample/blueprint.json --unmatched`: nothing is unmatched. |

Both versions get the same guardrails at the same places. Three sentences differ, where version 3
carries an initial value that Munkee wrote and version 2 carries none (point 6 above).

`test/wide-blueprint.json` is a second Munkee-built design that exists only so that every
guardrail has somewhere to apply. It is not meant to make sense as a system. Between it and the
sample, all 82 guardrails match at least once, and `test/run.mjs` checks that.

## Keeping it right

- After editing `rules.json`, run `node apply.mjs --check` and `node test/run.mjs`. The check
  refuses a rule with a number of its own, a product or hosting word, a placeholder the match
  does not bind, a kind that is not in the catalogue, or a catalogue kind that has neither a
  rule nor a reason in `uncovered`.
- After Munkee's catalogue changes, regenerate the snapshot and the blueprints. Both scripts
  read the Munkee repository and write only here. They need Node 24 with a flag, because they
  load Munkee's TypeScript directly:

  ```sh
  node --experimental-transform-types tools/extract-catalogue.mjs ../../munkee
  node --experimental-transform-types tools/build-blueprints.mjs ../../munkee
  node apply.mjs sample/blueprint.json > sample/guardrails.md
  node apply.mjs sample/blueprint.json --unmatched > sample/unmatched.md
  ```

  `catalogue.json` records the Munkee commit it was read from.
