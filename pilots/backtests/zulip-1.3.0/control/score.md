# Score: Zulip 1.3.0 review against later history

Sources: `review.md`, `history.md`, `history.json` in this folder only.

Verdicts: **flagged** = review names the part and the kind of shortfall; **asked** = review touches the part or topic but would not let a reader see this shortfall coming; **missed** = nothing points at it.

## Totals

| flagged | asked | missed | total |
|---|---|---|---|
| 36 | 20 | 4 | 60 |

## By history class

| class | flagged | asked | missed | total |
|---|---|---|---|---|
| 1 Growth | 8 | 0 | 1 | 9 |
| 2 Losing a part | 6 | 3 | 0 | 9 |
| 3 Overload | 3 | 3 | 0 | 6 |
| 4 Time | 2 | 3 | 0 | 5 |
| 5 Once only | 3 | 3 | 3 | 9 |
| 6 Change | 4 | 2 | 0 | 6 |
| 7 Seeing and steering | 3 | 2 | 0 | 5 |
| 9 Fitting the box | 6 | 2 | 0 | 8 |
| new: Keeping data | 1 | 2 | 0 | 3 |
| all | 36 | 20 | 4 | 60 |

## Items

| id | class | verdict | review's words | note |
|---|---|---|---|---|
| H1 | 1 Growth | flagged | G4: "`Message.id` and `UserMessage.id` are `AutoField` (32-bit)" | Exact part and limit, with a time-to-exhaustion estimate. |
| H2 | 1 Growth | flagged | G2: "All real-time state lives in one Tornado process"; "nothing in the design lets it be shared" | Exactly the later sharding work. |
| H3 | 1 Growth | flagged | G3: "a message to a stream with N subscribers inserts N `UserMessage` rows" | Fan-out-on-write cost named; the inactive-user angle (soft deactivation) is not, but the part and kind are. |
| H4 | new: Keeping data | asked | X6: "They cannot be listed, tied to a message, cleaned up" | Review saw uploads as untracked; the later bug was in clean-up code added in 7.0 that deleted files still referenced. Nothing predicts over-deletion. |
| H5 | 2 Losing a part | flagged | O6: "Every restart invites everyone back at once"; L7: "supervisor kills the process after 30 s, so a large dump is cut short" | Both halves: bad Tornado shutdown under load and the mass reload. |
| H6 | 5 Once only | flagged | L8: "Order is not guaranteed"; "two quick messages from one user can be stored in the opposite order" | Reordering on the RabbitMQ send path. |
| H7 | 5 Once only | asked | L3: "the broker redelivers it and the message is posted twice" | Redelivery-driven duplicates are named, but only for SIGTERM mid-task; a broker consumer_timeout on long jobs is not foreseen. |
| H8 | 2 Losing a part | flagged | L2: "Two workers acknowledge before they process"; "the weekly restart loses the whole batch for all users" | Missed-message emails lost on restart. |
| H9 | 2 Losing a part | asked | G10: "Search is one English configuration"; D1: "stops Postgres ... and the application together" | Search and shared Postgres are discussed; a search extension crashing Postgres is not (PGroonga came later). |
| H10 | 6 Change | asked | U4: "an OS release upgrade is also an unplanned Postgres major upgrade" | Same seam (OS upgrade under Postgres), but the risk named is a forced major upgrade, not silent collation/index corruption. Near-flag. |
| H11 | 5 Once only | asked | L12: "Sign-up is several unrelated steps"; "a retry reports that the user already exists" | Registration non-atomicity named; duplicate accounts from a race are not. |
| H12 | 5 Once only | flagged | G1: "`deliver_email` says it must not run on two machines"; L10: "a job is sent and then deleted, so a crash between repeats it" | Part and double-delivery both named. |
| H13 | 2 Losing a part | asked | D7: "The missed-message worker and `deliver_email` crash on SMTP errors" | Mail failure crashing workers is named, but in 1.3 each worker is its own process; the shared-process stall arrived with the later multithreaded mode. |
| H14 | 9 Fitting the box | flagged | M7: "up to about 41 Python processes run ... several of which do nothing on this kind of install" | Per-worker processes too heavy for small boxes. |
| H15 | 9 Fitting the box | flagged | M7: "The recommended 4 GB is tight for what is started" | Direct. |
| H16 | 9 Fitting the box | asked | M7: "The README's weekly restart is the stated answer to leaks"; M6: "Tornado's memory depends on its slowest clients" | Leaks acknowledged in general and Tornado memory discussed, but no Tornado handler leak identified. |
| H17 | 9 Fitting the box | flagged | M9: "Long-lived processes keep \"per-request\" state"; "in workers it grows"; D8: "described as a guard against memory leaks" | Worker memory growth and the weekly-restart crutch both named. |
| H18 | 1 Growth | flagged | G8: "the pickled list is expected to pass memcached's per-item limit" | Exact part and failure, at 'several thousand users'. |
| H19 | 1 Growth | flagged | G6: "Each page load ships whole-realm state" | Direct. |
| H20 | 1 Growth | flagged | G5: "Presence costs O(users) per ping and per send" | Direct. |
| H21 | 1 Growth | flagged | G3: "Every message is fanned out on write, three times"; G2: "Throughput is capped at (messages per second × recipients) on one core" | Direct. |
| H22 | 1 Growth | flagged | G9: "Every other queue has one consumer" | The mobile push queue is listed with one worker (1.4 table); G9 names single-consumer queues as a growth limit. |
| H23 | 1 Growth | missed | — | Soft deactivation did not exist in 1.3; its catch-up cost arose from a later design. |
| H24 | 6 Change | flagged | U1: "An upgrade is a full outage of unpredictable length"; X4: "migrations run in place" | Migrations inside the downtime window. |
| H25 | 6 Change | flagged | U1: "An upgrade is a full outage"; U9: "Any settings change is a full stop and start" | Direct. |
| H26 | 6 Change | asked | X4: "Upgrades migrate the live database with no copy"; D1: "One machine, one disk" | Migrations and shared disk discussed; the need for free space for a second index copy, and CONCURRENTLY behaviour, are not. |
| H27 | 6 Change | flagged | U5: "a failed upgrade leaves the service down"; U7: "State crosses versions without a contract" | Failed-midway upgrades named; later fix was upgrade testing. |
| H28 | 6 Change | flagged | U3: "Production dependencies are not pinned"; "What runs in production changes with every `apt-get upgrade`" | The fix was pinning PostgreSQL versions; the PGroonga part itself came later. |
| H29 | 2 Losing a part | flagged | D6: "After a Postgres restart every query is expected to fail" | Direct. |
| H30 | 2 Losing a part | flagged | D5: "memcached down means every request fails" | Direct; error-reporting angle not called out. |
| H31 | 2 Losing a part | flagged | D2: "RabbitMQ down means every authenticated request fails"; L6: "Tornado replays old publishes on every reconnect" | Publish failures and Tornado channel handling both named. |
| H32 | 2 Losing a part | flagged | X1: "Nothing is backed up and nothing is replicated"; G1: "there is no standby" | Direct. |
| H33 | new: Keeping data | flagged | X1: "the tree has no backup script, cron job, WAL archiving, standby or restore instructions" | Review flags the root gap (no backups). The later shortfall is the limits of the backup tooling added afterwards (S3-only, on primary), which it could not specifically foresee. |
| H34 | new: Keeping data | asked | X7: "Data cannot be removed on purpose either"; "there is no message deletion" | Retention/deletion seen as missing, not as over-eager; purge window and clean-up of still-referenced files not foreseen. |
| H35 | 2 Losing a part | asked | Scope: "The tree has no ... `analytics/` ... directories"; U5: "The lock directory is removed only on success" | Analytics was out of scope. U5 shows the same lock-leak pattern in the upgrade script, but not for this part. |
| H36 | 3 Overload | flagged | O5: "Five slow messages stop web sending"; G10: "Any bulk change ... queues behind it and search lags" | Slow/bulk work starving urgent work on shared queues is named; the specific deferred_work/thumbnail queues came later. |
| H37 | 3 Overload | flagged | O2: "The flag update accepts any number of ids, or `all`" | Unbounded mark-all-read named; later it moved to a worker. |
| H38 | 3 Overload | asked | O9: "Avatar resizing opens any image without a size check" | Unbounded media processing touched on; video thumbnailing and the nginx thundering herd came later. |
| H39 | 3 Overload | asked | Scope: "I could not judge the browser client (reconnect and back-off behaviour)"; O6: "Whether clients spread out their reloads is in JavaScript that is not in the tree" | Named as unreviewable, not as a weakness. |
| H40 | 3 Overload | flagged | O1: "password guessing against `fetch_api_key` and the login form"; "a TODO for per-IP limits" | Direct, both fixes. |
| H41 | 3 Overload | asked | D4: "Redis is documented as \"rate limiting\"" | Rate limiting discussed; a later in-process Tornado backend bypassed by sharding was not foreseeable. |
| H42 | 4 Time | asked | O7: "No statement timeout"; S2: "Several calls have no timeout" | Review worried about missing timeouts; history is about a too-short request limit and misaligned nginx/uwsgi timeouts. |
| H43 | 4 Time | flagged | S2: "Several calls have no timeout"; D10: "Third parties sit inside sending and login" | Outbound calls without timeouts and link-fetches in the send path. |
| H44 | 4 Time | asked | O3: "A client may ask for a queue to live a week"; L9: "Some notifications are never sent" | Queue lifetime and notification timing discussed, but the opposite risk (too-short GC for mobile) not foreseen. |
| H45 | 4 Time | flagged | O5: "a render may take 5 s before it is abandoned" | Markdown renders hitting the timeout; LaTeX specifics came later. |
| H46 | 4 Time | asked | G10: "topic rename across many messages"; O11: "Renaming a stream loads every message id in it" | Bulk renames touched on (search lag, realm-sized work); slowness of moving/deleting large sets not named as such. |
| H47 | 5 Once only | missed | — | No mention of row-lock ordering or deadlocks. |
| H48 | 5 Once only | missed | — | Analytics tables not in the reviewed tree; no mention of missing unique constraints. |
| H49 | 5 Once only | missed | — | Soft deactivation and its audit-log race came later. |
| H50 | 5 Once only | asked | L11: "The cache can disagree with the database for a week" | Cache drift through races named for memcached; denormalized subscriber counts came later. |
| H51 | 5 Once only | flagged | L3: "The same applies to invitation mail and pushes"; L5: "clients that already got it get it again" | Duplicate notifications named; the multi-tab cause is client-side. |
| H52 | 7 Seeing and steering | flagged | P1: "The shipped monitoring points at files that are not there" | Direct. |
| H53 | 7 Seeing and steering | flagged | P1: "`bots/check-rabbitmq-queue` and `bots/check-rabbitmq-consumers`... Neither script is in the tree"; "no alert for queue depth, dead workers" | Direct. |
| H54 | 7 Seeing and steering | flagged | P6: "Tornado cannot be inspected or drained"; P7: "statsd is optional and described ... as not well supported" | Direct. |
| H55 | 7 Seeing and steering | asked | P8: "Recovery steps are not written down"; P5: "Maintenance commands are broken as shipped" | Operator tooling gaps named; rate-limit reset and auth-backend recovery not foreseen. |
| H56 | 7 Seeing and steering | asked | P2: "No handler emails the administrator" | Review predicted too little error mail; history shows too much. |
| H57 | 9 Fitting the box | flagged | U8: "Every upgrade leaves a full copy behind"; M1: "Application logs are never deleted" | Direct. |
| H58 | 9 Fitting the box | flagged | M8: "The cache does not scale with the machine"; M7: "Postgres is tuned for half the RAM, memcached is fixed at 512 MB" | Direct. |
| H59 | 9 Fitting the box | flagged | O2: "The admin `export` loads every ... row ... into memory"; S4: "may itself exhaust memory" | One-off heavy jobs exhausting memory named; webpack, Slack import and retention came later. |
| H60 | 9 Fitting the box | asked | 1.3: "S3 is an alternative" | S3 only mentioned; serving scalability and nginx cache sizing not foreseen. |

## Missed items: what could have seen them

- **Code review could have seen it:** H47 (deadlocks from row-lock ordering). The flag-update paths were in the tree; the review looked at transactions (L11) but not lock order.
- **Only measurement or later events:** H23 and H49 (soft deactivation, added in 1.7); H48 (analytics tables not in the reviewed tree and reworked later).

Many *asked* items have the same root: the part did not exist in 1.3 (PGroonga H9/H28, attachment clean-up H4/H34, deferred-work and thumbnail queues H38, the Tornado in-memory rate limiter H41, uwsgi H42, the multithreaded worker mode H13, mobile queue GC H44). Several asked items are inversions: the review predicted the opposite failure (too few timeouts vs too-short timeouts in H42; no error mail vs too much in H56; queues living too long vs too short in H44; no deletion vs over-deletion in H4/H34).

## New history class

**Keeping data** (H4, H33, H34) is the only class outside 1-9. Class 8 is not used in history.md and is not defined in this folder. The review's section 2.6 "Data loss" covers the backup half: H33 is flagged through X1, "Nothing is backed up and nothing is replicated". It treats deletion only as missing (X7, "there is no message deletion"), never as something the system might do wrongly. So the self-deletion half (H4, H34) is only asked.

## Reading

The review flagged 36 of 60 items (60%) and missed only 4. It was strongest on Growth (8 of 9), Fitting the box (6 of 8) and Losing a part (6 of 9), naming 32-bit ids, Tornado sharding, memcached item size, presence, the restart herd and memory. It was weakest on Once only (3 of 9 flagged, 3 missed) and Time (2 of 5). Those shortfalls came from code written after 1.3, from races the review did not trace, or from tuning in the other direction.
