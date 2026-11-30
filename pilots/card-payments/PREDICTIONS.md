# Predictions from the designs alone

Written on 2026-11-30 by an agent that saw only the two designs, the brief, the routes and the
test suite's METRICS.md, before any build was measured. **A is the Munkee design, B the Mermaid design**;
the agent was given them as A and B. What follows is its file, unchanged.


Written before any measurement. Sources: BRIEF.md, ROUTES.md, GROUND_RULES.md, METRICS.md,
A/ (design.md, design-notes.md, decisions.md, guardrails.md) and B/ (all eight files).
"Strong" = a full ladder step or 1.5× apart, or a fault one design leaves room for and the other
prevents. Nothing here judges how well either builder worked.

**The one difference that drives most calls.** A decides everything in **one PostgreSQL primary
on half a core** (A/design.md "The whole": `ledger`, 1 copy; design-notes "Ledger": "That is at
the edge of half a core… The builder should time decide_batch"). B **shards cards over three
PostgreSQL ledgers** by hash of cardId (B/architecture.md "In short"; ledger.md "Which ledger"),
so it has 1.5 cores of store, and a stopped store takes out a third of cards, not all.
Second difference: A answers GETs with **SQL on a streaming replica** (with a bounded fallback to
the primary); B answers GETs **from each lookup copy's memory**, refreshed by fixed-rate pulls.

---

## 1. Each measure

### Wrong results

- **W1 Wrong decisions — no difference expected.** Both decide under a per-card lock, reading
  after the lock: A `decide_batch` does `select … for update` per card at READ COMMITTED
  (design-notes "Ledger › FUNCTIONS"); B takes a transaction advisory lock, then reads in later
  statements (ledger.md "The transaction that decides", steps 2–3; architecture.md rule 1).
  Undo: B reading before the lock / in the locking statement / at REPEATABLE READ (ledger.md
  warns of exactly this). A: moving the rules out of PL/pgSQL into Node with a read before the
  lock, or running the function at a stricter level.
- **W2 Same-instant groups — no difference expected.** Same card lock serialises all 20 in both;
  A also orders a batch by (card_id, payment_id), B by arrival in a lane; any order is allowed.
  Undo: as W1.
- **W3 Repeats — no difference expected.** Both store every decision, declines and
  `unknown_card` included, and answer repeats from the row (A design-notes "decide_batch" steps
  2 and 4 with `on conflict`; B ledger.md "Deciding", architecture.md rule 3). B's advisory lock
  also covers a card that does not exist yet; A covers that case with `insert … on conflict do
  nothing` then re-read. Undo: not storing declines; in A, dropping the `on conflict` re-read.
- **W4 Undo and take both succeed — no difference expected.** A: both lock the payment row
  (`undo_payment`, `take_payment`, "Undo and take both lock the payment row"); B: both run under
  the card lock and read state there (ledger.md "Undo and take"). Undo: deciding on a state read
  before the lock.
- **W5 Totals — no difference expected.** Both move totals in the same transaction as their
  cause: A via insert-only `shop_deltas` plus an atomic fold (design-notes "fold_shop_deltas");
  B via per-connection stripes (ledger.md "Shop totals without a shared row"); both add `paid`
  only for rows really turned from `taken`. W5 is read after the lag with re-reads, so freshness
  does not matter. Undo: summing from `payments` at read time (B warns), or a fold that is not
  one transaction (A).
- **W6 Payout faults — no difference expected.** Both write the owed row with the take (A
  `bank_outbox` in `take_payment`; B `payouts_owed`, rule 4) and set paid only after a 201.
  A's payoutId is random but made once and stored as the row key; B's is UUIDv5 of the
  paymentId (numbers.md "Frozen"). Both prevent a second id. Undo: A making the id in the worker
  at send time; B using a random id.
- **W7 Block faults — no difference expected.** Both block and insert the owed notice in the
  deciding transaction under the card lock, once per card (A `decide_batch` 3c, `block_id`
  stored on the card; B ledger.md table line 3, blockId computed). Undo: telling the bank from
  the request path.
- **W8 Lost after a stop — no difference expected.** Both answer only after commit with
  `synchronous_commit=on`, `fsync=on` (A design.md "Ledger"; B rule 2, ledger.md "Settings").
  A's replica is asynchronous but is never promoted. Undo: turning fsync/sync commit off, or
  answering before commit returns.
- **W9 Reads no history explains — A, strong.** B's `GET /shops` adds three ledgers' sums, each
  from its own pull taken at a different moment (parts.md "lookup › Answers": "sums over the
  three"; ledger.md "How lookups pull changes": one snapshot *per ledger*). Two changes on two
  ledgers can be combined as "later one in, earlier one out", a total the shop never had. A reads
  a shop in one statement, one snapshot (design-notes "VIEWS › shop_lookup"), and card/payment
  reads are single rows; switching replica/primary only gives older-or-newer, which is "late".
  Undo: B pulling all three ledgers and swapping the shop sums together only when all three
  pulls are in hand (still not one instant) — real fix needs a common cut; A caching across a
  fold done in two transactions. Strength depends on how tightly the suite checks sums.

### Speed, capacity, cost

- **S1 Decisions a second held — B, strong (≥ one step).** A's every decision, take, payout
  completion, fold and lookup log-position sample hits one 0.5-core primary, and the rules run
  in PL/pgSQL there (A design.md "Nothing here was measured… how many decisions a second
  decide_batch carries"). B spreads cards over three ledgers and runs the rules in Node
  (architecture.md "More copies, more work": "Ledgers only lock, read, write and flush once per
  group"). Undo: B sending each request's writes as separate statements (many round trips per
  group); A making `decide_batch` set-based instead of row-by-row would narrow it, not close it.
- **S2 Decision time at usual traffic — A, weak.** A: one round trip, one function call per batch
  (design-notes "round-trips@ledger": "One, for all three"). B: begin, lock, read, write, commit:
  several round trips per group (routes-walkthrough "two or three round trips"; ledger.md steps
  1–6). Fsync dominates at 100/s in both, so p50 a few ms apart, p99 no difference expected.
  Undo: B pipelining the group's statements; A letting Node/HAProxy keep-alive mismatch add 502s.
- **S3 Decision time while lookups climb — B, strong at 4,000/s and up (if judged); none at
  1,000–2,000.** B: GETs never touch a ledger; pulls and capped reads are fixed per copy
  (parts.md "lookup", rule 9; trouble.md "A flood of lookups"). A: lookups load the replica;
  when it is over 1,000 ms behind *or does not answer*, reads go to the primary through 2
  connections per copy (design-notes "Lookups API › WHERE A READ GOES"). A saturated 0.5-core
  replica both lags and times out, so the bounded-but-continuous fallback lands on the deciding
  primary. Both share the HAProxy door's half core. Undo: A turning the fallback off under load
  (503 instead); B reading a ledger per GET.
- **S4 Busy shop — B, strong (same cause as S1).** Neither has a shared shop row on the decision
  path (A `shop_deltas` insert-only, design.md idea 2; B stripes, ledger.md); both keep shop
  totals well inside 5 s (A replica ≤1 s + 1 s cache; B pulls every 200 ms, refuse at 4 s). So
  the busy shop itself is neutral and the ladder follows S1. Undo: either collapsing shop totals
  to one row per shop.
- **S5 Growth with copies — B, strong at 2 and 4 copies; no difference expected at 1.** A's
  copies all feed one primary that "cannot be copied" (design-notes "DECISIONS GO IN BATCHES");
  beyond its half core, more payments-api copies add nothing. B's copies add lanes on three
  ledgers (trouble.md "One, two, four copies"). At 1 copy both are bound by one Node copy.
  Undo: B under-sizing lanes/groups (starting values); A cannot undo its single primary.
- **S6 Slow bank — decisions: no difference expected; unpaid after return: no difference
  expected (B weakly ahead during the 3 s phase).** Both keep the bank off the request path
  (A outbox, design.md idea 3; B rule 10, trouble.md "The bank…"). In the 3 s phase A carries
  32 calls/copy, B 64/copy, so B builds a smaller backlog; both drain thousands in well under
  60 s once the bank answers at once. A's bank-worker load (claims, retries, completions) shares
  the only primary with decisions; B spreads it. Undo: calling the bank inside a request; a
  bank timeout longer than the lease (A 5 s/15 s, B 10 s/15 s both fit).
- **S7 One container stopped — decisions and takes/undos: B, strong; lookups: A, strong.**
  A primary down: every change 503 for 30 s + restart (design-notes "WHAT HAPPENS… ledger
  (primary)"), share ≈ 0. B one ledger down: two thirds of cards go on (trouble.md "one ledger").
  Lookups: A primary down → replica serves all; A replica down → bounded primary fallback, partial.
  B ledger down → its cards/payments 503 after 1.5 s and **every** `GET /shops` 503 after 4 s
  (parts.md "Answers"). Dead-copy detection: B 0.6 s (`/live` 300 ms ×2), A 1 s (500 ms ×2) —
  a setting, weak. Undo: B probing `/ready` instead of `/live` at the door (one ledger would
  take out every copy; checks.md warns); A making `/ready` of payments-api fail when replica lags.
- **S8 Burst refused or late — B, strong.** 1,000 decisions/s is, by A's own reckoning, "at the
  edge of half a core" on its one primary (design-notes "Ledger" load answer); B groups up to 64
  per lane on three ledgers and refuses early at 75 ms (parts.md "decide › Groups", "Refusing").
  Both have short queues, so the 60 s after the burst should be clean in both. Undo: B with
  one-statement-per-row writes; A with a set-based `decide_batch` narrows it.
- **S9 Cost per 1,000 decisions — B, weak.** Lookups are 10× decisions; A spends a Node→pg round
  trip and a replica query on each, B a memory lookup (parts.md "lookup", "Everything else is
  answered from memory"). Against it: B's multi-round-trip decision, three idle-ish PostgreSQL
  containers, 30 pulls/s and 250 ms relay polls; A's one-call decision. Net B, but within noise
  possible. Undo: log level and poll intervals in either.

## 2. Named tools

| What | A | B | Moves a measure? |
| --- | --- | --- | --- |
| Front door | HAProxy 3.0, `haproxy:3.0-alpine`; leastconn both backends | HAProxy "2.8 or later", published image; hash of path for writes, leastconn for reads | No (version). B's "only 503" rule vs A's "caller gets 502 or 504" (design-notes "RESENDING") could move S7/S8 if the suite treats 502/504 worse than 503. |
| Store | PostgreSQL 17 `postgres:17-alpine`, **1 primary + 1 hot standby** (streaming, replication slot, `pg_basebackup`) | PostgreSQL "16 or later", **3 independent ledgers**, no replication | **Yes, the main driver:** S1, S4, S5, S8 (B strong), S7 decisions (B strong), S7 lookups (A), S3 (B). |
| Where the rules run | PL/pgSQL stored functions (`decide_batch` etc.) | Plain TypeScript functions in decide; ledger only locks/reads/writes | S2 (A weak: one round trip); S1/S8 (B: rule CPU off the store). |
| Card lock | Row lock `select … for update` | Transaction advisory lock on SHA-256-derived number | No for W1–W4. B's also covers not-yet-existing cards. |
| Reads | SQL views on replica via `pg`; WAL-position sampling (`pg_current_wal_lsn`, `pg_last_wal_replay_lsn`) | In-memory view fed by pulls using xid stamps, triggers, snapshot xmin, server start time | S3, S9 (B); W9 (A, through the cross-ledger shop sum). |
| Outbox | Table `bank_outbox`, `FOR UPDATE SKIP LOCKED`, 15 s lease, circuit breaker | Tables `payouts_owed`/`blocks_owed`, claim-until 15 s, in-flight drop 64→4 | S6 weakly (32 vs 64 in flight per copy); W6/W7 none. |
| Bank ids | `gen_random_uuid()` made once in the owing transaction | UUIDv5 (SHA-1) of paymentId/cardId | No: both give one id per payment/card. |
| Node libraries | `node:http` (no framework), `pg` with named prepared statements, `fetch` with keep-alive + `AbortSignal.timeout`, `dns.resolve4`, `--max-old-space-size=384` | **None named** (no HTTP server, DB driver, or bank client); `node:crypto`-level hashing implied | B's open driver/batching choice can move S2/S1/S8 (see §3). |
| Service discovery | Docker DNS 127.0.0.11, `server-template … 4` | Docker DNS, up to 8 places | No. |

## 3. Left to the builder (could move a measure strongly)

**A** (nearly every number is fixed; the open points are mechanisms):
- How `decide_batch` is written inside (row-by-row PL/pgSQL as described, or set-based): S1, S4,
  S5, S8 — the design itself says to time it first.
- What counts as "the replica does not answer" for the primary fallback (connection error only,
  or also a 100 ms statement timeout): S3, S7 (replica stop) — decides whether lookup overload
  reaches the primary.
- Node's server keep-alive idle time against HAProxy `http-reuse always` (not set; B sets it):
  sporadic 502s → S2 p99, S7.
- Whether HAProxy's 502/504 are rewritten to 503 (A expects the caller to see 502/504).
- PostgreSQL WAL/commit tuning beyond the list (`wal_sync_method`, `commit_delay`): S2, S8.
- Log level of own parts: S9.

**B** (the mechanisms are fixed; most numbers are "starting values", numbers.md):
- How a group's reads and writes are sent (multi-row statements, pipelining, prepared
  statements) and which DB driver: round trips per group → S2, S1, S8 strongly.
- Lanes per ledger (2), group size (64), lane list (256), 75 ms begin limit, door places (256)
  and waits (50/100 ms): S1, S5, S8.
- Pull interval (200 ms) and freshness cut-offs (1.5 s / 4 s): S3, S7 lookups, S9.
- Relay in-flight (64→4), retry back-off, 10 s try: S6 backlog.
- Bank HTTP client and its connection pool: S6.
- Node heap for the 500,000-payment view (no `--max-old-space-size` given; A gives 384 MB).
- Log level: S9.

## 4. Room for faults (W1–W9)

| | A | B |
| --- | --- | --- |
| W1 | Closed by row lock + READ COMMITTED in one function. Room only if rules leave PL/pgSQL. | Closed by rule 1; room is the "lock and read in one statement / stricter level" trap ledger.md names. |
| W2 | Closed (card lock; batch order by card then payment). | Closed (card lock; lane order). |
| W3 | Closed; unknown-card race handled by `on conflict` + re-read (decide_batch step 4). | Closed; advisory lock covers unknown cards. Repeat with a different cardId would reach another ledger (decisions.md), but callers repeat exactly. |
| W4 | Closed (payment-row lock in undo and take). | Closed (card lock in both). |
| W5 | Closed (deltas + one-transaction fold; paid only for rows deleted). | Closed (stripes; paid only "if that turn really happened"). |
| W6 | Closed; id made once in take's transaction. Room only if the worker made ids. | Closed; id computed. |
| W7 | Closed; `block_id` set once under card lock. | Closed; one `blocks_owed` row, computed id. |
| W8 | Closed (sync commit, answer after commit, no promotion). | Closed (rule 2, no standby by choice, architecture.md "Left out on purpose"). |
| W9 | Closed for shops (one snapshot); old replica reads are only late. | **Open** for `GET /shops`: three ledgers' sums from pulls at different moments (parts.md "lookup › Answers"). Cards and payments closed. |
