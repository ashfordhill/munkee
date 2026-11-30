# Review of the Mermaid card payments design against a Stripe-like future

Written on 2026-11-30 by a fresh Opus agent that saw only the brief, routes, ground rules, the Mermaid
design and its build, and none of the measured results. Its file follows unchanged.


Judged from the files in this folder only. Nothing was run. Where I quote, the file is named and
the passage is in quotation marks or named by its heading.

**What the design is, in one breath.** Three PostgreSQL "ledgers" hold everything, and each card
is placed by `SHA-256(cardId) mod 3`. Every write is one transaction in one ledger, under an
advisory lock for the card. Shop sums are counters split into per-connection "stripes". Bank work
goes through an outbox of "owed" rows, written in the same transaction as their cause and sent by
relay with ids computed from the cause. Reads come from in-memory views in each lookup copy,
refreshed by a pull on `change_stamp`/xmin. A single HAProxy is the front door. At today's scope
it is careful and well tested (TRIAL.md: 0 wrong answers in every situation). Its strengths are
the outbox written with its cause, the computed bank ids, the pure rules in
`build/src/shared/rules.ts`, and the snapshot-based change feed. Its limits all come from one
choice: **one fixed placement rule, mutable "current state" rows and no history**.

Verdict scale: **extends cleanly** / **needs real rework** / **needs re-architecture**.

---

## Part 1: The fourteen growth items

### 1. Refunds (full and partial) and disputes

- **Today:** `paid` is final ("`declined`, `undone` and `paid` are final", `design/ledger.md`,
  "How a payment's state moves"). Undo is all-or-nothing and only from `approved`. There is one
  `amount` per payment. There is one payout per payment, with `payoutId = v5(paymentId)`
  ("Bank ids are computed", rule 5 in `design/architecture.md`). Nothing can pull money back
  from a shop. The outbox pattern (rule 4, "Owed with the cause") is the part that carries over:
  a `refunds_owed` row written with the refund, and an id computed from a refundId.
- **Verdict: needs real rework.** Refunds need their own rows with their own ids, several per
  payment, plus a new state set (`partially_refunded`, `refunded`, `disputed`). The shop's
  counters (`shop_totals.approved/paid`) have no place for "owed back by the shop". Disputes
  arrive from the bank rather than from a shop, so they need an inbound path, which no part has.
- **Where:** `design/ledger.md` "How a payment's state moves" and the `MOVES` table in
  `build/src/shared/rules.ts`; rule 5 in `design/architecture.md`.
- **Question that would have raised it:** *For any record a service writes, is its life a fixed
  set of final states, or can later events (several, partial, from outside) add to it? If they
  can, are they rows of their own?*

### 2. Taking less than approved, taking days later, approvals that expire

- **Today:** take carries no amount and moves the whole payment (`design/ledger.md`, "Undo and
  take"). No row carries the server's time: `payments.at` is the caller's clock, and rule 12
  ("Three clocks, never mixed") keeps it that way. Nothing runs unless a caller asks, so there
  is no sweeper that could expire a hold. An approved, untaken payment holds the card's
  `available` for ever.
- **Verdict: needs real rework.** Partial capture means a take amount and the remainder returned
  to `available`, all under the card lock, which fits the transaction shape. Expiry needs a
  fourth clock (the ledger's, used for decisions), a time column, an index on it, and a
  scheduled writer that takes card locks. No such writer exists today.
- **Where:** `design/architecture.md` rule 12; `build/src/shared/schema.ts` (`payments` has no
  server timestamp); `design/ledger.md` "Undo and take".
- **Question:** *For any record that a service writes, can it change state when nobody calls,
  because time passed? If so, whose clock decides, and which part does the writing?*

### 3. Many currencies at a rate fixed when the payment is decided

- **Today:** amounts are bare integers ("whole cents", `ROUTES.md`). The schema has no currency
  column anywhere. A card has one `limit`/`available` and a shop has one `approved`/`paid`.
  The rules are pure functions with no outside input (`build/src/shared/rules.ts` header:
  "No database, no clock").
- **Verdict: needs real rework.** Each amount needs a currency, and a rate snapshot must be
  stored on the payment row. `available` has to be in the card's currency, and a shop's sums
  per currency or per settlement currency. The rate source is an outside input that must be
  read before the lock (rule 10), with its id stored. The transaction shape survives; every
  table and every sum changes.
- **Where:** `design/ledger.md` "What each ledger holds"; `build/src/shared/schema.ts`.
- **Question:** *For any number a service stores, is its unit stored with it? When the value
  depends on an outside fact at that moment (a rate, a price), is the fact stored with the
  record or looked up again later?*

### 4. Shop balances, daily batched payouts net of fees and refunds, negative balances

- **Today:** a shop has no home. Its sums are scattered over all three ledgers by *card* hash
  ("A shop's totals are spread over all three ledgers. Only lookup adds them up",
  `design/ledger.md`). They are counters, and stripe rows may already go negative
  (HANDOFF slice 2). Payouts are one per payment, sent as soon as the payment is taken.
  `payoutId = v5(paymentId)` is frozen (`design/numbers.md`, "Frozen").
- **Verdict: needs re-architecture.** A daily net payout per shop must read and settle entries
  from all three ledgers atomically. No ledger owns a shop and no transaction spans ledgers
  (rule 10 forbids even waiting on another ledger). The frozen one-payout-per-payment id rule
  contradicts "one payout per shop per day". A balance that can go negative needs a
  per-shop account, held in one place, that later movements debit.
- **Where:** `design/ledger.md` "Shop totals without a shared row" and "Which ledger";
  `design/numbers.md` "Frozen"; `design/architecture.md` rule 5.
- **Question:** *When data is split across stores by one key, which other kinds of thing (shop,
  platform, account) also own state? Where does each one's state live when a single movement
  touches owners in different stores?*

### 5. Marketplaces: one payment split between a platform and several shops

- **Today:** `payments.shop_id` is a single column. Money never moves between shops, and
  accounts are not entities. A split decided at approval could write several shop deltas into
  the same card-ledger transaction, so the decision itself would survive. Later transfers between
  accounts (platform to shop, clawbacks) have no card and therefore no ledger.
- **Verdict: needs re-architecture** (the same root as item 4). It needs accounts as first-class
  owners, entries between accounts, and a home store for account-to-account movements.
- **Where:** `design/ledger.md` "Which ledger" ("A card's row, all its payments, the shop total
  changes they cause… live in that card's ledger").
- **Question:** *Which movements have no natural owner under the split key, and what store
  serves them?*

### 6. Webhooks: at least once, in order per payment, retried for days

- **Today:** the outbox is the right base. Rows are written with their cause (rule 4), claimed
  with `FOR UPDATE SKIP LOCKED` and a lease (`build/src/relay/owed.ts`), and sent again until a
  `201`. `payments.version` already gives a per-payment sequence, and the stamp/xmin pull is a
  correct change feed (`design/ledger.md`, "How lookups pull changes"). Against that: claims are
  unordered (HANDOFF slice 3: "not oldest first… not fair"), the retry delay is capped at 2 s
  for ever, and attempt counts live only in memory (`build/src/relay/retry.ts`, decisions.md
  "PLAN… in the relay copy's memory"). The send pool is shared per copy, 64 places for all
  destinations (`build/src/relay/places.ts`).
- **Verdict: needs real rework.** Ordering per payment means claiming the lowest version per
  subject and holding later ones. Retrying for days needs a stored attempt count, a
  next-try time and a growing backoff. Many shop endpoints, some slow, need isolation per
  destination, or one dead endpoint fills all 64 places.
- **Where:** `build/src/relay/owed.ts` `CLAIM_PAYOUTS_SQL` (no `ORDER BY`); `design/numbers.md`
  relay "Retry delay… at most 2 s"; `build/src/relay/places.ts`.
- **Question:** *For any queue or outbox, must items for one subject go out in order? How long
  may an item live, where are its attempts counted, and can one slow destination hold up the
  rest?*

### 7. Keys, rate limits, test and live modes per shop

- **Today:** no caller identity. `shopId` is whatever the body says. Undo and take need only a
  paymentId, so anyone who knows one can take it. Ledgers use `POSTGRES_HOST_AUTH_METHOD: trust`
  (`build/compose.yaml`; decisions.md "PLAN… trust sign-in"). The door has one global GET
  limit (`build/door/haproxy.cfg`, `get_rate` at 2,500/s), not a limit per caller. There is
  no notion of mode.
- **Verdict: needs real rework.** The work is: an identity store that the door or decide checks
  on every request, ownership checks (payment.shop = caller), per-key limits (HAProxy stick
  tables can do this with one door), and either a mode column on every row or one fully
  separate stack per mode. Separate stacks are simpler with this design, because placement
  cannot follow an attribute.
- **Where:** `BRIEF.md` "Not wanted… sign-in"; `build/door/haproxy.cfg` frontend;
  `build/compose.yaml` `x-ledger`.
- **Question:** *At the front door, who is the caller, which records may this caller touch, and
  do limits apply per caller or only per route?*

### 8. Misuse rules per shop, an outside score with a time budget, payments held for review

- **Today:** the rules are pure, ordered functions (`decidePayment` in
  `build/src/shared/rules.ts`), so adding rules is easy. But there is no per-shop configuration
  store that decide could read. Rule 10 forbids waiting inside a transaction ("No ledger
  transaction stays open while its owner waits for… another part"), so an outside score must be
  fetched before the lock. The 100 ms budget is already spent by a 75 ms lane wait and the
  transaction (`design/trouble.md`, "Where the time goes"). The state machine has no `held`
  state.
- **Verdict: needs real rework.** It needs a scoring stage before the lane with its own budget
  and a fallback answer on timeout, which makes the decision depend on a fact not stored today
  (so the score must be stored with the payment). It needs shop rules held in a store every
  decide copy reads, and a `held` state that keeps the card's funds reserved and has a person's
  release as a new writer.
- **Where:** `design/architecture.md` rule 10; `design/trouble.md` "Where the time goes";
  `design/ledger.md` "Deciding" table.
- **Question:** *When a new check must run before a write commits but depends on a slow outside
  party, does it run inside or outside the lock? What is its time budget, and what is the answer
  when the budget runs out?*

### 9. Several banks, chosen by country or cost; one bank away

- **Today:** one `BANK_URL`, given to relay only. The defence against paying twice is
  "computed, never stored" ids ("That is the whole defence against paying twice",
  `design/parts.md`, "The bank ids"). A payout whose outcome is unknown at bank A cannot safely
  be sent to bank B, and nothing records where it was sent. No country or cost data exists.
  While the bank is away, everything waits (`design/trouble.md`, "The bank is… away").
- **Verdict: needs real rework.** The choice of bank must be stored before the first send, in
  the outbox row. That breaks the "never stored" rule for the *routing* half while keeping it
  for the id. Failover is only safe for rows never sent, or after the first bank confirms "not
  done". That needs a status query, which the bank interface does not have. Limits and backoff
  are needed per bank.
- **Where:** `design/parts.md` relay, "The bank ids"; `design/architecture.md` rule 5;
  `build/compose.yaml` (`BANK_URL` on relay only).
- **Question:** *If there may be more than one outside party for a kind of call, which store
  records which party a piece of work was sent to, before it is sent? How can a party be asked
  "did you do it"?*

### 10. Audit: every movement as balanced ledger entries; daily reports; nothing ever edited

- **Today:** state is overwritten in place: `cards.available`, `payments.state`,
  `shop_totals.approved/paid`. History survives only as a `version` count.
  `payouts_owed` rows are deleted after a `201` (`RECORD_PAID_SQL` in `build/src/relay/owed.ts`).
  Neither attempts nor the bank's answers are kept. No row has the server's time. A daily report
  must cross three ledgers whose clocks are never compared. In its favour: every money movement
  today happens inside one card-ledger transaction, so balanced entries could be appended in
  those very transactions. `payments`, `cards` and `shop_totals` are "never deleted".
- **Verdict: needs real rework** for today's movements: append-only entries in the existing
  transactions, server time, and the mutable rows demoted to caches. It becomes
  **re-architecture** once items 4 and 5 add movements between owners in different ledgers.
- **Where:** `design/ledger.md` "What each ledger holds" and "Owed rows and the relay's two
  transactions"; `build/src/shared/schema.ts`.
- **Question:** *For any service writing to a database, does a row record what happened (append)
  or only what is now (overwrite)? Which clock dates it?*

### 11. Scale: 100× cards and shops, 10× traffic, Black Friday, years of data

- **Today:** the ledger count is frozen at 3 and tied to the container limit ("ledgers = the
  limit less 13", `design/trouble.md`). The trial puts three ledgers' ceiling at about
  3,300 decisions/s (TRIAL.md, "More copies carry more"). 10× usual is 1,000/s, and a Black
  Friday burst on top is 10,000/s. Every lookup copy holds *every* card and *every* shop and
  pulls them all at start ("Many times that number would need the first pull to be taken in
  pieces", `design/numbers.md`, "Sizes"). The shop pull filters `shop_totals` by `change_stamp`
  with no index ("small enough either way", `design/ledger.md`). With 1M shops and about 12
  stripes each, that is a full scan of about 12M rows every 200 ms per copy. One door with one
  thread caps GETs at 2,500/s, a cap that "does not grow with lookup copies" (HANDOFF slice 5).
  `payments` is one unpartitioned table, kept for ever ("Clearing out old payments", left out on
  purpose). `max_connections=60` and the door's 8 places per part cap the number of copies.
- **Verdict: needs re-architecture.** Placement must allow adding stores, the read side must be
  partitioned rather than fully replicated per copy, and the door must be plural. Each of those
  is frozen or single today.
- **Where:** `design/numbers.md` "Frozen" and "Sizes the design counts on"; `design/ledger.md`
  "How lookups pull changes"; `build/door/haproxy.cfg` (`nbthread 1`, `get_rate`); TRIAL.md
  "Tuning".
- **Question:** *For any split of data across stores, is the number of stores fixed by the
  placement rule? For any store several parts read, does every reader hold all of it, and how
  does each periodic scan's cost grow with table size?*

### 12. Several regions; one region lost; some data kept inside its country

- **Today:** one compose project on one host. Each ledger has one copy and no replica. The design
  rejects a standby on purpose ("A standby that takes over can decide a card twice if it is
  wrong about who is in charge", `design/architecture.md`, "Left out on purpose"). Placement is
  a hash, so it cannot follow a country.
- **Verdict: needs re-architecture.** Losing a region today means losing the data. Residency
  needs placement by attribute (a directory or a home region per card or shop). Regions need
  replication with a defined owner per key and fencing, which is the very thing the design chose
  to avoid.
- **Where:** `design/architecture.md` "Left out on purpose"; `design/trouble.md` "Stops the
  design does not cover"; `design/ledger.md` "Which ledger".
- **Question:** *How many copies of each store are there, and where? Who decides which copy is in
  charge, and how is a deposed one stopped from writing? Can placement follow an attribute of the
  data rather than a hash of its id?*

### 13. Change while running: add a database, move cards, change tables, deploy, no downtime

- **Today:**
  - Adding a ledger or moving a card: impossible by rule ("Frozen once data exists", rule 14).
    The finder assumes "A payment's ledger and card never change, so the finder never holds
    anything stale" (`design/parts.md`).
  - Schema: every copy runs DDL on every new connection, and the version check is *equality*
    (`ensureTables` in `build/src/shared/schema.ts`). In a rolling deploy, a v1 copy that sees
    the v2 mark re-runs its v1 SQL. That replaces the triggers and functions with v1's and
    resets the mark, then a v2 copy flips it back. Old and new copies fight. `CREATE TABLE IF
    NOT EXISTS` also has no path for changing a table that already exists.
  - Lock numbers: "must be the same in every running decide copy… It may change between builds"
    (`design/numbers.md`). Two builds running side by side during a deploy could take different
    advisory locks for one card, and that is the guard against overspending.
  - Shutdown: a copy exits within 1 s of SIGTERM without first leaving the door; about 650
    requests were refused on scale-down (HANDOFF slice 5).
- **Verdict: needs re-architecture** for adding stores and moving data (no directory, frozen
  hash). Deploying and changing tables **need real rework**: a separate migration step,
  `>=`-style version checks, a lock rule that is frozen across builds, and draining.
- **Where:** as cited above.
- **Question:** *For any rule that decides where data lives or which writers exclude each other,
  may it differ between two builds running at once? For any schema, who changes it, and how do
  old and new code run against it together?*

### 14. Running it: seeing what happens, following one payment, restarting a stuck payout

- **Today:**
  - Logs record "Only changes of state… never each request" (`build/src/shared/log.ts`), and
    HAProxy runs `option dontlog-normal`.
  - There are no metrics, no request or trace id passed between parts, and no admin routes. The
    HAProxy stats page is not published.
  - The owed backlog and its age can be seen only with `psql`. The checker reaches the ledgers
    through `docker compose exec` (decisions.md, PLAN).
  - A stuck payout is retried every ≤2 s for ever. Its attempt count is lost on restart, and
    nothing can park, cancel or force it except SQL on `claim_until`.
- **Verdict: needs real rework**, but not re-architecture. All the truth is in the outbox rows,
  so admin actions (re-free, park, cancel) are short statements. What is missing is
  instrumentation and a correlation id.
- **Where:** `build/src/shared/log.ts`; `build/door/haproxy.cfg` `defaults` and `stats`;
  `build/src/relay/retry.ts`; HANDOFF slice 3 "What is left".
- **Question:** *For every part, what does it count and expose, and who looks? Can one request be
  followed across parts by an id that travels with it? Can a person see, retry or cancel one
  queued item, and is that action recorded?*

---

## Part 2: Weaknesses at today's scope

**W1. Each ledger is one copy, with no backup, and an ordinary command deletes it.**
- **Where:** `design/ledger.md` "Settings…": the volume "does not survive the containers being
  removed, so every fresh `docker compose up` after a `down` starts empty"; decisions.md DRAW
  "whether stored data must outlive docker compose down… CHOSE: no"; `design/trouble.md` "Stops
  the design does not cover… a ledger whose disk does not come back".
- **Why it matters:** one lost disk loses a third of all cards, payments and owed payouts, with
  no way back. `down` (without `-v`) wipes the money. The ground rules allowed this, but no
  company can.
- **Question:** *How many copies of each store exist, where do backups go, how is a restore
  proven, and can any routine command delete the data?*

**W2. Placement is frozen, and only safe if every running build agrees.**
- **Where:** `design/numbers.md` "Frozen" (3 ledgers, `mod 3`), and the lock number "may change
  between builds"; `design/trouble.md` "ledgers = the limit less 13… chosen before the first
  start".
- **Why it matters:** the store count was set by a container quota and can never change. A
  deploy that changes the lock derivation silently breaks the card lock while two builds overlap.
- **Question:** *Is the number of stores fixed by the placement rule? Is any rule that writers use
  to exclude each other allowed to differ between builds running at once?*

**W3. A paymentId is unique only within the ledger its body's cardId picks.**
- **Where:** decisions.md DRAW "a repeat is trusted to name the same card"; `PaymentLocator.locate`
  in `build/src/decide/finder.ts` takes the first ledger that answers "found".
- **Why it matters:** a repeat with a different cardId (a caller bug, a retry that rebuilds the
  body) is decided a second time on another ledger: two rows and two holds for one id.
  Undo and take then act on whichever ledger answers first. The idempotency key is not the
  placement key.
- **Question:** *Which key makes a request unique, and is it the same key that picks the store?
  If not, where is uniqueness enforced?*

**W4. The front door is one single-threaded container with a fixed ceiling.**
- **Where:** `build/door/haproxy.cfg` (`nbthread 1`; `get_rate` 2,500/s); TRIAL.md "Tuning":
  the door's half core filled at about 9,000 requests/s; stop table "door: 352 of 1521 payments
  refused"; HANDOFF slice 5 "A flood of GETs above about 15,000 a second still slows decisions".
- **Why it matters:** every request goes through it, its restart refuses everything, and adding
  lookup copies does not raise the number of GETs answered.
- **Question:** *How many front doors are there, does their capacity grow with the copies behind
  them, and what happens to traffic while one restarts?*

**W5. An outside answer that means "never" is retried for ever.**
- **Where:** `design/parts.md` relay step 4 ("Anything else… the outcome is not known"); retry
  capped at 2 s (`design/numbers.md`); attempt counts in memory only (`build/src/relay/retry.ts`);
  unordered claims (HANDOFF slice 3).
- **Why it matters:** a payout the bank rejects for good (a closed account) loops every 2 s
  indefinitely, holds sending places, and is invisible without SQL. Under a long backlog, old rows
  may starve.
- **Question:** *Which of an outside party's answers mean "never" rather than "not yet", what
  happens to work that can never succeed, and is the oldest work served first?*

**W6. Rows record only the present, with no server time and no bank reference.**
- **Where:** `build/src/shared/schema.ts`: no timestamp column except `claim_until`; `payments.state`
  updated in place; `payouts_owed` rows deleted on `201`, and the bank's answer body is discarded
  (`build/src/relay/bank.ts`).
- **Why it matters:** "when was this taken or paid?", "what did the bank say?" and "which payouts
  made up yesterday's figure?" cannot be answered. Reconciling with the bank works only on sums.
- **Question:** *For any service writing to a database, does a row record what happened or only
  what is? Is the writer's time on it? What does an outside party give back that must be kept?*

**W7. Running old and new code together corrupts the schema bootstrap.**
- **Where:** `ensureTables` in `build/src/shared/schema.ts`: `mark === SCHEMA_MARK`, otherwise it
  re-runs the whole `SCHEMA_SQL`, which uses `CREATE OR REPLACE` and resets the comment, on every
  new connection from every copy. The app connects with full DDL rights under trust sign-in.
- **Why it matters:** old and new copies replace each other's triggers. The stamp trigger is what
  lookup's correctness rests on.
- **Question:** *Who may change the tables' shape, with what rights, and how does old code run
  against a newer schema?*

**W8. Stops on purpose look like crashes.**
- **Where:** `build/src/main.ts` `shutdown` (closes and exits within 1 s, `/live` never fails
  first); HANDOFF slice 5 "about 650 requests in flight at them were refused".
- **Why it matters:** every deploy and every scale-down refuses requests that draining would have
  carried.
- **Question:** *When a copy is stopped on purpose, does the door stop sending to it before it
  goes?*

**W9. Shop reads and readiness need all three ledgers.**
- **Where:** `design/parts.md` lookup "Answers": `GET /shops` is `503` unless "All three ledgers
  fresh"; `/healthz` needs every ledger.
- **Why it matters:** one ledger down makes *every* shop's figures unreadable, not a third of
  them, and makes the whole service look unready. The availability of the shop read is the
  product of the three ledgers'.
- **Question:** *Which reads need every store up, and may a reader give a partial answer that says
  what it is missing?*

**W10. The read side grows with all the data, in every copy and every 200 ms.**
- **Where:** `design/numbers.md` "Sizes the design counts on"; `pullSql` in
  `build/src/lookup/pull.ts` (the `shop_totals` subquery on `change_stamp`, unindexed);
  `payments` kept for ever with no partitioning ("Left out on purpose"); the checker already
  needed a 512 MB buffer (HANDOFF slice 5).
- **Why it matters:** costs that are fine at 20,000 cards and 1,000 shops grow linearly per copy
  and per pull. No size limit fails loudly first.
- **Question:** *Does every reader hold all of the data? Does every periodic scan have an index,
  and where do old rows go?*

**W11. A person running it is blind.**
- **Where:** `build/src/shared/log.ts`; `option dontlog-normal` and the unpublished stats page in
  `build/door/haproxy.cfg`. There are no metrics for lane depth, refusals by reason, pull lag,
  backlog age or bank error rate, and `/healthz` is a single yes or no.
- **Why it matters:** the design's own guarantees (freshness under 1.5 s, paid within 60 s) are
  measured only by the test kit, never in production. A slow drift shows up only as refusals
  seen by callers.
- **Question:** *What does each part count and expose? Which conditions should page a person
  rather than only flip a health check?*

**W12. Callers are not identified, and the ledgers trust everyone on the network.**
- **Where:** `build/compose.yaml` `POSTGRES_HOST_AUTH_METHOD: trust`; `shopId` taken from the body;
  undo and take keyed by paymentId alone (`ROUTES.md`).
- **Why it matters:** the brief excluded sign-in, but any process on the network can take any
  payment, write any ledger, or drop tables.
- **Question:** *At the front door and at each store, who is the caller, and which records may it
  touch?*

---

## Part 3: The questions, grouped by the kind of part or connection

Each question lists the usual options and their trade-offs. None is called right in general.
Tags show where it came from (P1 = Part 1 item, W = Part 2).

### A. A service writing to a database

**A1. Does a row record what happened (append) or only what is now (overwrite)?** (P1-1, P1-10, W6)
- Overwrite current state: simple and small, but history is lost and audit is impossible.
- Current state plus an append-only history table in the same transaction: keeps the history at
  twice the writes, with two sources that can drift.
- Append-only entries, with balances derived or cached: auditable and replayable, but reads cost
  more and needs snapshots or projections.

**A2. What kinds of thing own state, and where does each live when one movement touches owners in
different stores?** (P1-4, P1-5)
- Co-locate everything under one split key: atomic, but other owners get scattered.
- A home store for each kind of owner, with movements between them by saga or outbox: clear
  ownership, but eventual consistency and compensations.
- A single store for all money movements: simple atomicity, but a scale and availability ceiling.

**A3. Does every row carry the writer's time, and which clock defines "a day"?** (P1-2, P1-10, W6)
- The caller's clock only: deterministic, but untrusted and useless for cut-offs.
- The database's clock on write: trusted per store, but stores' clocks differ.
- A shared time source, or hybrid logical clocks: comparable across stores, but more machinery.

**A4. Can a record change state when nobody calls (time passing), and who writes then?** (P1-2)
- Lazy: check expiry when next touched. No sweeper, but stale state is visible and funds are
  held.
- A scheduled sweeper taking the same locks: timely, but a new writer that must be bounded.
- Delayed messages through the queue: precise, but needs a durable timer queue.

**A5. Is a record's life a fixed set of final states, or can later events attach to it?**
(P1-1, P1-2)
- Extend the state enum: simple, but partial and repeated events don't fit.
- Child rows per later event (refund, capture, dispute) with the parent's state derived: flexible,
  but more joins and invariants.
- Event-sourced: complete, but heavy for simple cases.

**A6. Which key makes a request unique, and is it the key that picks the store?** (W3)
- The same key: uniqueness is enforced by the store, but placement follows the idempotency key.
- A global uniqueness index or directory: correct, but one more write and a possible bottleneck.
- Derive one from the other (embed the shard in the id): cheap, but couples the id format to
  placement.

**A7. Who changes the tables' shape, with what rights, and how do old and new code coexist?**
(P1-13, W7)
- Every copy self-migrates at start: zero ops, but races and fights between versions.
- A separate migration step run once, with expand-then-contract: safe and reviewable, but needs
  a deploy pipeline.
- Version-gated code paths (`>=` checks, feature flags): smooth rollouts, but carries
  compatibility code.

**A8. How old may a row get, and where do old rows go?** (P1-11, W10)
- Keep everything in one table: simple until indexes and vacuum hurt.
- Partition by time and drop or archive old partitions: cheap pruning, but queries must know the
  partitions.
- Move to cold storage or a warehouse: cheap at scale, but old data is slower to reach.

**A9. Can any rule writers use to exclude each other (lock keys, hash) differ between builds
running at once?** (P1-13, W2)
- Freeze it for ever: safe, but blocks improvement.
- Version it and stop the world on change: simple, but costs downtime.
- Store it in the data (a lock key column): safe across builds, but costs a read.

**A10. What unit is a stored number in, and is the unit stored with it?** (P1-3)
- Implicit single unit: simple, but a migration once a second unit arrives.
- A unit column beside every amount: explicit, but every sum is grouped by unit.
- A money type (amount plus currency) in the code and the schema: hard to misuse, but more
  work everywhere.

**A11. When a value depends on an outside fact at that moment, is the fact stored with it?**
(P1-3, P1-8)
- Look it up again later: no storage, but not reproducible.
- Store the fact (rate, score) on the record: reproducible and auditable, but wider rows.
- Store a reference to a versioned fact table: compact, but the table must never change.

**A12. When a new check depends on something slow, does it run inside or outside the lock?**
(P1-8)
- Inside: consistent with the latest state, but holds locks during outside latency.
- Before the lock, with its result passed in: the lock stays short, but the input may be slightly
  stale.
- After commit, asynchronously, with a hold or reversal: fast answer, but needs a pending state.

### B. A store that several parts read

**B1. Does every reader hold all of the data?** (P1-11, W10)
- Full replica in each reader: fastest reads, but memory and start time grow with the data.
- Partition readers by key: scales, but the door must route by key.
- Cache with read-through: bounded memory, but misses go to the store and cost must be capped.

**B2. Which reads need every store up, and may a reader answer partially?** (W9)
- All-or-nothing: never misleading, but availability is the product of all stores.
- A partial answer, marked as such: available, but callers must handle it.
- Pre-aggregate into one owner store: one dependency, but another write path.

**B3. Can the change feed readers use become durable and shared by other consumers?** (P1-6,
P1-10)
- Per-reader memory cursor (today): simple, but rebuilt on restart and private.
- A durable cursor per consumer in the store: replayable and shareable, but cursors must be
  managed.
- Log-based replication into a log service: scalable fan-out, but more infrastructure.

**B4. Does every periodic scan have an index, and how does its cost grow with table size?**
(P1-11, W10)
- Rely on "small enough": simple until it isn't.
- An index on the scan key: cheap reads, but slower writes on hot tables.
- Push changes instead of polling: cost proportional to change, but needs a channel.

### C. A call to an outside party

**C1. Which answers mean "never" rather than "not yet", and what happens to work that can never
succeed?** (W5, P1-14)
- Retry everything for ever: never gives up wrongly, but poison work loops unseen.
- Classify answers and park permanent failures in a dead-letter state for a person: clean, but
  needs a map of answers.
- Give up after N tries or T time: bounded, but may abandon work that was owed.

**C2. With more than one possible party, which store records where work was sent, before it is
sent?** (P1-9)
- Compute the route from the data each time: stateless, but unsafe if the rule or the parties
  change.
- Store the route on the outbox row before the first send: safe failover rules, but one more
  write.
- Ask the party "did you do it?" before switching: correct, but needs a query the party may not
  offer.

**C3. What rate may all copies together send to the party, and per destination?** (P1-6, P1-9)
- A limit per copy (today): simple, but the total grows with copies.
- A shared token bucket in a store: a true total, but a shared dependency.
- A limit per destination with isolated pools: no head-of-line blocking, but more pools to tune.

**C4. What time budget does a call in the request path get, and what is the answer when it runs
out?** (P1-8)
- Fail closed (decline): safe, but outside slowness becomes lost sales.
- Fail open (decide without it): available, but riskier.
- Hold for later review: balanced, but needs a pending state and a person.

**C5. What does the party give back that must be kept?** (P1-10, W6)
- Keep only success or failure: small, but reconciliation works only on sums.
- Keep the party's reference and the raw answer per attempt: traceable, but more storage.
- Import the party's daily statement and match it: independent check, but a batch process.

### D. A queue or outbox

**D1. Must items for one subject go out in order, and how with many claimers?** (P1-6)
- No order: simple and parallel, but receivers must reorder.
- Claim only the lowest pending sequence per subject: in order, but one stuck item blocks its
  subject.
- Partition subjects to one claimer each: ordered and parallel, but rebalancing is needed.

**D2. How long may an item live, how does its delay grow, and where are attempts counted?**
(P1-6, W5)
- In-memory counts, capped delay (today): cheap, but forgets on restart and is unsuitable for days.
- Stored attempt count and next-try time with exponential backoff: durable and visible, but a
  write per attempt.
- Tiered queues (fast, then slow, then dead): clear, but more moving parts.

**D3. Is the oldest item served first, and can one destination's backlog starve others?** (W5,
P1-6)
- Any order (today): maximum throughput, but unfair under backlog.
- Oldest first by an indexed time: fair, but a hot index.
- Fair share per destination: isolation, but more scheduling logic.

**D4. Can a person see, pause, retry or cancel one item, and is that recorded?** (P1-14)
- Raw SQL: no work, but risky and unrecorded.
- Admin routes that write audit rows: safe and traceable, but must be secured.
- A full operations console: friendly, but a product of its own.

**D5. Is "one item per cause, id computed from the cause" still right when a cause yields several
items, or an item comes from many causes?** (P1-1, P1-4)
- Id from the cause: no stored ids, but strictly one item per cause.
- Id from (cause, sequence) or (owner, period): many-to-one and one-to-many, but the sequence or
  period must be fixed durably first.
- A stored random id written with the cause: flexible, and still safe because it is written in
  the same transaction.

### E. A front door

**E1. How many doors are there, and what happens to traffic while one restarts?** (W4, P1-12)
- One door (today): simple, but a single point of failure.
- Several doors behind DNS or a network balancer: no single point, but shared state (limits) must
  be split.
- A managed edge: elastic, but less control and an outside dependency.

**E2. Does the door's capacity grow when copies behind it are added?** (P1-11, W4)
- A fixed cap at the door: protects what is behind it, but a ceiling.
- More door threads or cores: easy, but bounded by one machine.
- Horizontal doors with a per-door share of the cap: scales, but the limits are approximate.

**E3. Who is the caller, and which records may it touch?** (P1-7, W12)
- No identity: simple, but anyone can act on anything.
- Keys checked at the door against a store: early rejection, but the door needs data.
- Keys checked in the service, with an ownership check on each record: precise, but costs every
  request.

**E4. Do limits apply per caller, or only per route?** (P1-7)
- Per route (today): protects the service, but one caller can starve others.
- Per caller at the door: fair, but needs identity at the door.
- Per caller in the service with quotas in a store: rich policies, but costlier.

**E5. When a copy stops on purpose, does the door stop sending to it first?** (P1-13, W8)
- Exit at once: fast, but refuses requests in flight.
- Fail the probe, wait out the probe interval, then exit: no refusals, but slower stops.
- Door-driven drain through an admin socket: precise, but couples to the door's API.

### F. A split of data across stores

**F1. Is the number of stores fixed by the placement rule?** (P1-11, P1-13, W2)
- Hash mod N (today): even spread, but N is frozen.
- Many fixed virtual buckets mapped to stores: stores can be added by moving buckets, at the cost
  of bucket bookkeeping.
- Consistent hashing: small moves, but uneven without care.

**F2. Is placement computed from the key alone, or kept in a directory?** (P1-12, P1-13)
- Computed: no lookup, but a key can never move.
- A directory: keys can move, but it is a critical store that must be cached and kept highly
  available.
- Computed with a directory of exceptions: cheap and movable, but two paths to keep right.

**F3. Can placement follow an attribute (country, mode, tenant)?** (P1-7, P1-12)
- Hash only: even, but no residency or isolation.
- Attribute first, then hash within it: residency and isolation, but uneven sizes.
- A separate deployment per attribute: strong isolation, but more stacks to run.

**F4. Does every request carry the key that picks the store, or must some fan out?** (W3, P1-11)
- Fan out on a miss (today): no change to callers, but cost grows with the store count.
- Put the key in the path or the id: one store per request, but changes the API or id format.
- A global index from id to store: one hop, but one more store to keep right.

**F5. Which questions need all stores at once, and where are they answered?** (P1-4, P1-10)
- Sum on read across stores: no extra writes, but availability is that of all stores.
- Aggregate into an owner store by outbox: one place to read, but eventually consistent.
- A separate reporting store: heavy queries off the hot path, but behind in time.

### G. Copies of a store, and losing a site

**G1. How many copies of each store, where, and who decides which is in charge?** (P1-12, W1)
- One copy (today): no split-brain, but data dies with the disk.
- Primary with synchronous replica and fenced failover: little loss, but slower commits and
  failover tooling.
- Consensus-replicated store: automatic and safe, but more latency and complexity.

**G2. Where do backups go, how is a restore proven, and can a routine command delete the data?**
(W1)
- No backups: nothing to run, and nothing to restore.
- Continuous archiving with point-in-time restore, tested regularly: recoverable, but storage and
  drills.
- Snapshots of named, protected volumes: simple, but coarse recovery points.

**G3. When a whole site is lost, which writes may be lost?** (P1-12)
- Accept loss since the last copy: cheap, but money records can vanish.
- Synchronous cross-site commit for money: nothing lost, but latency on every write.
- Home site per key, with asynchronous replicas and reconciliation: fast local writes, but a
  recovery process for lost writes.

### H. Seeing and steering a running system

**H1. What does each part count and expose, and who looks?** (P1-14, W11)
- Logs of state changes only (today): quiet, but blind to rates and latencies.
- Metrics per part (queue depths, refusals by reason, lag, backlog age): cheap and graphable, but
  needs a collector.
- Full request logs: complete, but costly at volume.

**H2. Can one request be followed across parts by an id that travels with it?** (P1-14)
- No id: nothing to build, but following one payment is guesswork.
- A request id set at the door, passed on and logged: cheap, but manual correlation.
- Distributed tracing: timelines across parts, but needs instrumentation and sampling.

**H3. Which conditions page a person rather than only flip a health check?** (W11)
- One health yes or no (today): simple, but no warning before failure.
- Alerts on guarantees (freshness, oldest owed row, refusal rate): early warning, but thresholds
  must be tuned.
- Error budgets per guarantee: balances speed and safety, but needs history.

**H4. Which configuration differs per customer, and where does it live so every copy reads the
same?** (P1-7, P1-8)
- Files baked into the build: simple, but a deploy per change.
- A configuration store read with a short cache: live changes, but every copy depends on it and
  sees changes late.
- Configuration carried in the data rows: consistent with the data, but makes rows wider.

---

**Count:** Part 3 holds **43 questions**: A 12, B 4, C 5, D 5, E 5, F 5, G 3, H 4.
