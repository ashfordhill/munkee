# Questions for Sample System

The design at revision 52 (blueprint version 3) leaves 48 questions open that a builder would otherwise have to guess: 8 for the whole design, 31 for single pieces and 9 for links. Each is asked once, under the piece it is about; "with" names the other end of a link. 1 more is answered by settings in the design and listed at the end to be confirmed.

## The whole design

- **`stop-time`** How long may a copy of each part listed take to finish what it has in hand after it is told to stop, and does it stop being sent new work before it stops?
  - Why it matters: With no figure a stopping copy is cut off in the middle of its work or waited for without end, and while new work still reaches it every stop shows as refused requests.
  - A complete answer: A time in seconds, the same for every part listed unless one is named with a time of its own, and one of the choices.
  - Choices:
    - Nothing is told: the copy stops when its time is up. Fits when callers retry whatever is refused and stops are rare; stops are quick, but work sent to the copy while it stops is refused.
    - It first reports that it is not ready, waits until that is noticed, then stops. Fits when no request may be refused at a stop; each stop takes longer by the time the piece that shares out work needs to notice.
    - The piece that shares out work is told to drain the copy before it stops. Fits when stops must be quick and clean at once; it ties stopping to that piece's own controls.
  - Concerns: Service A, Service B and Worker A.
  - Needed by: `stop-finishes-requests`.
- **`dead-copy`** How soon must requests stop going to a copy that died without warning, and is a request that never reached it sent to another copy or failed back to its caller?
  - Why it matters: Until a dead copy is noticed its share of all requests fails, so the failed share over that time is one in however many copies were running.
  - A complete answer: A time in seconds, and one of the choices.
  - Choices:
    - Sent to another copy. Fits when the piece that shares out requests can tell that the request never arrived, so that nothing is done twice.
    - Failed back to the caller. Fits when that cannot be told, or when every caller already retries under a request identity.
  - Concerns: Service A and Service B.
  - Needed by: `dead-copy-stops-getting-requests`.
- **`request-identity-memory`** What gives a request or a message that changes something its identity, and for how long does a service remember it, so that a repeat gets the first answer instead of making the change again?
  - Why it matters: An identity worked out from the wrong thing merges changes that differ or keeps repeats of one change apart, and one remembered too briefly lets a late retry make the change a second time, while one kept for ever grows with every request made.
  - A complete answer: One of the choices, the field that carries the identity, and a time in hours or days, longer than the longest time any caller goes on retrying.
  - Choices:
    - A key the caller sends with the request. Fits when every caller keeps one key for all attempts at one change; nothing is stored before the request, but every caller must send it.
    - Worked out from its cause (the record and the change). Fits when each cause leads to exactly one change; no identity is stored, but one cause can never lead to two changes.
    - Worked out from its cause and a sequence or a period. Fits when one cause leads to several changes or one change gathers several causes; the sequence or period must be saved before the first attempt.
    - A random identity saved with its cause, in the same transaction. Fits when causes and changes do not map one to one; flexible and still safe, at the cost of one more stored field.
  - Concerns: Service A.
  - Needed by: `repeated-request-once`.
- **`watching`** What does each part count and expose, how is one request followed across parts, and which conditions page a person rather than only fail a health check?
  - Why it matters: With only logs of changes and one health check nobody sees rates, delays or backlogs grow, and the first warning of a failure is the failure itself.
  - A complete answer: One of the choices; the measures each part exposes (queue depths, refusals by reason, delays, the age of the oldest waiting work); the identity that follows a request; and each condition that pages a person, with its threshold.
  - Choices:
    - Logs of state changes and one health check. Fits when failures will be noticed by other means; quiet and cheap, but blind to rates, delays and slow decline.
    - Measures from each part, a request identity set at the way in and logged by every part, and alerts on what the design promises. Fits when someone must hear of trouble before users do; cheap to graph and to follow by hand, but it needs a collector and thresholds that are tuned.
    - Tracing across parts, and an error budget for each promise. Fits when many parts serve one request and speed of change must be weighed against safety; timelines across parts, but it needs instrumentation, sampling and history.
    - Full logs of every request. Fits when every request must be found again later; complete, but costly at volume.
- **`shared-rules`** Which rules and settings must every copy of every part read alike (a lock key, how data is placed, a limit, a setting that differs from one caller to another), where do they live, and how do they change while old and new builds run at once?
  - Why it matters: A rule that two builds read differently lets their copies miss each other's locks or send a record to two places, and a setting kept in the build changes only with a release.
  - A complete answer: Each such rule or setting, or 'none', with one of the choices.
  - Choices:
    - Built into the release, frozen or changed only with every copy stopped. Fits when such rules change rarely; simple, but a release for each change and a stop when a rule changes.
    - A store of settings, read with a short cache. Fits when settings change often or differ by caller; live changes, but every copy depends on that store and sees a change late.
    - Carried in the data (a lock key column, settings on the record). Fits when a rule must stay true for the records it was applied to; consistent across builds, but rows are wider and each use costs a read.
- **`shape-changes`** Who changes the shape of the tables in the databases listed, with what rights, and how do old and new builds work side by side while a change rolls out?
  - Why it matters: When each copy changes the tables as it starts two builds race each other, and a change that old code cannot read breaks every copy not yet replaced.
  - A complete answer: One of the choices, the same for every database listed unless one is named with its own: the part or step that changes the tables, the rights it runs with, and how a change is split so that old and new builds both work.
  - Choices:
    - Each copy changes the tables as it starts. Fits when only one copy of one build ever runs at a time; nothing to run, but copies of two builds race and may undo each other.
    - A separate step run once for each release, adding first and removing only once old builds are gone. Fits when copies of two builds overlap; safe and easy to review, but it needs a release pipeline.
    - Code paths chosen by version or by a flag. Fits when a change must roll out gradually; rollouts are smooth, but code for both shapes stays until it is removed.
  - Concerns: Database A and Database B.
- **`backups`** Where do the backups of the stores listed go, how is it proven that they can be restored, and can a routine command delete their data?
  - Why it matters: Copies follow every change, a deletion too, so without a backup that has been restored at least once a mistake or a bad release can lose the data for good.
  - A complete answer: One of the choices, the same for every store listed unless one is named with its own: where backups are kept, how far back a restore can reach, how often a restore is tried, and what keeps a routine command from deleting the data.
  - Choices:
    - No backups. Fits when every store listed can be rebuilt from elsewhere; nothing to run, and nothing to restore.
    - A continuous archive that can be restored to any moment, with restores tried on a schedule. Fits when the data cannot be rebuilt; it recovers up to just before a mistake, at the cost of storage and of the drills.
    - Snapshots of named, protected volumes. Fits when losing what changed since the last snapshot is acceptable; simple, but the points it can return to are far apart.
  - Concerns: Database A and Database B.
- **`units-and-facts`** Is each number stored in the databases listed kept with its unit, and when a value depends on an outside fact at that moment (a rate, a score), is that fact stored with it?
  - Why it matters: A number with an implied unit needs a migration the day a second unit arrives, and a value whose outside fact is looked up again later can be neither reproduced nor explained.
  - A complete answer: One of the choices, the same for every database listed unless one is named with its own, with the numbers that carry a unit and the outside facts that values depend on, or 'none'.
  - Choices:
    - One implied unit, and facts looked up again when needed. Fits when there will only ever be one unit and nobody must explain an old value; nothing extra is stored, but either change later needs a migration.
    - The unit beside every number, and the facts stored on the record. Fits when units may differ or old values must be explained; explicit and reproducible, but rows are wider and every sum is grouped by unit.
    - A typed value (number and unit) in the code and in the stores, with a reference to a table of facts that never changes. Fits when mixing up units must be impossible; compact and hard to misuse, but more work everywhere, and the table of facts may only grow.
  - Concerns: Database A and Database B.

## Service B (service)

- **`way-in-limits`** Which kinds of request come in through Service B, how many of each must be carried at the busiest, what is the limit for each and does it count each caller apart, and is the excess refused at Service B or further in?
  - Why it matters: When kinds of request or callers share one limit a burst from one makes the others late, and excess that is refused only further in has already cost every piece it passed through.
  - A complete answer: For each kind of request: the load at the busiest (requests a second and the size of a burst), its limit, whether it counts each caller apart and what tells callers apart, and the piece that refuses the excess.
  - Choices:
    - A limit for each kind of request, refused at the way in. Fits when callers are few or trusted; it protects every piece behind Service B, but one caller can use up a limit that all callers share.
    - A limit for each caller, refused at the way in. Fits when no caller may starve the others; Service B must then know who is calling.
    - A limit for each caller, kept by the service in a store. Fits when limits differ from one caller to another; the rules can be richer, but every request costs a read of that store.
    - Refused further in, by the service that does the work. Fits only when a single kind of request comes in and nothing between Service B and that service can run out first.
  - Needed by: `excess-refused-at-the-way-in`.
- **`caller-identity`** How does Service B or the part behind it learn who is calling, and what keeps each caller to the records it may touch?
  - Why it matters: With no identity anyone can act on anything, and a check made only at the door still lets a known caller reach records that are not its own.
  - A complete answer: One of the choices, what proves who a caller is, and where the owner of each record is checked, or why every caller may touch every record.
  - Choices:
    - No identity. Fits when everything behind Service B is public and the same for everyone; nothing to build, but anyone can act on anything.
    - Keys checked at Service B against a store. Fits when unknown callers should be refused early; it spares every piece behind, but Service B needs that store.
    - Keys checked in the service, with an owner check on each record. Fits when callers may touch only their own records; precise, but every request costs the check.
- **`service-limits`** How long may one request to Service B run, how many requests may one copy of it handle at once, and how many copies may run?
  - Why it matters: Unset, a slow dependency holds requests open without end, a burst is taken in until memory runs out, and no pool or limit elsewhere can be sized against the number of copies.
  - A complete answer: A time in milliseconds, a number of requests at once for one copy, and the largest number of copies.
  - The design already says: a request to Service B may run 1000 ms; one copy of Service B handles 1000 requests at once.
  - Needed by: `copies-no-private-state`, `request-time-limit`, `refuse-when-full`.
- **`read-promise`** (with Database A) How old may what Service B reads from Database A be, does Service B keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?
  - Why it matters: Unstated, a reader stalls behind heavy writes, shows a user data that misses the change they have just made, or keeps a copy that grows with the data, and nobody can say whether a measured delay is a fault.
  - A complete answer: An age with its unit, one of the choices, a time in milliseconds, and the list of reads that must be up to date, or 'none'; for a copy that follows changes, where its place in them is kept (in memory, in Database A for each reader, or in a log that others may read too).
  - Choices:
    - No copy: every read goes to Database A. Fits when Database A can carry every read; nothing to keep in step, but every read makes a trip and may wait behind writes.
    - A copy of what was read lately, filled on a miss. Fits when the same records are read again and again; memory stays bounded, but misses go to Database A and what they cost must be capped.
    - A full copy in each copy of Service B. Fits when reads must be fastest and the data stays small; memory and start time grow with the data, and a place in the changes kept only in memory means a rebuild at every restart.
    - A part of the data in each copy of Service B, chosen by key. Fits when the data outgrows one copy's memory; it scales, but whatever sends requests to Service B must route them by key.
  - The design already says: Read replicas of Database A: 1.
  - Needed by: `read-own-change-on-replica`, `reader-not-held-up-by-writer`.
- **`read-promise`** (with Database B) How old may what Service B reads from Database B be, does Service B keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?
  - Why it matters: Unstated, a reader stalls behind heavy writes, shows a user data that misses the change they have just made, or keeps a copy that grows with the data, and nobody can say whether a measured delay is a fault.
  - A complete answer: An age with its unit, one of the choices, a time in milliseconds, and the list of reads that must be up to date, or 'none'; for a copy that follows changes, where its place in them is kept (in memory, in Database B for each reader, or in a log that others may read too).
  - Choices:
    - No copy: every read goes to Database B. Fits when Database B can carry every read; nothing to keep in step, but every read makes a trip and may wait behind writes.
    - A copy of what was read lately, filled on a miss. Fits when the same records are read again and again; memory stays bounded, but misses go to Database B and what they cost must be capped.
    - A full copy in each copy of Service B. Fits when reads must be fastest and the data stays small; memory and start time grow with the data, and a place in the changes kept only in memory means a rebuild at every restart.
    - A part of the data in each copy of Service B, chosen by key. Fits when the data outgrows one copy's memory; it scales, but whatever sends requests to Service B must route them by key.
  - Needed by: `reader-not-held-up-by-writer`, `background-data-may-lag`.

## Cache A (cache)

- **`ready-made-part`** Which product is Cache A, what processor and memory allowance does it get, and what load must it carry on that allowance?
  - Why it matters: Products that do the same job can differ by a factor of two in processor time for one request, so an unmeasured choice can halve what the whole system carries before Cache A runs out.
  - A complete answer: The product and its version, a processor and memory allowance, and the load at the busiest (requests, messages or connections a second).
  - The design already says: the engine of Cache A is set to redis-compatible; the provider of Cache A is set to self-hosted.
  - Needed by: `ready-made-part-carries-its-load`.
- **`cache-contract`** How old may an entry in Cache A be, is it removed when what it copies changes or left to run out, and how long is Cache A waited for before the store behind it is asked instead?
  - Why it matters: Unstated, a change stays invisible for a full lifetime with nobody able to say whether that is a fault, and a slow cache adds its whole delay to every request it was meant to speed up.
  - A complete answer: An age in seconds, one of the choices, and a time in milliseconds.
  - Choices:
    - Left to run out. Fits when being out of date for one lifetime harms nobody.
    - Removed by the writer when the record changes. Fits when a change must show sooner than a lifetime and the writer can reach Cache A.
    - Stored under a new key for each version. Fits when readers can learn the current version cheaply.
  - The design already says: entries in Cache A live 300 s; Reader A keeps an entry for 300 s.
  - Needed by: `cache-is-only-a-copy`, `cache-fill-never-goes-back`, `every-entry-expires`.

## Database A (database)

- **`ready-made-part`** Which product is Database A, what processor and memory allowance does it get, and what load must it carry on that allowance?
  - Why it matters: Products that do the same job can differ by a factor of two in processor time for one request, so an unmeasured choice can halve what the whole system carries before Database A runs out.
  - A complete answer: The product and its version, a processor and memory allowance, and the load at the busiest (requests, messages or connections a second).
  - The design already says: the engine of Database A is set to postgresql; the provider of Database A is set to self-hosted.
  - Needed by: `ready-made-part-carries-its-load`.
- **`database-connections`** For each service that uses Database A, how many connections may one copy hold, how long may a query run, and how long may a request wait for a connection?
  - Why it matters: Pools sized one service at a time add up past what Database A accepts, which shows as refused connections once every copy is busy, and a query with no limit holds its connection and its locks for as long as it likes.
  - A complete answer: For each service listed: a number of connections for one copy, how many copies may run where that is not already said, and two times in milliseconds.
  - The design already says: Loader A holds 10 connections; a query from Loader A may run 2000 ms; Store A holds 20 connections; a query from Store A may run 1500 ms.
  - Concerns: Service B › Loader A and Service A › Store A.
  - Needed by: `query-time-limit`, `connection-wait-bounded`.
- **`write-growth`** When more copies of the parts that write to Database A run, what carries the extra writes?
  - Why it matters: If every write goes through one primary of a fixed size, more copies of the writers add no capacity, and the first peak beyond that primary slows or stops every write at once.
  - A complete answer: One of the choices; for the first, a reckoning of the writes a second at the busiest against what one primary carries at its allowance; for the others, what is split or grown, and by what.
  - Choices:
    - One primary is enough. Fits when a reckoning shows the stated peak fits one primary at its allowance with room to spare; the answer gives that reckoning.
    - The data split by a key across several stores. Fits when writes outgrow one store and most writes touch one key; it costs reads that span stores, and moving data when a store is added.
    - A store that grows by itself (several nodes, no single primary). Fits when writes must grow without a split in the design; it costs latency, a product to depend on and harder operations.
  - Concerns: Service A.
- **`primary-stops`** How many copies of Database A are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?
  - Why it matters: With one copy every write stops when it stops and a lost disk loses the data, and with copies whose promotion nobody planned a failover loses the last writes or lets two copies take writes at once.
  - A complete answer: One of the choices; how many copies there are and whether any is in another site; what promotes a copy and how soon, and how the old one is kept from taking writes when it returns; how long writes are refused and what callers see meanwhile; and which acknowledged writes may be lost when the one in charge stops, and when a whole site is lost.
  - Choices:
    - One copy: writes and reads wait until it is back. Fits when a short outage is acceptable and the data can be restored from elsewhere; nothing to run, but a lost disk loses the data.
    - Asynchronous copies, one promoted when the one in charge stops. Fits when writes must stay fast and losing the last few at a failover is acceptable; it needs something that promotes a copy and fences off the old one.
    - Synchronous copies, one promoted when the one in charge stops. Fits when nothing acknowledged may be lost; every write waits for a copy, and with a single copy writes stop when it stops unless any one of several may confirm.
    - No single one in charge: several nodes agree on each write. Fits when writes must go on while most nodes are up; it costs latency on every write, a product to depend on and harder operations.
  - The design already says: Read replicas of Database A: 1.
- **`round-trips`** How many round trips to Database A may one step of handling a request or a message take?
  - Why it matters: A step sent one statement at a time costs several times the round trips of the same step sent as one call, and on a small allowance Database A then sets the limit of the whole system.
  - A complete answer: A number, for each service listed if they differ; a step that needs more is drawn again or named as an exception.
  - Concerns: Service A and Service B.
  - Needed by: `few-round-trips-for-a-step`.
- **`record-history`** Does a record in Database A keep what happened to it or only what it is now, and can events attach to it after it has reached a final state?
  - Why it matters: A record that is overwritten keeps no history, so nobody can audit or replay it, and a fixed set of final states leaves no place for an event that comes later or happens in parts.
  - A complete answer: One of the choices, for each kind of record in Database A where they differ, and the events that may come after a record has ended, or 'none'.
  - Choices:
    - Overwrite the current state, with a fixed set of final states. Fits when nobody needs to know how a record got where it is and nothing happens to it once it ends; simple and small, but history is lost.
    - The current state plus a history written in the same transaction. Fits when the current state is read most and the history now and then; it doubles the writes, and the two can drift apart.
    - Later events as records of their own, with the parent's state worked out from them. Fits when events can come after the end, in parts or more than once; flexible, but more joins and more rules to keep true.
    - Only entries that are added and never changed, with the current state worked out or kept as a copy. Fits when every change must be audited or replayed; complete, but reads cost more and need snapshots or projections.
  - Concerns: Service A.
- **`row-growth`** How long are rows kept in Database A, where do old ones go, and how does the cost of each repeated scan of it grow as it fills?
  - Why it matters: Rows that are never moved make every index, scan and backup grow without end, and a repeated scan with no index costs more on every run until it is the busiest thing Database A does.
  - A complete answer: One of the choices, the age at which rows leave for each kind of record, and for each repeated scan (a sweep, a poll) the index it uses, or how changes are sent to it instead.
  - Choices:
    - Everything kept in one table. Fits when the rows that will ever exist stay few; simple until indexes and upkeep start to hurt.
    - Split by time, the oldest parts dropped or archived. Fits when old rows are rarely read; pruning is cheap, but queries must know the parts.
    - Moved to cheaper storage or a warehouse. Fits when old rows must be kept but are rarely needed; cheap at scale, but old data is slower to reach.
- **`data-split`** If the data of Database A is split across several stores, what picks a record's store, can stores be added and records moved, does every request carry what picks its store, and which reads need every store?
  - Why it matters: A rule that ties records to a fixed count of stores freezes that count, a request that does not carry the key that picks its store must ask every store, and a read that needs every store is only as available as all of them together.
  - A complete answer: One of the choices; the key that picks a store, and whether it is also the key that makes a request unique; how a request finds its store (the key in its address or its identity, or a lookup); what is kept together because it changes together; and each read that needs every store, or 'none', with where it is answered: by asking every store (all or nothing, or a partial answer marked as such, which every caller must handle), from an owner store fed through an outbox, or from a separate store for reports (both of which lag behind).
  - Choices:
    - A hash of the key over a fixed count of stores. Fits when the count will never change; even spread and no lookup, but the count is frozen and a record can never move.
    - Many fixed buckets, each mapped to a store. Fits when stores must be added later; stores are added by moving buckets, at the cost of keeping the map of buckets.
    - Consistent hashing. Fits when stores come and go often; adding one moves little data, but the spread is uneven without care.
    - A directory from key to store. Fits when single records or groups must move; any record can move, but the directory is a critical store that must be cached and always reachable.
    - An attribute first (a region, a tenant, a kind of owner), then one of the others within it. Fits when data must stay in one place or owners must be kept apart; residency and isolation, but uneven sizes, and a change between owners in different stores needs a saga or an outbox.

## Database B (database)

- **`ready-made-part`** Which product is Database B, what processor and memory allowance does it get, and what load must it carry on that allowance?
  - Why it matters: Products that do the same job can differ by a factor of two in processor time for one request, so an unmeasured choice can halve what the whole system carries before Database B runs out.
  - A complete answer: The product and its version, a processor and memory allowance, and the load at the busiest (requests, messages or connections a second).
  - The design already says: the engine of Database B is set to postgresql; the provider of Database B is set to self-hosted.
  - Needed by: `ready-made-part-carries-its-load`.
- **`database-connections`** For each service that uses Database B, how many connections may one copy hold, how long may a query run, and how long may a request wait for a connection?
  - Why it matters: Pools sized one service at a time add up past what Database B accepts, which shows as refused connections once every copy is busy, and a query with no limit holds its connection and its locks for as long as it likes.
  - A complete answer: For each service listed: a number of connections for one copy, how many copies may run where that is not already said, and two times in milliseconds.
  - Concerns: Service B › Loader B and Worker A › Store B.
  - Needed by: `query-time-limit`, `connection-wait-bounded`.
- **`write-growth`** When more copies of the parts that write to Database B run, what carries the extra writes?
  - Why it matters: If every write goes through one primary of a fixed size, more copies of the writers add no capacity, and the first peak beyond that primary slows or stops every write at once.
  - A complete answer: One of the choices; for the first, a reckoning of the writes a second at the busiest against what one primary carries at its allowance; for the others, what is split or grown, and by what.
  - Choices:
    - One primary is enough. Fits when a reckoning shows the stated peak fits one primary at its allowance with room to spare; the answer gives that reckoning.
    - The data split by a key across several stores. Fits when writes outgrow one store and most writes touch one key; it costs reads that span stores, and moving data when a store is added.
    - A store that grows by itself (several nodes, no single primary). Fits when writes must grow without a split in the design; it costs latency, a product to depend on and harder operations.
  - Concerns: Worker A.
- **`primary-stops`** How many copies of Database B are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?
  - Why it matters: With one copy every write stops when it stops and a lost disk loses the data, and with copies whose promotion nobody planned a failover loses the last writes or lets two copies take writes at once.
  - A complete answer: One of the choices; how many copies there are and whether any is in another site; what promotes a copy and how soon, and how the old one is kept from taking writes when it returns; how long writes are refused and what callers see meanwhile; and which acknowledged writes may be lost when the one in charge stops, and when a whole site is lost.
  - Choices:
    - One copy: writes and reads wait until it is back. Fits when a short outage is acceptable and the data can be restored from elsewhere; nothing to run, but a lost disk loses the data.
    - Asynchronous copies, one promoted when the one in charge stops. Fits when writes must stay fast and losing the last few at a failover is acceptable; it needs something that promotes a copy and fences off the old one.
    - Synchronous copies, one promoted when the one in charge stops. Fits when nothing acknowledged may be lost; every write waits for a copy, and with a single copy writes stop when it stops unless any one of several may confirm.
    - No single one in charge: several nodes agree on each write. Fits when writes must go on while most nodes are up; it costs latency on every write, a product to depend on and harder operations.
- **`round-trips`** How many round trips to Database B may one step of handling a request or a message take?
  - Why it matters: A step sent one statement at a time costs several times the round trips of the same step sent as one call, and on a small allowance Database B then sets the limit of the whole system.
  - A complete answer: A number, for each service listed if they differ; a step that needs more is drawn again or named as an exception.
  - Concerns: Service B and Worker A.
  - Needed by: `few-round-trips-for-a-step`.
- **`record-history`** Does a record in Database B keep what happened to it or only what it is now, and can events attach to it after it has reached a final state?
  - Why it matters: A record that is overwritten keeps no history, so nobody can audit or replay it, and a fixed set of final states leaves no place for an event that comes later or happens in parts.
  - A complete answer: One of the choices, for each kind of record in Database B where they differ, and the events that may come after a record has ended, or 'none'.
  - Choices:
    - Overwrite the current state, with a fixed set of final states. Fits when nobody needs to know how a record got where it is and nothing happens to it once it ends; simple and small, but history is lost.
    - The current state plus a history written in the same transaction. Fits when the current state is read most and the history now and then; it doubles the writes, and the two can drift apart.
    - Later events as records of their own, with the parent's state worked out from them. Fits when events can come after the end, in parts or more than once; flexible, but more joins and more rules to keep true.
    - Only entries that are added and never changed, with the current state worked out or kept as a copy. Fits when every change must be audited or replayed; complete, but reads cost more and need snapshots or projections.
  - Concerns: Worker A.
- **`row-growth`** How long are rows kept in Database B, where do old ones go, and how does the cost of each repeated scan of it grow as it fills?
  - Why it matters: Rows that are never moved make every index, scan and backup grow without end, and a repeated scan with no index costs more on every run until it is the busiest thing Database B does.
  - A complete answer: One of the choices, the age at which rows leave for each kind of record, and for each repeated scan (a sweep, a poll) the index it uses, or how changes are sent to it instead.
  - Choices:
    - Everything kept in one table. Fits when the rows that will ever exist stay few; simple until indexes and upkeep start to hurt.
    - Split by time, the oldest parts dropped or archived. Fits when old rows are rarely read; pruning is cheap, but queries must know the parts.
    - Moved to cheaper storage or a warehouse. Fits when old rows must be kept but are rarely needed; cheap at scale, but old data is slower to reach.
- **`data-split`** If the data of Database B is split across several stores, what picks a record's store, can stores be added and records moved, does every request carry what picks its store, and which reads need every store?
  - Why it matters: A rule that ties records to a fixed count of stores freezes that count, a request that does not carry the key that picks its store must ask every store, and a read that needs every store is only as available as all of them together.
  - A complete answer: One of the choices; the key that picks a store, and whether it is also the key that makes a request unique; how a request finds its store (the key in its address or its identity, or a lookup); what is kept together because it changes together; and each read that needs every store, or 'none', with where it is answered: by asking every store (all or nothing, or a partial answer marked as such, which every caller must handle), from an owner store fed through an outbox, or from a separate store for reports (both of which lag behind).
  - Choices:
    - A hash of the key over a fixed count of stores. Fits when the count will never change; even spread and no lookup, but the count is frozen and a record can never move.
    - Many fixed buckets, each mapped to a store. Fits when stores must be added later; stores are added by moving buckets, at the cost of keeping the map of buckets.
    - Consistent hashing. Fits when stores come and go often; adding one moves little data, but the spread is uneven without care.
    - A directory from key to store. Fits when single records or groups must move; any record can move, but the directory is a critical store that must be cached and always reachable.
    - An attribute first (a region, a tenant, a kind of owner), then one of the others within it. Fits when data must stay in one place or owners must be kept apart; residency and isolation, but uneven sizes, and a change between owners in different stores needs a saga or an outbox.

## Service A (service)

- **`way-in-limits`** Which kinds of request come in through Service A, how many of each must be carried at the busiest, what is the limit for each and does it count each caller apart, and is the excess refused at Service A or further in?
  - Why it matters: When kinds of request or callers share one limit a burst from one makes the others late, and excess that is refused only further in has already cost every piece it passed through.
  - A complete answer: For each kind of request: the load at the busiest (requests a second and the size of a burst), its limit, whether it counts each caller apart and what tells callers apart, and the piece that refuses the excess.
  - Choices:
    - A limit for each kind of request, refused at the way in. Fits when callers are few or trusted; it protects every piece behind Service A, but one caller can use up a limit that all callers share.
    - A limit for each caller, refused at the way in. Fits when no caller may starve the others; Service A must then know who is calling.
    - A limit for each caller, kept by the service in a store. Fits when limits differ from one caller to another; the rules can be richer, but every request costs a read of that store.
    - Refused further in, by the service that does the work. Fits only when a single kind of request comes in and nothing between Service A and that service can run out first.
  - Needed by: `excess-refused-at-the-way-in`.
- **`caller-identity`** How does Service A or the part behind it learn who is calling, and what keeps each caller to the records it may touch?
  - Why it matters: With no identity anyone can act on anything, and a check made only at the door still lets a known caller reach records that are not its own.
  - A complete answer: One of the choices, what proves who a caller is, and where the owner of each record is checked, or why every caller may touch every record.
  - Choices:
    - No identity. Fits when everything behind Service A is public and the same for everyone; nothing to build, but anyone can act on anything.
    - Keys checked at Service A against a store. Fits when unknown callers should be refused early; it spares every piece behind, but Service A needs that store.
    - Keys checked in the service, with an owner check on each record. Fits when callers may touch only their own records; precise, but every request costs the check.
- **`outside-call`** (with External A) How long does Service A wait for External A, how many calls to it may be waiting at once and how many a second may all copies of Service A make together, and what becomes of the work in hand when External A does not answer in time?
  - Why it matters: With no limit calls pile up behind a slow outside party until Service A answers nothing at all, a limit counted in each copy grows with the number of copies, and with no decided answer each code path fails in its own way.
  - A complete answer: A time in milliseconds, a number of calls at once, a rate for all copies together (and for each destination where they differ), whether the call is made before, inside or after the step that saves the change it belongs to, and one of the choices.
  - Choices:
    - It fails in a way that can be tried again. Fits when the work cannot be done without External A; nothing is decided blind, but slowness at External A becomes refusals.
    - It goes on without that part. Fits when External A only adds to a result that is still of use without it; nothing waits, but the result is decided with less to go on.
    - It is accepted, and the call is made later. Fits when nobody needs the result at once and the call can safely be made afterwards; the answer is quick, but the work needs a pending state and a way back if the call fails.
    - It is held for a person to decide. Fits when neither refusing nor going on without External A is acceptable; it needs a pending state and someone who looks.
  - The design already says: Service A waits 800 ms for External A.
  - Needed by: `outside-call-bounded`.
- **`outside-repeat`** (with External A) Does External A recognise a repeated call by an identity that Service A sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?
  - Why it matters: Without either a call that timed out is made twice or silently missed, and unless answers that mean never are told from those that mean not yet, work that can never succeed is tried for ever where nobody sees it.
  - A complete answer: One of the choices; how many further attempts a call that changes something may have, and over how long; which answers mean never; where work that can never succeed is put for a person; and what of each answer is kept (only success or failure, the reference and the answer for each attempt, or a match against what External A itself reports it did).
  - Choices:
    - It recognises a repeat. Then a call whose outcome is unknown is repeated under the same identity.
    - It can be asked. Then Service A asks for the outcome before it reports or repeats anything.
    - Both. Then Service A asks first, and repeats under the same identity only when nothing was done or no answer comes.
    - Neither. Then a call that changes something is never retried, and one whose outcome is unknown is handed to a person.
  - The design already says: further attempts allowed from Service A to External A: 2; Service A waits 200 ms between tries to External A.
  - Needed by: `outside-outcome-unknown`.
- **`own-logic-waits`** Which steps of Service A wait, time out or act later, which records it writes change as time passes with nobody calling, and for each: how long, in which store is it kept, which part makes the change, and which part's clock decides that the time has come?
  - Why it matters: A wait that nobody listed ends up as a timer in one copy's memory, so the first restart shows it as work that never finishes or a deadline that never comes, and times taken from different clocks put a record on either side of a cut-off.
  - A complete answer: A list with, for each step or record, the time and its unit, the store that keeps what is waited for, one of the choices, and the part whose clock stamps it and decides when a day or a deadline ends (a caller's clock cannot be trusted, and the clocks of two stores differ); or 'none'.
  - Choices:
    - Checked when next touched. Fits when a record past its time may show its old state until someone reads it; there is no sweep, but whatever it holds stays held until then.
    - A scheduled sweep that takes the same locks as other writers. Fits when the change must happen on time; it is one more writer, and each of its runs must be bounded.
    - A delayed message that comes back when the time is up. Fits when the time must be kept closely; it needs a queue that keeps delayed messages safely until then.
  - Concerns: Service A › Rules A and Database A.
  - Needed by: `later-work-outlives-the-copy`.

## Service A › Caller A (external-call module)

- **`breaker-numbers`** (with External A) After how many failed calls in a row does Caller A stop calling External A, and for how long before it lets a trial call through?
  - Why it matters: Too few and one slow moment cuts External A off, too many or too short a pause and callers go on waiting for failures that were already certain.
  - A complete answer: A number of failures and a time in seconds.
  - Needed by: `breaker-stops-calling`.

## Service A › Guard A (auth-guard module)

- **`withdrawn-sign-in`** (with Identity A) How soon after a sign-in is withdrawn must Guard A stop accepting its token: at once, or only when the token runs out?
  - Why it matters: Undecided, a blocked or signed-out user keeps full access for as long as their token lives, which can be hours.
  - A complete answer: One of the choices, and for the second how long a token may live.
  - Choices:
    - At once. Fits when a withdrawn user must lose access immediately; every request then depends on Identity A, or on a list of withdrawn tokens, being reachable.
    - When the token runs out. Fits when a short delay does no harm; tokens are then kept short-lived.
  - Needed by: `withdrawn-sign-in-stops-working`.

## Service A › Publisher A (event-publisher module)

- **`saved-message-delay`** How long may a message that Publisher A has saved wait before it is sent on?
  - Why it matters: Unstated, the delay is whatever the sending loop happens to be, and everything downstream is late by that much on every change.
  - A complete answer: A time in milliseconds or seconds.
  - Needed by: `change-and-message-together`.

## Identity A (identity)

- **`ready-made-part`** Which product is Identity A, what processor and memory allowance does it get, and what load must it carry on that allowance?
  - Why it matters: Products that do the same job can differ by a factor of two in processor time for one request, so an unmeasured choice can halve what the whole system carries before Identity A runs out.
  - A complete answer: The product and its version, a processor and memory allowance, and the load at the busiest (requests, messages or connections a second).
  - The design already says: the provider of Identity A is set to oidc.
  - Needed by: `ready-made-part-carries-its-load`.

## Queue A (queue, topic)

- **`ready-made-part`** Which product is Queue A, what processor and memory allowance does it get, and what load must it carry on that allowance?
  - Why it matters: Products that do the same job can differ by a factor of two in processor time for one request, so an unmeasured choice can halve what the whole system carries before Queue A runs out.
  - A complete answer: The product and its version, a processor and memory allowance, and the load at the busiest (requests, messages or connections a second).
  - Needed by: `ready-made-part-carries-its-load`.
- **`message-order`** Must messages on Queue A about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?
  - Why it matters: If order matters and nothing carries it, a late message overwrites a newer one and the two ends disagree until the next change, and if it does not matter, versions and one-at-a-time handling are cost with no gain.
  - A complete answer: One of the choices, and where order matters the field that names the thing and the field that orders its messages.
  - Choices:
    - Each message stands alone. Fits when a message reports something that happened and is complete in itself; messages are handled in any order and side by side.
    - Each message carries a version, and an older one is dropped. Fits when a message says what something now is, so that the latest one must win; any copy may take any message, but the receiver keeps the last version it applied.
    - A copy takes only the earliest waiting message about a thing. Fits when every message must be applied in turn; order holds whichever copy takes it, but one stuck message holds up all later ones about that thing.
    - Each thing belongs to one copy at a time (a partition). Fits when order and throughput both matter; work spreads over the copies, but things must be handed over when copies come and go.
  - Needed by: `older-message-does-not-win`.
- **`primary-stops`** How many copies of Queue A are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?
  - Why it matters: With one copy every write stops when it stops and a lost disk loses the data, and with copies whose promotion nobody planned a failover loses the last writes or lets two copies take writes at once.
  - A complete answer: One of the choices; how many copies there are and whether any is in another site; what promotes a copy and how soon, and how the old one is kept from taking writes when it returns; how long writes are refused and what callers see meanwhile; and which acknowledged writes may be lost when the one in charge stops, and when a whole site is lost.
  - Choices:
    - One copy: writes and reads wait until it is back. Fits when a short outage is acceptable and the data can be restored from elsewhere; nothing to run, but a lost disk loses the data.
    - Asynchronous copies, one promoted when the one in charge stops. Fits when writes must stay fast and losing the last few at a failover is acceptable; it needs something that promotes a copy and fences off the old one.
    - Synchronous copies, one promoted when the one in charge stops. Fits when nothing acknowledged may be lost; every write waits for a copy, and with a single copy writes stop when it stops unless any one of several may confirm.
    - No single one in charge: several nodes agree on each write. Fits when writes must go on while most nodes are up; it costs latency on every write, a product to depend on and harder operations.

## Worker A (worker)

- **`consumer-pace`** (with Queue A) How many messages from Queue A may Worker A work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?
  - Why it matters: With no share for each group, one busy group fills every place in a pass and the work of all the others waits for as long as that group stays busy.
  - A complete answer: A number at once, a number for one pass, one of the choices, what a group is in this design, and the largest share of a pass that one group may take.
  - Choices:
    - Any order. Fits when every message is served soon anyway; the most throughput, but under a backlog some messages wait far longer than others.
    - Oldest first. Fits when waiting times must stay fair; every claim reads an order by arrival, which must be indexed and is busy.
    - A fair share for each group. Fits when one group's backlog must not starve the others; groups are kept apart, at the cost of more scheduling.
  - The design already says: Consumer A works on 4 messages at once; Worker A is set to 8 at once.
  - Needed by: `burst-waits-in-queue`, `one-group-cannot-fill-a-pass`.
- **`failing-message`** (with Queue A) How many times, and over how long, does Worker A try a message from Queue A, how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?
  - Why it matters: With no end one bad message is tried for ever and holds up the rest, attempts counted only in memory start again at every restart, and with no hold time a slow attempt is handed to a second copy while the first is still at work.
  - A complete answer: A number of attempts and the longest time over which they are made, how the wait between them grows, a time in seconds for one attempt, which failures are not tried again, the place for set-aside messages (a queue in the design, or a store), and how a person sees, retries or drops one of them and whether that is recorded.
  - Choices:
    - Attempts counted in memory, with a capped wait. Fits when every attempt ends within minutes; it costs nothing, but a restart forgets the count and it cannot wait for days.
    - Attempts and the next try saved with the message, the wait growing each time. Fits when attempts may go on for hours or days; they survive restarts and can be seen, at the cost of a write for each attempt.
    - Tiers of queues: soon, then later, then set aside. Fits when quick and slow retries must not hold each other up; clear to watch, but more queues to run.
  - The design already says: Consumer A retries a message 5 times.
  - Needed by: `old-and-new-message-formats`, `failing-message-set-aside`, `attempt-ends-before-redelivery`.
- **`message-age`** (with Queue A) How old may a message from Queue A be when Worker A still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?
  - Why it matters: Judged by the wrong clock or at the wrong moment, the age is off by the time in transit or by the difference between two clocks, so good messages are dropped or stale ones acted on.
  - A complete answer: An age with its unit, or 'no limit'; one of the choices; what is done with an older message; and for how long handled messages are remembered.
  - Choices:
    - The publisher's clock, when the message is sent. Fits when the age that matters is that of the thing the message reports.
    - The clock of Queue A, when it accepts the message. Fits when the clocks of publishers cannot be trusted or compared.
    - The clock of Worker A, when it receives the message. Fits only when time spent waiting in Queue A does not count against the age.
  - The design already says: Queue A keeps messages for 86400 s.
  - Needed by: `handled-memory-outlasts-redelivery`, `burst-waits-in-queue`, `message-age-by-one-clock`.
- **`own-logic-waits`** Which steps of Worker A wait, time out or act later, which records it writes change as time passes with nobody calling, and for each: how long, in which store is it kept, which part makes the change, and which part's clock decides that the time has come?
  - Why it matters: A wait that nobody listed ends up as a timer in one copy's memory, so the first restart shows it as work that never finishes or a deadline that never comes, and times taken from different clocks put a record on either side of a cut-off.
  - A complete answer: A list with, for each step or record, the time and its unit, the store that keeps what is waited for, one of the choices, and the part whose clock stamps it and decides when a day or a deadline ends (a caller's clock cannot be trusted, and the clocks of two stores differ); or 'none'.
  - Choices:
    - Checked when next touched. Fits when a record past its time may show its old state until someone reads it; there is no sweep, but whatever it holds stays held until then.
    - A scheduled sweep that takes the same locks as other writers. Fits when the change must happen on time; it is one more writer, and each of its runs must be bounded.
    - A delayed message that comes back when the time is up. Fits when the time must be kept closely; it needs a queue that keeps delayed messages safely until then.
  - Concerns: Database B.

## Worker A › Task A (scheduled-task module)

- **`task-run`** How much work may one run of Task A take on, what is the most that one group (a tenant, a zone, a key) may have of it, and after how long is a run that has stalled taken over by another copy?
  - Why it matters: With no share for each group one busy group fills the run and the others wait a whole interval longer, and with no takeover time a stalled copy holds the run for good.
  - A complete answer: A number of items for one run, what a group is in this design, the largest share one group may take, and a time in seconds.
  - Needed by: `timer-one-copy-per-run`, `run-shared-between-groups`.

## Answered by settings already in the design

Confirm that each value was chosen: Munkee fills some settings in by itself when a module is added.

- **`service-limits`** for Service A: A request to Service A may run 3000 ms; one copy of Service A handles 200 requests at once; up to 4 copies of Service A may run.

