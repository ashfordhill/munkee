# Questions for Munkee 2.0: where they come from

Two sources. Both are generic: they are about kinds of part and connection, never about one kind
of system. Keep them that way in Munkee.

## 1. Scaling and losing a store (the owner's request)

In a recent pilot, a design sent every write through one database with a fixed count, so more
copies of the services in front of it added no capacity, and when its primary stopped every write
stopped. Nothing in Munkee asked about either. The owner wants every database, and every link
that writes to one, to settle these:

**S1. When more copies of the parts that write to {database} run, what carries the extra writes?**
- One primary is enough: fits when a reckoning shows the stated peak fits one primary at its
  allowance with room to spare; the answer gives that reckoning.
- The data split by a key across several stores: fits when writes outgrow one store and most
  writes touch one key; costs reads that span stores, and moving data when a store is added.
- A store that grows by itself (several nodes, no single primary): fits when writes must grow
  without a split in the design; costs latency, a product dependency and harder operations.

**S2. When the primary of {database} stops, what happens to writes, and to reads?**
- Writes refused until it is back: fits when a short outage is acceptable; the answer says how
  long, and what callers see meanwhile.
- A copy promoted to primary: the answer says by what, how soon, and how the old primary is kept
  from writing when it returns.
- No single primary: writes go on while most nodes are up.

**S3. Is {database} copied synchronously or asynchronously, and what may a failover lose?**
- No copy: nothing to run, and a lost disk loses the data.
- Asynchronous copies: fast writes, but the last writes before a failover may be lost.
- Synchronous copies: nothing acknowledged is lost, but every write waits for a copy, and with a
  single copy writes stop when it stops unless any one of several may confirm.

These three, and the review's G1 and G2 below, concern the same tiles: merge where they overlap.

## 2. The review's questions

A reviewer judged a finished design against how it would have to grow, and turned what it found
into the general questions below, each with the usual choices and their trade-offs, none called
right in general. Tags such as (P1-4) or (W6) point into the reviewer's own document and can be
ignored.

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
