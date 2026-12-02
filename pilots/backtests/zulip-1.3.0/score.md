# Zulip 1.3.0: did the design record point at what later went wrong?

Scored from `design.md`, `design-notes.md`, `history.md` and `history.json` in this folder only.

- **flagged**: a mark names the part and the kind of shortfall, or a question asks about exactly this shortfall and its answer shows the gap.
- **asked**: a question touches it, but nothing in the record shows the shortfall coming.
- **missed**: nothing in the marks or questions points at it.

## Totals

| flagged | asked | missed | total |
|---|---|---|---|
| 24 | 21 | 15 | 60 |

## By history class

| class | flagged | asked | missed |
|---|---|---|---|
| 1 Growth | 5 | 2 | 2 |
| 2 Losing a part | 5 | 3 | 1 |
| 3 Overload | 1 | 4 | 1 |
| 4 Time | 2 | 3 | 0 |
| 5 Once only | 3 | 2 | 4 |
| 6 Change | 2 | 3 | 1 |
| 7 Seeing and steering | 3 | 1 | 1 |
| 9 Fitting the box | 2 | 1 | 5 |
| new: Keeping data | 1 | 2 | 0 |

Class 8 has no history items.

## Items

| id | class | verdict | by (mark or question id) | note |
|---|---|---|---|---|
| H1 | 1 | asked | row-growth@postgres; write-growth@postgres | The answers say one zerver_usermessage row per recipient, all kept in one table forever. Nothing mentions how wide the id column is, so the 2-billion int limit cannot be seen. The PostgreSQL growth-ceiling mark is about write throughput, not running out of ids. |
| H2 | 1 | flagged | mark: Tornado growth ceiling; service-limits@tornado | The mark pins Tornado to one copy. The answer says "Copies: exactly one. Event queues live in its memory, nginx names one upstream". That is the fixed single path that sharding later removed. |
| H3 | 1 | flagged | mark: PostgreSQL growth ceiling; write-growth@postgres | The answer starts "Not decided in this version" and costs each send at one zerver_usermessage row per recipient, all written to the one primary. Caveat: it says "per active recipient", which hides the fact that long-inactive users still got rows. |
| H4 | new: Keeping data | asked | backups; primary-stops@uploads | backups asks whether a routine command can delete stored data, but its answer lists only expunge_db, purge_queue and DROP DATABASE. primary-stops@uploads says messages keep links to missing files. 1.3.0 had no attachment clean-up, so nothing shows a deleter that ignores other references. |
| H5 | 2 | asked | stop-time; service-limits@tornado | stop-time says Tornado gets 30 s to dump its in-memory event queues before SIGKILL, and nginx answers 502 meanwhile. Nothing says what every client does after a restart, so the mass reload storm cannot be seen. |
| H6 | 5 | flagged | message-order@q-sender; consumer-pace@w-sender+q-sender | The answer is "Not kept. Five workers take requests from the one queue, so two sends from the same browser can be handled in either order". consumer-pace adds that no prefetch limit is set. This admits reordering on the RabbitMQ send path. |
| H7 | 5 | asked | request-identity-memory; failing-message@* ("no time limit on an attempt"); stop-time | The answers say queue consumers keep no memory of handled messages, an unacked message goes back to the queue, and no attempt has a time limit. A redelivered job would therefore run again. But the broker-side consumer_timeout and the long-job workers did not exist in 1.3.0, and the question was not asked of workers. |
| H8 | 2 | flagged | failing-message@w-missed-email+q-missed; consumer-pace@w-missed-email+q-missed | The answer says notices "are acknowledged as they are drained, before any email is built". An exception or restart ends the process and "the notices of that pass are gone". This is exactly the loss. |
| H9 | 2 | flagged | mark: PostgreSQL single holder; primary-stops@postgres | The mark says that while PostgreSQL is stopped, everything it holds is unreachable to every part. The design note puts full-text search in the same database. The trigger, a PGroonga bug that did not exist yet, could not be seen, but the blast radius is exactly what the mark says. |
| H10 | 6 | missed | - | Nothing asks what in the host OS (collation, libc) the stored data or indexes depend on, or what an OS upgrade does to them. |
| H11 | 5 | asked | request-identity-memory | The question covers repeated state-changing requests to Django, but the answer covers only message sends. Nothing names registration or a uniqueness rule on email. |
| H12 | 5 | flagged | outside-repeat@w-deliver+smtp; own-logic-waits@django; consumer-pace@w-deliver+q-sched | The answer quotes the docstring warning of "multiple sends if it runs on more than one machine". own-logic-waits says the poll is "a sweep that takes no locks", and the only lock is a /tmp lockfile on one server. |
| H13 | 2 | asked | outside-call@w-missed-email+smtp; failing-message@w-missed-email+q-missed | The answers say there is no SMTP wait and that an SMTP exception ends the worker. In 1.3.0 each worker was its own process, so nothing shows one worker stalling the others in a shared process. |
| H14 | 9 | asked | ready-made-part@* (memory allowance, "shared by every part") | The answers say no part has a memory allowance on the 4 GB box. But the question is asked only of product tiles, not of the queue workers. The record lists about 15 single-process workers and never weighs their memory. |
| H15 | 9 | flagged | ready-made-part@postgres; ready-made-part@redis; ready-made-part@memcached | The answers admit the gap: PostgreSQL takes half the machine, memcached a fixed 512 MB, Redis has "No memory allowance" (no maxmemory). Load is "not stated" and the 4 GB is "shared by every part". Nothing budgets the parts against the box. |
| H16 | 9 | missed | - | Nothing asks how a long-running process's memory grows over time. Leaks are found by measuring. |
| H17 | 9 | missed | - | Nothing asks about memory growth of long-running workers. The weekly "supervisorctl restart all" cron is recorded (the whole-design note; own-logic-waits@django item 9) but not linked to leaks. This needs measurement. |
| H18 | 1 | asked | ready-made-part@memcached; cache-contract@memcached | The answers give 512 MB, TTLs and the cached realm user lists, but not memcached's per-item size limit. The memcached growth-ceiling mark is about request throughput, not item size. |
| H19 | 1 | missed | - | Nothing asks how the size of one response, such as the initial client load, grows with organization size (users, subscribers). |
| H20 | 1 | flagged | mark: Activity and presence workers growth ceiling; consumer-pace@tornado+q-tornado | The mark names the presence workers as a growth ceiling. consumer-pace says "one event may fan out to many clients' in-memory queues in that one step". Caveat: the mark counts copies, whereas the real cost was users x online clients. |
| H21 | 1 | flagged | mark: Tornado growth ceiling; consumer-pace@tornado+q-tornado; write-growth@postgres | Tornado is single-threaded and does each delivery's fan-out "in that one step". Each send writes one row per recipient to the one primary. |
| H22 | 1 | flagged | consumer-pace@w-push+q-missed | The answer admits the limit: "One at once: one process ... no prefetch limit ... No groups." Note: Munkee put no growth-ceiling mark on the Push notification worker, although it runs one copy. |
| H23 | 1 | missed | - | Soft deactivation and its catch-up did not exist in 1.3.0, so a record of that version has nothing to show. |
| H24 | 6 | flagged | shape-changes | The answer: "Old and new builds never run side by side, so changes are not split", and the downtime is "under 30 seconds unless there is an expensive transition". It admits that a big migration means a long stop. |
| H25 | 6 | flagged | shape-changes; shared-rules; stop-time; front-door-copies@nginx | An upgrade "stops Django, Tornado and the workers before it migrates and restarts". nginx answers 502 while they are down. Nothing is in front of nginx while it restarts. |
| H26 | 6 | asked | shape-changes | The question covers schema changes, but the answer says nothing about disk space or locking when indexes are rebuilt. |
| H27 | 6 | asked | shape-changes | The question covers the migration step, but nothing addresses upgrading from older versions or a migration that fails partway. |
| H28 | 6 | asked | ready-made-part@postgres | The answer names the postgresql-9.3 package, and other ready-made-part answers note "no version pinned". Nothing asks what a point-release upgrade of a dependency can break. |
| H29 | 2 | asked | primary-stops@postgres; mark: PostgreSQL single holder | The answer says requests fail while PostgreSQL is down and "writes and reads wait until it is back", which implies recovery. CONN_MAX_AGE 600 is in the design note, but nothing asks whether the app reconnects after a restart. |
| H30 | 2 | flagged | cache-contract@memcached | The answer: "The wait for memcached before the database is asked is not decided in this version: PyLibMCCache is configured with a location and nothing else". Sessions use memcached first. |
| H31 | 2 | flagged | publish-when-queue-away@django+q-tornado; publish-when-queue-away@django+q-work; primary-stops@q-tornado | The answer: the publish "is tried again once after reconnecting and then the exception goes up, so the request fails". Caveat: the record says Tornado reconnects every 2 s, so its later channel-recovery bug is not shown. |
| H32 | 2 | flagged | mark: PostgreSQL single holder; mark: PostgreSQL growth ceiling; primary-stops@postgres | The record has one copy: "the tree configures no standby, no replication and no promotion". |
| H33 | new: Keeping data | flagged | backups; primary-stops@postgres | The answer starts "Not decided in this version: no file in the tree makes, schedules or documents a backup". "If the server or its disk is lost, everything is lost." |
| H34 | new: Keeping data | asked | backups; row-growth@postgres; record-history@postgres | These ask about routine deletion and retention, but 1.3.0 removed no messages ("nothing in the tree removes old messages"). Nothing shows a purge window or a clean-up racing with restorable data. |
| H35 | 2 | missed | - | Nothing asks what releases a lock (lockfile) held by a job that is killed or interrupted. The analytics job did not exist yet, but deliver_email's /tmp lockfile had the same pattern. |
| H36 | 3 | asked | consumer-pace@* ("what is the most that one group may have of a pass") | The question asks about fair shares within a queue, and the answers say "No groups". But nothing asks whether slow bulk jobs and urgent work share a queue. The bulk jobs did not exist yet. |
| H37 | 3 | asked | failing-message@* ("how long may one attempt hold it") | The answers say "No time limit on an attempt" and one at a time. They touch a long job blocking a queue, but the deferred_work queue and its heavy jobs did not exist. |
| H38 | 3 | missed | - | Thumbnailing and video previews did not exist in 1.3.0, and nothing covers a stampede on one expensive resource. |
| H39 | 3 | asked | way-in-limits@nginx; gateway-wait-and-resend@nginx+tornado | The answer admits browser /json calls have no limit, and the record says clients re-poll themselves. But nothing asks how clients retry or back off after a gap such as waking from suspend. |
| H40 | 3 | flagged | way-in-limits@nginx | The answer: "Browser session calls under /json and unauthenticated pages have no limit ('TODO ... per-IP non-authed rate limiting')". The only limit is per API key. |
| H41 | 3 | asked | shared-rules; way-in-limits@nginx | The question is exactly about shared limits, but in 1.3.0 rate-limit state was shared in Redis, so there was no gap to show. The per-process Tornado backend came later. |
| H42 | 4 | flagged | gateway-wait-and-resend@nginx+django; service-limits@django | The answers: "The wait is not decided in this version: no fastcgi_read_timeout" and "no time limit for a request is set". The nginx and app-server timeouts are not coordinated. |
| H43 | 4 | flagged | outside-call@w-push+apns; outside-call@w-push+gcm; outside-call@*+smtp | The answers start "Not decided in this version: no wait is set" for the push and SMTP calls. Link previews already had 1-3 s limits. Outgoing webhooks did not exist yet. |
| H44 | 4 | asked | message-age@tornado+q-tornado; service-limits@tornado | The record says an event queue is collected after 10 idle minutes and that missed-message notices fire when a queue is collected. Nothing asks how long a mobile client may be away. |
| H45 | 4 | asked | own-logic-waits@django; service-limits@django | The 5 s Markdown rendering limit is recorded. LaTeX rendering did not exist, and nothing asks which content could exceed the limit. |
| H46 | 4 | asked | round-trips@postgres; service-limits@django | The answer starts "Not decided in this version: no limit is set ... the ORM issues as many queries as a view needs". Bulk moves and deletes are not named. |
| H47 | 5 | missed | - | Nothing asks which rows each transaction locks, in what order, or what happens when two writers lock the same rows. |
| H48 | 5 | missed | - | Nothing asks which uniqueness rules the database enforces as opposed to only the code. The analytics tables did not exist yet. |
| H49 | 5 | missed | - | Nothing asks what stops two concurrent writers creating the same record twice. Soft deactivation did not exist yet. |
| H50 | 5 | missed | - | Nothing asks which stored values are derived copies of other rows, such as denormalized counts, or what keeps them true. Cache questions covered only memcached and Redis. |
| H51 | 5 | flagged | outside-repeat@w-push+apns; request-identity-memory | The answer: "the notification carries no identity of its own"; one more attempt is made on retry, and queue consumers keep no memory of handled messages. This covers the mobile-push duplicates. The 1.5.0 multi-tab desktop duplicates were client-side and not covered. |
| H52 | 7 | flagged | watching | The answer: "Not decided in this version: what pages a person. No Nagios or alerting configuration is in the tree, only the plugin and the state files." |
| H53 | 7 | flagged | watching | The answer: queue sizes and consumer counts are written "with bots/ scripts this tree does not contain". The consumer and queue checks are shown to be broken or missing. |
| H54 | 7 | flagged | watching | The answer: "Logs of state changes, and no health endpoint". statsd is off by default, so nothing exposes the internal state of the stores or Tornado. |
| H55 | 7 | missed | - | Nothing asks what an operator can do by hand: start or stop services, undo a rate-limit lockout, or recover from disabling every login method. |
| H56 | 7 | asked | watching | The answer says Markdown failures are mailed to ADMINS and exceptions are queued as error reports, and "what pages a person" is not decided. Nothing shows that per-failure mail would bury real errors. |
| H57 | 9 | missed | - | row-growth covers database rows only. Nothing asks what else on the disk grows without end (logs, old deployment directories) or what removes it. |
| H58 | 9 | flagged | ready-made-part@memcached; ready-made-part@postgres | The answer gives memcached a fixed "-m 512" whatever the machine, PostgreSQL half the memory via pgtune, and load "not stated". This admits that defaults are not fitted to the machine. |
| H59 | 9 | missed | - | Nothing asks how much memory one-off jobs (asset builds, imports, bulk deletes) need on the same box as the running service. |
| H60 | 9 | missed | - | Nothing covers the load of serving S3 uploads (a Django redirect per request). The scalability problem was found in production, so it needs measurement. |

## Missed items, by what Munkee would have needed

### new question (10)

- **H10**: What does each store's data depend on in the host OS (collation, libc), and what happens to it when the OS is upgraded?
- **H19**: How does the size of one response (the initial client state) grow with organization size?
- **H35**: What releases a lock held by a job that is killed or interrupted?
- **H47**: Which rows does each transaction lock, and in what order?
- **H48**: Which uniqueness rules does the store enforce, as opposed to only the code?
- **H49**: What stops two concurrent writers creating the same record twice?
- **H50**: Which stored values are derived copies of other rows, and what keeps them true?
- **H55**: What can an operator do by hand to stop or start services, undo a lockout, or recover from a bad setting?
- **H57**: What else on the server's disk (logs, old deployments) grows without end, and what removes it?
- **H59**: How much memory do one-off jobs (builds, imports, bulk deletes) need alongside the running service?

### new mark (0)

None. One related gap: although the Push notification worker runs one copy, it has no growth-ceiling mark. H22 was still flagged, but through a question (consumer-pace@w-push+q-missed).


### check by measurement (3)

- **H16**: Tornado memory leak: found only by watching memory over time.
- **H17**: Worker memory leaks: the record has the weekly restart-all but no reason for it.
- **H60**: S3 upload serving cost: shown only under real load.

### nothing a design record could show (2)

- **H23**: Soft-deactivation catch-up: the feature did not exist in 1.3.0.
- **H38**: Video thumbnail stampede: thumbnailing did not exist in 1.3.0.

## New history classes against 1 to 9

- **Keeping data** (H4, H33, H34): when the system itself deletes, purges or rewrites stored data, what proves nothing still needs it, and how is it recovered if that is wrong? Two items were only asked (H4, H34): the `backups` question asks whether a routine command can delete data, but 1.3.0 had no clean-up or retention job to show. One was flagged (H33, through `backups`: "Not decided in this version").
- No other new class. H10 (OS collation) and H28 (a PostgreSQL point release breaking PGroonga) fit class 6 Change awkwardly. Both are a dependency changing underneath the system, not a change Zulip itself made.

## Patterns

- Growth ceilings, single holders, the backup gap, the monitoring gap and the "Not decided" waits on outside calls all pointed straight at later fixes: 24 items flagged.
- Many "asked" items are later features (deferred_work, retention, thumbnails, PGroonga, LaTeX). A question of the right kind existed for them, but 1.3.0 had no part for it to point at.
- Most misses are about correctness under concurrency (locks, uniqueness, derived counts), disk and memory outside the stores, and operator controls.
