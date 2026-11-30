# Card payments: the design in words

This page says in words what `diagram.png` draws and what `blueprint.json` holds. The notes and the
answers to Munkee's questions, with every number and mechanism, are in `design-notes.md`; where this
page and a note differ, the note is right.

## The whole

Six kinds of container, 15 at four copies (the limit is 16):

| Compose service | What | Copies | Image |
| --- | --- | --- | --- |
| `front-door` | HAProxy, the one published port `${PORT:-8080}:8080` | 1 | `haproxy:3.0-alpine` |
| `payments-api` | own code: every request that changes something | 1, 2 or 4 | built, Node 24 |
| `lookups-api` | own code: every GET and `/healthz` | 1, 2 or 4 | built, Node 24 |
| `bank-worker` | own code: pays the bank, tells it of blocks, folds shop totals | 1, 2 or 4 | built, Node 24 |
| `ledger` | PostgreSQL primary: where everything is decided and kept | 1 | `postgres:17-alpine` |
| `ledger-replica` | PostgreSQL hot standby of `ledger`: what lookups read | 1 | `postgres:17-alpine` |

There is no broker and no cache. Three ideas carry the brief:

1. **One transaction for each change, in one primary.** Each changing request is one call to a
   stored function. The card's row is locked for that transaction, so a card cannot go over its
   limit however many payments arrive at once, and the row a request leaves (the payment, the card)
   is the memory that gives a repeated request its first answer without counting twice. An answer is
   sent only after the commit is on disk.
2. **No row shared by a busy shop on the deciding path.** A decision locks its card and inserts
   rows. Shop totals are a folded total plus the deltas not yet folded, added up when read, so the
   shop with half of all payments is decided as fast, and shown as fresh, as any other.
3. **What is owed to the bank is written with the change that owes it.** Taking a payment inserts
   its payout, with its `payoutId`, into the table `bank_outbox` in the same transaction; the third
   velocity decline inserts the block notice with its `blockId`. The Bank worker sends each until
   the bank answers 201. Deciding never waits for the bank.

Lookups have their own service, their own database (the replica) and their own places in the front
door, so however many there are, decisions keep their speed.

## The parts

### User and the action "Call the service"

Munkee's one actor stands for every caller: shops, anyone who looks something up, and the tester.
The one action, in the upload lane, enters the Front door. Reads and writes both come in here.

### Front door (Gateway)

- **Settings:** Gateway product `HAProxy` (typed), Routing `Path prefix`, Execution `Docker`,
  Exposure `Public`, Minimum replicas 1, Maximum replicas 1, Concurrency limit 4096 (HAProxy's
  global `maxconn`). Request timeout is left unset because it differs by link (see the links).
- **Holds:** nothing. One mounted `haproxy.cfg`.
- **Does:** sends `GET /healthz` to backend `be_health`, every other GET to `be_lookups`, everything
  else to `be_payments`. Finds copies through Docker's DNS (`server-template … 4 … resolvers`).
  Lets at most 64 requests at once reach each copy; one more waits at most 100 ms and is then
  refused with 503. Checks `GET /ready` on every copy each 500 ms and drops a copy after 2 misses.
  Sends a request to another copy only when it could not connect to the first.

### Payments API (Service)

- **Settings:** Language TypeScript, Execution Docker, Exposure Internal, Minimum replicas 1,
  Maximum replicas 4, Request timeout 250 ms, Concurrency limit 64.
- **Holds:** nothing between requests but its pool and the list of decisions waiting for a batch.
- **Does:** `PUT /cards/{id}`, `PUT /payments/{id}`, `POST /payments/{id}/undo`,
  `POST /payments/{id}/take`, and `GET /ready`. Each is one call to a function in the Ledger's
  primary. Decisions share calls: whatever is waiting, up to 64, goes as one `decide_batch` call,
  with at most 2 such calls in flight for a copy and no timer. Answers 503 after 250 ms, at 64
  requests in hand, or when the primary is away.
- **Modules:**
  - *Payment rules* (Custom): the request handlers; they parse, call and map the result to a status.
  - *Ledger writes* (Data access): Pool size 6, Read routing Primary, Statement timeout 200 ms.
  - *Outbox writer* (Event publisher): Transactional outbox Enabled. No sending code: the "message"
    is the row that `take_payment` and `decide_batch` insert into `bank_outbox`.

### Lookups API (Service)

- **Settings:** Language TypeScript, Execution Docker, Exposure Internal, Minimum replicas 1,
  Maximum replicas 4, Request timeout 150 ms, Concurrency limit 64.
- **Holds:** in memory only: 40 samples of the primary's log position, a 1,000 ms cache of shop
  answers, and the health verdict.
- **Does:** `GET /cards/{id}`, `GET /payments/{id}`, `GET /shops/{id}`, `GET /healthz`, `GET /ready`.
  Reads the replica while it is at most 1,000 ms behind; otherwise the primary through 2
  connections for a copy; when the primary is away, the replica whatever its age; 503 when neither
  answers or the fallback is full.
- **Modules:**
  - *Lookup routes* (Custom): the three reads, each one statement on a published view
    (`card_lookup`, `payment_lookup`, `shop_lookup`).
  - *Ledger reads* (Data access): Pool size 8, Read routing Replica, Statement timeout 100 ms; and
    a second pool of 2 connections to the primary.
  - *Health check* (Custom): each second asks Docker's DNS for every copy of `payments-api`,
    `lookups-api` and `bank-worker` and calls `GET /ready` on each; `/healthz` is 200 only when
    every copy listed answered ready, both PostgreSQL containers are up and the replica is fresh.

### Bank worker (Worker)

- **Settings:** Language TypeScript, Execution Docker, Concurrency 32, Minimum replicas 1,
  Maximum replicas 4.
- **Holds:** nothing; a row it has claimed is leased to it for 15 s in the Ledger.
- **Does:** claims due rows of `bank_outbox`, posts each to the bank, records each 201 (which marks
  the payment paid and adds to the shop's paid total), makes the others due again in 1 to 5 s; and
  folds shop deltas into shop totals every 500 ms. It is the only part with `BANK_URL` and
  `extra_hosts`. Listens on port 3000 only for `GET /ready`.
- **Modules:**
  - *Outbox reader* (Event consumer): Concurrency 32, Batch size 32. The claim, complete and retry
    loop.
  - *Bank call* (External call): Circuit breaker Enabled: opens after 5 failures in a row, one
    trial call a second, closed by the first 201. One call may take 5,000 ms.
  - *Shop totals fold* (Custom): `fold_shop_deltas(10000)` every 500 ms, one copy at a time by an
    advisory lock.

### Ledger (Database)

- **Settings:** Engine PostgreSQL, Provider Self-hosted, Read replicas 1.
- **Holds:** tables `cards`, `payments`, `shop_totals`, `shop_deltas`, `bank_outbox`; views
  `card_lookup`, `payment_lookup`, `shop_lookup`; functions `put_card`, `decide_batch`,
  `undo_payment`, `take_payment`, `claim_bank_tasks`, `complete_bank_tasks`, `retry_bank_task`,
  `fold_shop_deltas`. The Ledger's note gives every column and every step of every function,
  including the order of the decline rules.
- **Does:** every decision and change, each in one transaction with `synchronous_commit = on`. The
  primary streams to one hot standby through a replication slot.
- **Access declared in the design** (`ownership.grants` in the blueprint): Payments API writes
  `cards`, `payments`, and inserts into `bank_outbox` and `shop_deltas`; Bank worker reads and
  deletes `bank_outbox`, sets payments to paid, and writes `shop_deltas` and `shop_totals`;
  Lookups API reads the three views only.

### Bank outbox (Queue)

- **Settings:** Mode Work queue, Provider `Table in Ledger` (typed).
- **Holds:** one row for each payout and each block notice still owed; its key is the `payoutId` or
  `blockId` the bank will see.
- **Does:** nothing by itself. It is the table `bank_outbox`, not a container.

### Bank (External API)

- **Settings:** Category Generic, Provider External.
- The outside party at `BANK_URL`: `POST /payouts` and `POST /blocks`, 201 means done, the same id
  again is safe.

## The links

| Link | Drawn as | What passes along it |
| --- | --- | --- |
| Call the service → Front door | entry | every request of `ROUTES.md`, HTTP with JSON, on the one published port |
| Front door → Payments API | sync, "PUT and POST: every change" | `PUT /cards`, `PUT /payments`, undo, take; least-connections; 64 at once for a copy, 100 ms wait for a place, 300 ms for the answer |
| Front door → Lookups API | sync, "GET: lookups and /healthz" | the three GETs and `/healthz`; 64 at once for a copy (8 for `/healthz`), 100 ms wait, 200 ms for the answer |
| Payments API → Ledger | sync, write, "One call for each change (primary)" | `put_card`, `decide_batch`, `undo_payment`, `take_payment`; 6 connections for a copy |
| Payments API → Bank outbox | async, "Owes a payout or a block notice" | not a network call: a row inserted in the same transaction as the change |
| Lookups API → Ledger | sync, read, "Reads the replica" | single-row reads of the three views on the replica (8 connections), log-position samples and fallback reads on the primary (2 connections) |
| Bank outbox → Bank worker | async, "Claims what is due" | not a network call: `claim_bank_tasks`, up to 32 rows in hand for a copy, 15 s lease |
| Bank worker → Ledger | sync, write, "Marks paid, folds shop totals" | `claim_bank_tasks`, `complete_bank_tasks`, `retry_bank_task`, `fold_shop_deltas`; 4 connections for a copy |
| Bank worker → Bank | sync, "POST payouts and blocks" | `POST {BANK_URL}/payouts` and `/blocks`, 32 at once for a copy, 5,000 ms for a call, the same id until 201 |

Module links (the thin lines inside the Detailed view) repeat these: Payment rules, Ledger writes,
Lookup routes, Ledger reads, Outbox reader (state) and Shop totals fold use the Ledger; Outbox
writer has the Bank outbox as its channel and the Ledger as its outbox; Outbox reader has the Bank
outbox as its channel; Bank call has the Bank as its target.

## Munkee's questions

Munkee asks 25 questions about this design; all 25 are answered in the design, none is open and
none is marked as not applying. They and their answers are in `design-notes.md`, each under the
piece it is about.

## What Munkee could not show

- **The replica is a setting, not a tile.** The diagram draws one Ledger. The second PostgreSQL
  container exists because of "Read replicas: 1" on that tile, and which reads go to it is said by
  "Read routing: Replica" on *Ledger reads*, by the link's label and by notes. The fallback of
  lookups to the primary cannot be drawn as a line of its own.
- **Bank outbox is drawn as a queue but is a table.** The catalogue has no way to draw a queue that
  lives inside a database. Its typed provider and its note say so. Do not make a container or a
  broker for it; the blueprint lists it under `resources` as a queue all the same.
- **One entry for reads and writes.** A tile may have one entry in one lane, so there is one action
  and no separate "look up" lane. Which requests go where is on the two links out of the Front door.
- **Limits that belong to a link.** The catalogue refuses settings on links (time limits, retries),
  so the Front door's waits (300 ms and 200 ms), the places for each copy, the wait for a place and
  the rule for resending are in the notes and answers. The Front door's own Request timeout is left
  unset because one number would be wrong for one of its links.
- **The health probes.** Health check calls `GET /ready` on every copy of all three own parts.
  Those calls are not drawn: the catalogue has no link from a service to a worker, and a line from
  Lookups API to Payments API would read as request traffic.
- **Tables, views and functions.** Munkee has no schema editor. The schema and each function's steps
  are in the Ledger's note; which part may touch which table is in `ownership.grants`.
- **"Front door: Required" on the two services** is the catalogue's default for a service behind a
  gateway, and its help speaks of a signed stamp. No stamp is meant here: the services are simply
  not published and are reached only through the Front door.
- **The fold is a Custom module, not a Scheduled task.** The catalogue's Scheduled task counts in
  whole seconds and needs "Runnable processes", which would have limited the queue's provider to
  RabbitMQ or Pub/Sub. The 500 ms interval and the one-copy rule are in the module's note.
- **Generator leftovers in the blueprint.** `findings`, `generationFindings`,
  `unresolvedRequirements`, `readiness`, `templateAvailability` and each module's status "stub" come
  from the code generator Munkee no longer has ("No exact behavior profile is selected", "Declared
  template only"). They say nothing about this design. "Stub" means only: you write it.
- **Nothing here was measured.** Every load figure is reckoned for half a core and 1 GB. The one to
  check first is how many decisions a second `decide_batch` carries on the primary.
- **Compose facts** (service names, the inside ports 8080 and 3000, volumes, `depends_on`,
  `stop_grace_period`, no restart policy, `extra_hosts` on the Bank worker only) have no place on
  a tile; they are in the design's note.
