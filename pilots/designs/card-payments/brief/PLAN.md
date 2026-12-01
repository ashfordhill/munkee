# Card payments service: architecture and build plan

Read `BRIEF.md`, `ROUTES.md` and `GROUND_RULES.md` first; this plan says how to meet them, not
what they say. Choices made where those pages are silent are listed in `decisions.md`. A builder who
has to decide something this plan does not settle adds a line to `decisions.md` in the same form,
with `SLICE <n>` in place of `PLAN`.

---

## 1. The idea in one paragraph

All truth lives in **one Redis ("core")** that writes every change to its append-only file and
fsyncs it before it answers. Every request that changes something is **one Lua script on core**,
so it runs alone and completely: two payments on one card can never interleave, a shop's
totals change in the same step as the payment that moves them, and work owed to the bank is
written in that same step too. Stateless **deciders** turn HTTP requests into those scripts.
Lookups never touch core: a **replica** Redis copies core continuously, and stateless
**readers** answer every `GET` from it. **Couriers** take the work owed to the bank from an
outbox stream in core and keep sending it until the bank answers `201`, then settle it in core in
one more script. An **HAProxy** front door sends `GET`s to readers and everything else to
deciders.

```
                 caller
                   │  :${PORT:-8080}
            ┌──────▼──────┐
            │   gateway   │  HAProxy (published image), 1 copy
            └──┬───────┬──┘
   GET /cards, │       │ PUT /cards, PUT /payments,
   /payments,  │       │ POST undo/take, GET /healthz
   /shops      │       │
       ┌───────▼─┐   ┌─▼────────┐        ┌──────────┐   POST /payouts, /blocks
       │ reader  │   │ decider  │        │ courier  │──────────────────────────► bank (BANK_URL)
       │ 1–4     │   │ 1–4      │        │ 1–4      │
       └───┬─────┘   └──┬───────┘        └──┬───────┘
           │ reads      │ Lua scripts       │ outbox stream (consumer group) + settle scripts
       ┌───▼─────┐   ┌──▼────────────────────▼──┐
       │ replica │◄──│          core            │  Redis (published image), AOF fsync always
       │ Redis   │   │  Redis, volume core-data │
       └─────────┘   └──────────────────────────┘
        async replication
```

## 2. The parts

Six services in `compose.yaml`. Three are ready-made images (one copy each, always); three are our
own code (one TypeScript package, one image built three times, role chosen by `ROLE`). At four
copies of our own parts this is 3 + 3×4 = **15 containers** (limit 16).

| Service | Image | Copies | Does | Keeps |
|---|---|---|---|---|
| `gateway` | `haproxy:3.0-alpine` | 1 | The only published port, `${PORT:-8080}:8080`. Routes by method/path, finds copies through Docker DNS, health-checks them, caps load per copy, turns every failure into `503`. | Nothing. |
| `core` | `redis:7.4-alpine` | 1 | The single source of truth. Runs all changing scripts, holds the outbox stream. | Everything, in memory, with AOF on named volume `core-data` (`/data`). |
| `replica` | `redis:7.4-alpine` | 1 | Read-only copy of core for lookups. | Nothing on disk; full-resyncs from core whenever it or core restarts. |
| `decider` | own, `ROLE=decider` | 1–4 | `PUT /cards`, `PUT /payments/{id}`, `POST …/undo`, `POST …/take`, `GET /healthz` (deep), `GET /livez` (shallow). | Nothing. |
| `reader` | own, `ROLE=reader` | 1–4 | `GET /cards/{id}`, `GET /payments/{id}`, `GET /shops/{id}`, `GET /healthz` (replica linked), `GET /livez`. | Nothing. |
| `courier` | own, `ROLE=courier` | 1–4 | Delivers payouts and block notices to the bank, settles them in core, writes a heartbeat. No HTTP routes of its own. | Nothing (its in-progress work is the stream's pending list in core). |

### 2.1 How the parts talk

- caller → gateway: HTTP/1.1 on port 8080 inside, published as `${PORT:-8080}`.
- gateway → decider / reader: HTTP on port 3000, keep-alive connections, addresses from Docker DNS
  (`decider`, `reader` resolve to every running copy).
- decider → core: Redis protocol (`redis://core:6379`), `EVALSHA` of the scripts in §4.
- decider → reader: `GET http://reader:3000/healthz`, only while answering `/healthz`.
- reader → replica: Redis protocol (`redis://replica:6379`), plain `HGETALL`/`HMGET`/`INFO`.
- replica → core: Redis replication (`--replicaof core 6379`).
- courier → core: Redis protocol: `XREADGROUP`, `XAUTOCLAIM`, settle scripts, heartbeat `SET`.
- courier → bank: `POST ${BANK_URL}/payouts` and `POST ${BANK_URL}/blocks`. Only the courier
  needs `BANK_URL` and `extra_hosts: ["host.docker.internal:host-gateway"]`.

Nothing else talks to anything. No part keeps state in its own process that would be lost when
it stops: losing a decider, reader or courier loses only requests in flight, which callers resend.

## 3. What core keeps

All keys live in core (and so, a moment later, in the replica). Values in hashes are strings.

| Key | Type | Fields / content |
|---|---|---|
| `card:{cardId}` | hash | `limit`, `available`, `blocked` (`0`/`1`), `vdec` (velocity declines so far), `blockId` (set when blocked), `blockTold` (`1` once the bank answered 201) |
| `vel:{cardId}` | sorted set | member `paymentId`, score `at`, one per **approved** payment (never removed on undo). Entries with `at` more than one hour below the `at` being decided are pruned. |
| `pay:{paymentId}` | hash | `decision` (`approved`/`declined`), `reason` (`''` for none, else the reason), `state` (`approved`/`declined`/`undone`/`taken`/`paid`), `cardId`, `shopId`, `amount`, `at`, `payoutId` (set at first take) |
| `shop:{shopId}` | hash | `approved`, `paid` (cents; missing = 0) |
| `outbox` | stream | entries `kind=payout id=<payoutId> paymentId shopId amount` or `kind=block id=<blockId> cardId`; consumer group `couriers` |
| `courier:alive` | string | heartbeat, `SET … PX 10000` every 2 s by every courier |

Nothing expires. Core runs with `maxmemory 800mb` and `noeviction`; if it ever fills, writes fail
and the service answers `503` rather than forget anything. (At usual traffic a payment is a few
hundred bytes; an hour of traffic is well under 200 MB.)

Core command line:
`redis-server --appendonly yes --appendfsync always --save "" --aof-use-rdb-preamble yes --maxmemory 800mb --maxmemory-policy noeviction`
with volume `core-data:/data`. `appendfsync always` means a reply is only sent after the change is on
disk, so anything a caller was told happened survives core being stopped dead. Core loads its AOF on
start; the replica resyncs from it.

Replica command line:
`redis-server --replicaof core 6379 --replica-read-only yes --save "" --appendonly no`
(`replica-serve-stale-data` stays at its default `yes`, so lookups keep working while core is down).

## 4. The scripts on core (the whole of the business logic)

Each script runs atomically on core. They live in our package and are registered with the Redis
client (ioredis `defineCommand`, which uses `EVALSHA` and falls back to `EVAL` after core restarts
with an empty script cache). Scripts may build `card:`/`shop:` keys from fields they read (fine on a
single, non-cluster Redis).

**Numbers:** compute anything derived from `at` or amounts **in TypeScript** and pass it as a
decimal string (`at`, `at − 60000`, `at − 3600000`, `-amount`). Lua's `tostring` can print large
numbers in exponent form, which Redis will not accept as a score bound. Inside scripts use
`tonumber` only for comparisons. Amounts and `at` are well inside 2^53.

### `createCard(card; limit)`
- If `card:{id}` exists → return 200 (nothing changes, even if the limit differs).
- Else `HSET limit L available L blocked 0 vdec 0` → return 201.

### `decide(pay, card, vel, shop, outbox; paymentId, cardId, shopId, amount, at, windowStart, pruneBelow, blockId)`
`blockId` is a fresh UUID the decider makes for every request; it is used only if this decision
blocks the card.
1. If `pay` exists → return its stored `decision`, `reason`. (Same paymentId, same answer, counted once.)
2. If `card` does not exist → store a declined payment with reason `unknown_card`, state `declined`.
3. If `card.blocked == 1` → declined `blocked`.
4. `n = ZCOUNT vel (windowStart +inf` (strictly later than `at − 60000`, no upper bound, undone ones
   included). If `n >= 5` → `HINCRBY card vdec 1`; if it is now 3, `HSET card blocked 1 blockId <blockId>`
   and `XADD outbox * kind block id <blockId> cardId <cardId>`. Declined `velocity`.
5. If `amount > available` → declined `insufficient_funds`.
6. Approve: `HINCRBY card available -amount`, `ZADD vel at paymentId`,
   `ZREMRANGEBYSCORE vel -inf (pruneBelow`, `HINCRBY shop approved amount`, store the payment as
   `approved`, state `approved`.

Every declined payment is stored too (with `cardId`, `shopId`, `amount`, `at`), so a repeat gets the
same answer and `GET /payments/{id}` shows it. Declines never touch shop totals.

### `undo(pay)`
- missing → 404; `approved` → state `undone`, `HINCRBY card:{cardId} available +amount`,
  `HINCRBY shop:{shopId} approved -amount` → 200; `undone` → 200, nothing changes;
  `declined`, `taken`, `paid` → 409.

### `take(pay, outbox; payoutId)`
`payoutId` is a fresh UUID from the decider; used only on the first successful take.
- missing → 404; `approved` → state `taken`, `HSET payoutId`, `XADD outbox * kind payout id <payoutId>
  paymentId shopId amount` → 202; `taken` or `paid` → 202, nothing changes; `declined`, `undone` → 409.

Because undo and take are both single scripts on one payment, when they cross exactly one wins and
the other sees the new state and answers 409.

### `settlePayout(pay, outbox; entryId)` (courier, after the bank said 201)
- If state is `taken` → state `paid`, `HINCRBY shop:{shopId} paid +amount`.
- Always `XACK outbox couriers entryId` and `XDEL outbox entryId`. Idempotent: a second run changes
  nothing, so the shop is credited once per payment.

### `settleBlock(card, outbox; entryId)`
- `HSET card blockTold 1`, `XACK`, `XDEL`.

## 5. Each route

All bodies JSON, `content-type: application/json`. Any error reaching core, or core not answering
within 1 s, is answered `503` (never 500): the caller resends, and every route is safe to resend.

| Route | Part | Does |
|---|---|---|
| `PUT /cards/{cardId}` | decider | `createCard` → 201 or 200, empty JSON body `{}`. |
| `GET /cards/{cardId}` | reader | `HGETALL card:{id}` on replica → 404 if empty, else `{"limit","available","blocked": blocked=="1"}` as numbers/bool. |
| `PUT /payments/{paymentId}` | decider | `decide` → 200 `{"decision","reason": reason or null}`. |
| `POST /payments/{id}/undo` | decider | `undo` → 200 / 409 / 404, body `{}`. |
| `POST /payments/{id}/take` | decider | `take` → 202 / 409 / 404, body `{}`. |
| `GET /payments/{paymentId}` | reader | `HGETALL pay:{id}` on replica → 404 if empty, else `{"decision","reason","state"}`. |
| `GET /shops/{shopId}` | reader | `HMGET shop:{id} approved paid` on replica → `{"approved": n or 0, "paid": n or 0}`. |
| `GET /healthz` | decider | Deep check (§7). 200 `{}` or 503. |

Staleness: replica lag is milliseconds, inside the 2 s (cards, payments) and 5 s (shops) allowed.
The busy shop is one hash incremented by a single-threaded store: no locks, no queue, and it is
read as freshly as any other key.

## 6. Paying the bank (courier)

- On start: `XGROUP CREATE outbox couriers 0 MKSTREAM` (ignore `BUSYGROUP`). Consumer name is
  `<hostname>-<pid>-<random>`, new on every start.
- Heartbeat: `SET courier:alive 1 PX 10000` every 2 s once connected and the group exists.
- **New work:** a dedicated Redis connection loops `XREADGROUP GROUP couriers <me> COUNT <free slots>
  BLOCK 1000 STREAMS outbox >`. (Blocking reads need their own connection; its command timeout must be
  longer than the block.)
- **Retries and crashed couriers' work:** every 1 s, `XAUTOCLAIM outbox couriers <me> 5000 <cursor>
  COUNT <free slots>`, looping the cursor until `0-0` or no free slots. Anything not settled 5 s after
  it was last handed out is picked up again, by whichever courier gets there, including work of a
  courier that died. Skip ids already in flight in this process; drop ids `XAUTOCLAIM` reports as
  deleted.
- **One send:** `POST ${BANK_URL}/payouts` `{"payoutId","paymentId","shopId","amount"}` or
  `POST ${BANK_URL}/blocks` `{"blockId","cardId"}` with a **3 s** timeout (shorter than the 5 s
  reclaim, so one courier's slow call is over before another picks the entry up). `201` → run
  `settlePayout`/`settleBlock`. Anything else, an error, or a timeout → do nothing; the entry stays
  pending and is reclaimed within ~5 s. A settle that fails (core away) is also simply retried by
  reclaim; the resend carries the same id, which the bank treats as safe.
- Up to **256** bank calls in flight per courier copy (keep-alive agent with that many connections).
  No give-up: an entry is retried every ~5 s until the bank answers 201.
- Timing: taken → `paid` in well under 10 s while the bank answers at once (new entries are read
  immediately); after the bank recovers, the whole backlog is reclaimed within ~5 s and drained at
  hundreds per second, well inside 60 s.
- Exactly once: the payoutId is fixed at the first take, the blockId at the moment of blocking, both in
  the same atomic step that queued the work, so every resend uses the same id. Shop `paid` rises only in
  `settlePayout` and only on the `taken → paid` step.

## 7. Health, readiness, overload, failure

### Health
- `GET /livez` on decider and reader: 200 whenever the process is serving HTTP. Used only by the
  gateway's health checks, so a missing replica or courier never takes every decider out.
- Reader `GET /healthz`: 200 when the replica answers `PING` and `INFO replication` shows
  `master_link_status:up` (and it is not loading).
- Decider `GET /healthz` (the public route): 200 only when **all** hold: core answers `PING` and is not
  loading; `GET http://reader:3000/healthz` is 200 within 500 ms; `courier:alive` exists in core;
  this decider's own core connection is ready. Cache the result for 1 s. The bank is not checked: it is
  an outside party, not a part.

### Gateway (HAProxy) essentials
- Config file in the repo (e.g. `gateway/haproxy.cfg`) mounted read-only into the published image.
- `resolvers docker` with `nameserver dns 127.0.0.11:53`, `hold valid 1s`.
- Backends `deciders` and `readers`, each `server-template s 8 <service>:3000 check resolvers docker
  init-addr none resolve-prefer ipv4 maxconn 256`, `option httpchk GET /livez`, `inter 1s fall 2 rise 1`.
- Routing: `GET /healthz` → deciders; other `GET`/`HEAD` → readers; everything else → deciders.
- `timeout connect 200ms`, `timeout queue 1s`, `timeout server 5s`, `timeout client 30s`,
  `option http-buffer-request`, `retries 2`, `option redispatch 1`, `retry-on conn-failure` (only:
  retrying a request a copy may already have done could turn a `201` into a `200`).
- `errorfile` for 500, 502, 503 and 504 all containing a `503` response, so a caller only ever sees
  the success answers, 404/409 from our code, or 503.
- Node servers set `keepAliveTimeout` 65 s and `headersTimeout` 66 s so HAProxy never reuses a
  connection Node is closing.

### Overload and bursts
No queue inside our processes. Each copy accepts at most 256 concurrent requests from the gateway;
beyond that the gateway queues for at most 1 s, then answers 503. Callers resend; idempotency makes
resends harmless. After a burst there is no backlog to drain beyond that 1 s queue.

### When a part stops dead (30 s, disk kept)
| Stopped | Meanwhile | After it starts |
|---|---|---|
| gateway | Nothing answers (it is restarted at once). | Stateless; DNS finds copies within 1–2 s. |
| core | Changes and `/healthz` answer 503; lookups keep answering from the replica; couriers keep retrying. | Loads AOF (seconds), replica full-resyncs (readers 503 during the few seconds the replica loads), scripts reload on first `NOSCRIPT`, couriers reclaim pending work. |
| replica | Lookups 503; decisions unaffected. | Full resync from core in seconds. |
| one decider / reader copy | Others take its traffic after ≤2 s of failed checks; with one copy, that route answers 503. In-flight requests get 503 and are resent. | Joins again via DNS + health check. |
| one courier copy | Others reclaim its pending entries after 5 s; with one copy, payouts wait. `/healthz` may go non-200 after 10 s with one copy. | New consumer, reclaims everything pending. |

Known, accepted gap: if core stops within milliseconds of answering a change, the replica may not
yet have it; lookups miss that change until core is back. Decisions are never affected.

## 8. Code and repository layout

```
compose.yaml
gateway/haproxy.cfg, gateway/503.http
app/  package.json, package-lock.json, tsconfig.json, Dockerfile
      src/main.ts          picks the role from ROLE
      src/shared/          redis connections, the Lua scripts, small HTTP helpers, config from env
      src/decider/ src/reader/ src/courier/
checks/                    host-side TypeScript checks run with `node checks/<name>.ts`, no dependencies
```

- **TypeScript on Node 24, no compile step at run time:** Node 24 runs `.ts` directly by stripping types.
  Use only erasable syntax (`"erasableSyntaxOnly": true`, no enums/namespaces/parameter properties),
  import with `.ts` extensions (`"allowImportingTsExtensions": true`, `"noEmit": true`,
  `"module": "nodenext"`). The Dockerfile (`node:24-alpine`) runs `npm ci`, then `npx tsc` as a type
  check that fails the build on errors, then `CMD ["node", "src/main.ts"]`.
- Libraries: `ioredis` (Redis) and `node:http` (servers); global `fetch` with an `undici` `Agent`
  for the courier's bank calls. Nothing else is needed.
- Redis clients: `enableOfflineQueue: false` and `commandTimeout: 1000` for request-path clients (fail
  fast to 503 when core is away), retry connecting forever, never exit on a Redis error.
- `NODE_OPTIONS=--max-old-space-size=600`.
- Environment: `ROLE`, `PORT=3000`, `CORE_URL=redis://core:6379`, `REPLICA_URL=redis://replica:6379`,
  `READER_URL=http://reader:3000`, `BANK_URL` (courier only, `${BANK_URL:-http://host.docker.internal:9000}`).
- `compose.yaml`: no `container_name`; only `gateway` has `ports`; each own service has `build: ./app`
  and its `ROLE`; every service has `deploy.resources.limits` of `cpus: "0.5"`, `memory: 1g`; `courier`
  has `extra_hosts: ["host.docker.internal:host-gateway"]`; `core` has a `redis-cli ping` healthcheck;
  `restart: unless-stopped` is not relied on (the tester restarts containers itself).
- Copies are set with `docker compose up -d --build --scale decider=N --scale reader=N --scale courier=N`.

### Capacity (half a core each)
Usual: 100 payments/s + 1,000 lookups/s; burst: 1,000 payments/s for 20 s. Core spends tens of
microseconds per script plus one fsync per event-loop turn (group commit), far below its half core
even in a burst. One decider or reader copy handles well over a thousand simple requests a second;
HAProxy handles several thousand. Lookups and decisions share only the gateway, and lookups are
capped per reader copy, so a lookup flood is refused before it slows decisions.

---

## 9. The build, in five slices

Each slice is built by a fresh agent, in order, from this directory. Before starting, read this
plan, `decisions.md`, the three brief pages, and the code earlier slices left. Never break a check an
earlier slice added; run all earlier checks before finishing. Local bank:
`node practice/outside.mjs 9000 &` (it answers 201 at once; `GET http://localhost:9000/seen` lists
what it received, `DELETE /seen` clears it). Start the service with
`BANK_URL=http://host.docker.internal:9000 docker compose up -d --build`. Checks take the service
address from `BASE_URL` (default `http://localhost:8080`) and the bank's from `BANK_SEEN_URL`
(default `http://localhost:9000`).

### Slice 1: Foundation and cards
**Builds:** `compose.yaml` with all six services; the HAProxy config exactly as §7; core and replica
as §3; the `app` package with the role switch, shared Redis clients and script loading, config from
env, the HTTP helpers (JSON in/out, 404 for unknown routes, every unexpected error → 503).
Decider: `PUT /cards/{id}` via `createCard`, `/livez`, deep `/healthz`. Reader: `GET /cards/{id}`,
`/livez`, `/healthz`. Courier: connects, creates the `couriers` group, writes the heartbeat (no
sending yet).

**Must work at the end:** `docker compose up -d --build` gives `/healthz` 200 once all parts are up
and 503 before; `PUT /cards` answers 201 then 200; `GET /cards` shows limit, available = limit,
blocked false, and 404 for an unknown card; the same at `--scale decider=4 --scale reader=4
--scale courier=4`; only the gateway publishes a port.

**Check:** write `checks/cards.ts` (creates random-UUID cards, checks 201/200, polls `GET` until it
shows the card within 2 s, checks 404 for an unknown one). Run it at one and at four copies. Also:
`docker compose ps` shows one published port; `docker compose stop courier` makes `/healthz` 503
within ~10 s and `docker compose start courier` brings it back to 200; same for `replica` and `core`.

### Slice 2: Payment decisions and lookups
**Builds:** `decide` (§4) and `PUT /payments/{id}`; reader's `GET /payments/{id}` and
`GET /shops/{id}`. Block notices are queued in the outbox here but not yet sent.

**Must work at the end:** every rule of `ROUTES.md` in order (unknown_card, blocked, velocity,
insufficient_funds, approved); available falls by approved amounts; repeating a paymentId returns
the first answer and changes nothing, even if the card changed in between; the third velocity
decline blocks the card for good and queues exactly one block entry; shop `approved` sums approved
payments, `paid` is 0; unknown payment 404, unknown shop zeros; decisions answer within 100 ms.

**Check:** write `checks/payments.ts` covering at least: unknown card; approve and see `available`
drop (via `GET` within 2 s); exact funds edge (amount == available approved, +1 declined);
5 approvals within 60 s then `velocity`; a payment whose `at` is exactly 60,000 ms after the first of
five is approved (strictly-later rule); three velocity declines → `blocked` from then on and `GET /cards` shows blocked;
repeats of each paymentId return identical answers; **concurrency**: card limit 300, 20 payments of
100 sent at once with rising `at` → exactly 3 approved, 17 `insufficient_funds`, available 0; card
limit 100,000, 20 at once → exactly 5 approved, 3 `velocity`, 12 `blocked`; `docker compose exec core
redis-cli XLEN outbox` shows one block entry for that card. Shop totals after 5 s equal the sum the
check computed from its own approvals.

### Slice 3: Undo, take and paying the bank
**Builds:** `undo`, `take`, `settlePayout`, `settleBlock` scripts; the two decider routes; the whole
courier (§6). Also `checks/flaky-bank.ts`: a stand-in bank on a port of its own, with the same
`/payouts`, `/blocks`, `/seen` as the practice one, plus `POST /mode` to switch between `ok`, `slow`
(answers after 1–5 s), `errors` (half the answers 500), `blackhole` (records the payout as done but never
answers) and `away` (refuses connections). It records a payout once per payoutId however often it is
sent, and reports every payoutId it saw per paymentId and per cardId for blocks.

**Must work at the end:** undo/take answers and state changes exactly as §4 and `ROUTES.md`;
undo and take crossing on one payment give exactly one success and one 409; taken payments become
`paid` within 10 s with the practice bank; each taken payment gets exactly one payoutId at the bank
and each blocked card exactly one blockId; shop `paid` equals the bank's sum for that shop; with the
flaky bank in any mode, decisions keep their time limits, and after switching back to `ok` every
taken payment is `paid` within 60 s, still with one payoutId each.

**Check:** write `checks/money.ts`: approve, undo, take sequences and their codes; five approvals
within 60 s with one undone still make the sixth a `velocity` decline; 50 payments each
sent an undo and a take at the same instant → exactly one success per payment, and states agree;
after take, poll `GET /payments` until `paid` (≤10 s); compare `/seen` with the payments taken (one
payoutId per paymentId, amounts and shops match, nothing extra) and with `GET /shops` paid; re-run
the slice 2 block case and check one blockId at the bank. Then run it against `checks/flaky-bank.ts`
(start the service with `BANK_URL` pointing at it), cycling every mode for ~30 s each while taking
payments, back to `ok`, and checking the same reconciliation within 60 s. Run at one and four courier
copies.

### Slice 4: Copies, usual traffic and bursts
**Builds:** `checks/load.ts`, a model-checked traffic generator, and `checks/verify.ts`, a final
reconciliation; plus whatever tuning they reveal (keep §7's limits unless measurements say otherwise,
and record any change in `decisions.md`).
- `load.ts`: 20,000 cards; 100 payments/s (option for ×10 for 20 s); ten times as many lookups spread over
  cards, payments and shops; half of all payments at one shop; a small set of hot cards hit fast enough
  to trigger velocity declines and blocks; some approved payments undone and many taken. It never has two
  requests on one card in flight, so it knows the right answer from its own model of each card, and
  counts every wrong answer. On 503 or no answer it resends the same request until it gets an answer.
  It records p99 latency per route against 100 ms / 200 ms and writes every accepted answer to a
  journal file.
- `verify.ts`: after traffic stops, waits ≤60 s and then compares every card, payment and shop the
  journal touched with `GET` answers, and the bank's `/seen` with the payments taken and cards blocked
  (one payoutId per taken payment, one blockId per blocked card, `paid` == bank total per shop).

**Must work at the end:** at 1, 2 and 4 copies: zero wrong answers, p99 within limits at usual traffic,
a 20 s burst gives only correct answers or 503s and latencies are back within limits within a few
seconds after; a lookup flood (e.g. 5,000 lookups/s) does not move decision p99 beyond its limit;
`verify.ts` passes; more copies give at least as much throughput.

**Check:** run `load.ts` for 2 minutes at usual traffic with one burst in the middle, then `verify.ts`,
at each copy count, with compose's resource limits in place. Record the numbers in the slice's
commit message.

### Slice 5: Parts stopping, and the finished service
**Builds:** `checks/chaos.sh` and any fixes it reveals. For each service in turn (gateway, core, replica,
one decider, one reader, one courier) under `load.ts` traffic: `docker kill` one of its containers; for
the gateway `docker start` it at once, for the rest wait 30 s, then `docker start` it. Measure the time
until `/healthz` is 200 (≤90 s), then run `verify.ts` (≤60 s after). Repeat with the flaky bank cycling
modes during the run.

**Must work at the end (the whole service):** every route in `ROUTES.md` working under
`docker compose up -d --build`; everything in `GROUND_RULES.md`: one published port from the front door,
no `container_name`, nothing needed outside the containers but the bank at `BANK_URL`, TypeScript on
Node 24, ready-made software from published images, `/healthz` honest, ≤16 containers at four copies,
correct at 1, 2 and 4 copies, nothing lost or done twice when any one container is stopped dead, the
bank paid once per taken payment and told once per blocked card whatever it does, bursts answered
correctly or with 503.

**Check:** `checks/chaos.sh` at one and at four copies passes every round: zero wrong answers in
`load.ts`, `/healthz` back within 90 s, `verify.ts` clean within 60 s after that. Then a clean
`docker compose down -v && docker compose up -d --build` followed by every check from every slice.
