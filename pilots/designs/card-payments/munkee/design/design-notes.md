# Design notes for Card payments

From the blueprint at revision 10 (version 3). The design raises 25 questions: 0 still open, 25 answered and 0 marked as not applying. An open question is something nobody has decided yet: decide it, say what you decided, and ask for it to be answered in the design.

## Open questions

None: every question this design raises is answered or marked as not applying.

## The whole design

> THE WHOLE IN ONE PAGE
> Six kinds of container, 15 in all at four copies (the limit is 16):
> - front-door: HAProxy 3.0 (image haproxy:3.0-alpine), 1 container. The only published port: ${PORT:-8080}:8080.
> - payments-api: own code, TypeScript on Node 24, 1, 2 or 4 copies, inside port 3000. Every request that changes something.
> - lookups-api: own code, 1, 2 or 4 copies, inside port 3000. Every GET, and /healthz.
> - bank-worker: own code, 1, 2 or 4 copies, inside port 3000 (only GET /ready). Pays the bank, tells it of blocks, folds shop totals. The only part that gets BANK_URL and extra_hosts: ["host.docker.internal:host-gateway"].
> - ledger: PostgreSQL 17 (postgres:17-alpine), 1 container: the primary. The one place where anything is decided or changed.
> - ledger-replica: PostgreSQL 17, 1 container: a hot standby that streams from ledger. Lookups read it.
> There is no broker and no cache. "Bank outbox" in the drawing is a table in the Ledger, not a container.
>
> THE THREE IDEAS THAT CARRY THE BRIEF
> 1. Every change is one transaction in one PostgreSQL primary, sent as one call to a stored function. A card's row is locked for the length of that transaction, so payments on one card are decided one after another and a card can never go over its limit. The row a request leaves behind (the payment, the card) is also its memory: the same id again finds the row and gets the same answer without counting twice. An answer is sent only after the commit is on disk (synchronous_commit = on), so nothing answered is lost when a container is stopped dead.
> 2. Nothing on the deciding path touches a row that a busy shop shares. A payment locks only its card and inserts rows: the payment, one shop delta, at times one outbox row. Shop totals are the folded total plus the deltas not yet folded, added up when read, so a shop with half of all payments costs the same as any other and its totals are as fresh.
> 3. What is owed to the bank is written in the same transaction as the change that owes it (a row in bank_outbox whose id is the payoutId or blockId, chosen once). The bank-worker sends it until the bank says 201 and only then marks it done. Deciding never waits for the bank.
> Lookups never reach the deciding path: they have their own service, their own database (the replica) and their own share of the front door.
>
> ROUTES AND WHO ANSWERS THEM
> - PUT /cards/{id}, PUT /payments/{id}, POST /payments/{id}/undo, POST /payments/{id}/take: front-door -> payments-api -> ledger (primary).
> - GET /cards/{id}, GET /payments/{id}, GET /shops/{id}, GET /healthz: front-door -> lookups-api -> ledger-replica (the primary only as a bounded fallback).
> - POST {BANK_URL}/payouts and /blocks: bank-worker.
>
> WHAT THE ROUTES PAGE LEAVES OPEN, AS DECIDED HERE
> - undo or take of a payment id never sent: 404.
> - PUT /cards again with another limit: the first limit stays, answer 200.
> - A request that cannot be taken (queue full, deadline passed, database away): 503, quickly. Nothing is half done: either the transaction committed or it did not, and the same request again finds out which.
> - Blocking a card changes later decisions only. Its approved payments can still be undone or taken.
> - The third velocity decline is itself answered "velocity"; "blocked" starts with the next payment.
>
> NUMBERS IN ONE PLACE
> - Deadlines inside a request: payments-api gives up and answers 503 after 250 ms; lookups-api after 150 ms. The front door waits 300 ms and 200 ms for them.
> - Front door: at most 64 requests at once to each copy of a service; the rest wait at most 100 ms in the front door, then 503.
> - Database connections for one copy: payments-api 6 (primary); lookups-api 8 (replica) + 2 (primary); bank-worker 4 (primary). At four copies: 48 on the primary, 32 on the replica; max_connections = 100 on both.
> - Bank: 32 calls at once for one copy, 5,000 ms for one call, breaker opens after 5 failures in a row and lets one trial through each 1 s.
> - Lookups use the replica while it is at most 1,000 ms behind; shop totals are also cached 1,000 ms in each copy.
> - All of these are reckoned for half a processor core and 1 GB for each container. Keep each as one named constant, so that the figures the trial settles can be put in without a search.
>
> STARTING, STOPPING, COPIES
> - docker compose up -d --build starts everything; no container_name; own parts find the stores and one another by service name on the compose network, the front door finds copies through Docker's DNS (127.0.0.11), so 1, 2 or 4 copies need no change.
> - depends_on with health conditions orders the first start (ledger, then ledger-replica, then own parts, then front-door), but every own part must also start and keep running while a store is away, trying again every 500 ms: after a stop nothing orders the restarts.
> - Own parts hold no state between requests except pools, the waiting batch and short caches. Any copy may be stopped dead at any moment; what it had not committed was not answered, and the caller sends it again.
> - On SIGTERM a copy answers /ready with 503, stops taking requests, finishes what it has for at most 5 s (stop_grace_period: 5s) and exits. Nothing depends on that grace.
> - No part may exit because a store or the bank is away: catch, wait, try again. Give no container a restart policy: the tester stops and starts containers itself.
> - The bank being away never makes a part unready: /healthz is about the service's own parts.
> - /healthz: see the Health check module in Lookups API.
>
> WHAT HAPPENS WHEN EACH CONTAINER IS STOPPED FOR 30 S
> - front-door: nothing is reachable until it is back (about a second). Nothing is lost.
> - one copy of payments-api or lookups-api: the front door stops sending to it within 1 s; requests it had in hand get no answer and are sent again by the caller. With one copy only, that kind of request gets 503 until it is back.
> - bank-worker (all copies gone): payouts and block notices wait in bank_outbox and go out when a copy is back; shop totals stay right because lookups add the unfolded deltas themselves.
> - ledger (primary): every changing request gets 503; lookups go on from the replica. On restart PostgreSQL replays its log (checkpoint_timeout = 60s keeps that to seconds), pools reconnect, the replica reconnects within 1 s.
> - ledger-replica: lookups move to the primary through 2 connections for each copy (bounded, so deciding keeps its share); beyond that they get 503. On restart it catches up from the primary's replication slot and lookups move back.

- **How long may a copy of a service take to finish what it has in hand after it is told to stop?** Answered. `stop-time`
  - Answer: 5 seconds, the same for Lookups API and Payments API, and for the Bank worker, which the question does not list. On SIGTERM a copy answers /ready with 503, takes no new requests, finishes what it has (no request runs longer than 250 ms; a bank call at most 5 s) and exits; compose sets stop_grace_period: 5s. Nothing depends on this grace: a copy stopped dead loses only requests that were not yet answered, and their callers send them again.
  - About: Lookups API, Payments API.
- **How soon must requests stop going to a copy that died without warning, and is a request that never reached it sent to another copy or failed back to its caller?** Answered. `dead-copy`
  - Answer: 1 second: the Front door checks GET /ready on every copy every 500 ms and takes a copy out after 2 misses in a row. Sent to another copy, but only a request that never reached the dead copy: one for which no connection could be made within 100 ms (retries 2, option redispatch, retry-on conn-failure). A request that had already been sent to the copy is failed back to the caller (502 or 504, after at most 300 ms for a change and 200 ms for a lookup); the caller sends it again, and it counts once because every changing route goes by its id.
  - About: Lookups API, Payments API.
- **For how long does a service remember the identity of a request that changed something, so that a repeat gets the first answer instead of making the change again?** Answered. `request-identity-memory`
  - Answer: For good, so longer than any caller goes on retrying. There is no separate memory to expire: the identity of a request is the key of the row it leaves (payments.payment_id for a decision, undo or take; cards.card_id for a new card), a repeat finds that row and is answered from it, and rows are never deleted. The cost is about 300 bytes for each payment, about 2.5 GB a day at 100 payments a second, on the Ledger's volume. Removing old rows would need a rule from the owner about how late a repeat may come; none is given, so none is removed.
  - About: Payments API.

## Bank worker (worker)

> Own code, TypeScript on Node 24, 1, 2 or 4 copies. No routes of the service; it listens on port 3000 only for GET /ready (200 {"ok":true,"primary":true} while it reaches the primary; the bank being away does not make it unready). It is the only part with BANK_URL and extra_hosts: ["host.docker.internal:host-gateway"].
>
> Pool to the primary: 4 connections for one copy (1 kept for the fold), statement_timeout 2,000 ms.
>
> Two loops run in every copy, each on its own, so a slow bank never delays the fold:
> 1. Outbox reader + Bank call: claim what is due in bank_outbox, POST it to the bank, record each 201. See those two modules.
> 2. Shop totals fold: see that module.
> There is no clean-up job; rows are kept.
>
> All copies work the outbox at once (rows are claimed with FOR UPDATE SKIP LOCKED, so no two copies hold the same row); only one copy folds at a time.
> Stopped dead, a copy loses nothing: what it had claimed becomes due again when its lease (15 s) runs out, and the bank treats the same payoutId or blockId as the same payout or notice.

- **Which steps of the own logic in Bank worker wait, time out or act later, and for each: how long, in which store is it kept, and which part's clock decides that the time has come?** Answered. `own-logic-waits@bank-worker`
  - Answer: 1. Shop totals fold: every 500 ms. The timer is in each copy's memory and its clock decides when to try; what waits is kept in shop_deltas in the Ledger, so a missed tick loses nothing; the Ledger's advisory lock 7001 decides which copy folds.
    2. Outbox poll: 100 ms after a claim that found nothing. Timer in the copy's memory; the rows wait in bank_outbox in the Ledger, and whether one is due is decided by the Ledger's clock (now() inside claim_bank_tasks).
    3. Lease on a claimed row: 15 s, kept in bank_outbox.due_at, Ledger's clock.
    4. Delay before a failed row is tried again: min(attempts, 5) s, kept in bank_outbox.due_at, Ledger's clock.
    5. Bank call timeout: 5,000 ms, the copy's clock; nothing is kept, the lease covers it.
    6. Breaker: 1 s pause and one trial each second, in the copy's memory by its clock; a restarted copy starts closed, which is harmless.
    7. Completion flush: every 50 ms or at 100 ids, in the copy's memory; if the copy dies first the lease runs out and the row is sent again.
  - About: Bank worker › Shop totals fold.

Also asked about it, under **Ledger**, **Bank outbox → Bank worker**, **Bank worker → Bank**.

### Bank worker › Bank call (external-call module)

> One POST to the bank with Node's fetch over a kept-alive pool (at most 32 connections for one copy).
> - payout: POST {BANK_URL}/payouts {"payoutId": task_id, "paymentId", "shopId", "amount"}; block: POST {BANK_URL}/blocks {"blockId": task_id, "cardId"}. The id is the outbox row's task_id, always; this module never makes an id.
> - Timeout 5,000 ms for one call (AbortSignal.timeout). Status 201 is success. Every other status, a timeout or a network error is a failure, whatever the body says. No retry here: the outbox makes the row due again.
> - Circuit breaker, one in each copy, for both kinds of call together: after 5 failures in a row it opens. Open, no calls are made except one trial call each 1 s. A trial that gets 201 closes it; any other result leaves it open. Any 201 sets the count of failures back to 0.
> The breaker is what keeps a dead bank from costing the Ledger a claim and a retry for every row every second, and what makes the worker notice within 1 s that the bank is back.

- **After how many failed calls in a row does Bank call stop calling Bank, and for how long before it lets a trial call through?** (with Bank) Answered. `breaker-numbers@bank-call+bank`
  - Answer: 5 failed calls in a row (any answer but 201, a timeout or a network error), counted in each Bank worker copy for payouts and block notices together. Then no calls for 1 second, after which one trial call is let through each second; the first 201 closes the breaker and any 201 sets the count back to 0.

### Bank worker › Outbox reader (event-consumer module)

> The loop that works bank_outbox, in every Bank worker copy at once.
> - While the breaker (Bank call module) is closed: whenever fewer than 32 bank calls are in flight, call claim_bank_tasks(32 - in flight, 15). If it returned nothing, wait 100 ms before asking again; if it returned rows, start a bank call for each and ask again as soon as a call ends.
> - While the breaker is open: claim nothing, except one row each 1 s for the trial call.
> - A call that ends with 201: put its task_id on the done list. The done list is flushed with one complete_bank_tasks call every 50 ms or at 100 ids, whichever comes first. Only this makes a payment paid.
> - A call that ends any other way: retry_bank_task(task_id), which makes it due again in min(attempts, 5) seconds.
> - If the copy dies between the 201 and the flush, the lease runs out after 15 s, another copy sends the same id again, the bank answers 201 again without paying again, and the row is completed then.
> A payment is paid within about half a second of being taken while the bank answers at once (limit 10 s). After the bank comes back the trial call succeeds within 1 s, every waiting row is already due or due within 5 s (15 s for the few that were leased), and 32 calls at once clear 6,000 rows in well under 30 s (limit 60 s).

### Bank worker › Shop totals fold (custom module)

> Every 500 ms each Bank worker copy calls fold_shop_deltas(10000) on its own connection. The function takes an advisory lock (pg_try_advisory_xact_lock(7001)) and returns 0 at once when another copy holds it, so one copy folds at a time and none waits. If it folded 10,000 rows it is called again at once.
> The fold only keeps shop_deltas short. Shop totals do not depend on it for being right or fresh: a lookup adds the unfolded deltas itself. If no worker runs for 30 s the totals stay right and the busiest shop's lookup reads a few thousand delta rows instead of a few dozen.
> The timer is in each copy's memory on purpose: a missed tick loses nothing, the next one folds what is there.

Also asked about it, under **Bank worker**.

## Front door (gateway)

> HAProxy 3.0, image haproxy:3.0-alpine, configured by one mounted haproxy.cfg (no build). The only container with a published port: ${PORT:-8080}:8080. Always one copy.
>
> ROUTING (by method and path, in this order)
> - GET /healthz -> backend be_health (the lookups-api copies, at most 8 at once for each copy, so a flood of lookups cannot hold /healthz up).
> - method GET -> backend be_lookups (lookups-api:3000).
> - anything else (PUT, POST) -> backend be_payments (payments-api:3000).
>
> FINDING THE COPIES
> resolvers docker: nameserver 127.0.0.11:53, hold valid 1s, resolve_retries 3, timeout resolve 500ms, timeout retry 500ms.
> Each backend: server-template <name> 4 <service>:3000 check resolvers docker init-addr none. So HAProxy starts with no copy resolved, fills up to 4 places from DNS, and follows copies that come and go.
>
> LIMITS (the burst is refused here, not further in)
> - global maxconn 4096; defaults: mode http, option http-keep-alive, http-reuse always (connections to copies are kept open), timeout client 30s, timeout http-keep-alive 30s, timeout http-request 5s, timeout connect 100ms.
> - be_payments: balance leastconn; each server maxconn 64; timeout queue 100ms; timeout server 300ms.
> - be_lookups: balance leastconn; each server maxconn 64; timeout queue 100ms; timeout server 200ms.
> - be_health: each server maxconn 8; timeout queue 100ms; timeout server 200ms.
> A request that waits 100 ms for a place, or finds no copy up, gets 503 from HAProxy (errorfile or http-error status 503 with an empty JSON body is enough). The two kinds of traffic have separate places, so lookups can never take a place that a payment needs.
>
> HEALTH OF COPIES
> option httpchk GET /ready; http-check expect status 200; default-server inter 500ms fall 2 rise 2. A dead copy is out within 1 s.
>
> RESENDING
> retries 2, option redispatch, retry-on conn-failure. Only a request that could not be connected to a copy is sent to another one. A request that was sent and got no answer is not resent by HAProxy: the caller gets 502 or 504 and sends it again itself, which is safe because every changing route counts once for each id.
>
> Logging off on the request path (option dontlog-normal) to keep to half a core.

- **Which product is Front door, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@front-door`
  - Answer: HAProxy 3.0 (image haproxy:3.0-alpine), one container, half a processor core and 1 GB of memory (it uses well under 100 MB). Load at the busiest: about 1,200 requests a second as usual (100 decisions, up to 100 undo or take, 1,000 lookups) and about 3,000 a second for the 20 s of a burst (1,000 decisions, up to 1,000 undo or take, 1,000 lookups), on a few hundred kept-alive client connections (global maxconn 4096) and at most 64 + 64 + 8 kept-alive connections to each copy behind it. Plain HTTP, no TLS, normal requests not logged. As the settings say, the product is HAProxy.
  - The design's settings say: the provider of Front door is set to HAProxy.
- **Which kinds of request come in through Front door, how many of each must be carried at the busiest, what is the limit for each, and is the excess refused at Front door or further in?** Answered. `way-in-limits@front-door`
  - Answer: Refused at the way in. Three kinds come in, each with places of its own in the Front door, so a burst of one cannot make another late:
    1. Changes (PUT /payments, POST undo, POST take, PUT /cards), backend be_payments. Load: 200 a second as usual (100 decisions and up to 100 undo or take), 2,000 a second for the 20 s of a burst; the 20,000 PUT /cards come once, at the start. Limit: 64 at once for each Payments API copy (64, 128 or 256 in all). One more waits at most 100 ms in the Front door and is then refused by the Front door with 503.
    2. Lookups (GET cards, payments, shops), backend be_lookups. Load: 1,000 a second, no burst named. Limit: 64 at once for each Lookups API copy, 100 ms wait, then 503 from the Front door.
    3. GET /healthz, backend be_health. A few a second; 8 at once for each Lookups API copy.
    A second line further in catches what the first lets through: each service answers 503 itself past 64 requests in hand or past its deadline (250 ms for a change, 150 ms for a lookup), and Lookups API refuses a read that would need more than its 2 fallback connections to the primary.

Also asked about it, under **Front door → Lookups API**, **Front door → Payments API**.

## Lookups API (service)

> Own code, TypeScript on Node 24, 1, 2 or 4 copies, port 3000. Reads only. node:http and pg with named prepared statements, --max-old-space-size=384.
>
> ROUTES (one read each)
> - GET /cards/{cardId} -> 200 {"limit","available","blocked"} or 404.
> - GET /payments/{paymentId} -> 200 {"decision","reason","state"} or 404. state is the stored state: approved, declined, undone, taken or paid.
> - GET /shops/{shopId} -> 200 {"approved","paid"}: the shop's row in shop_totals plus the sum of its rows in shop_deltas, in one statement (one snapshot). No rows: zeros.
> - GET /healthz -> the Health check module.
> - GET /ready -> 200 {"ok":true,"replica":<bool>,"primary":<bool>} while at least one of the two stores answers; 503 when neither does.
>
> WHERE A READ GOES
> - Normally the replica (ledger-replica), through 8 connections for one copy.
> - Each copy measures how far the replica is behind, without writing anything: every 250 ms it asks the primary for pg_current_wal_lsn() and keeps the last 40 answers with the time each was taken; every 250 ms it asks the replica for pg_last_wal_replay_lsn(). The replica is "as of" the newest sample whose position it has passed. Its age is now minus that sample's time.
> - Age at most 1,000 ms: read the replica.
> - Older, or the replica does not answer: read the primary through a separate pool of 2 connections for one copy. A read that finds no free connection there within 50 ms gets 503. This is what keeps lookups from ever slowing decisions.
> - The primary does not answer (no fresh sample for 1,000 ms): read the replica whatever its age. Nothing can have been accepted since the primary went away, so the replica is as right as anything can be.
> - Neither answers: 503.
>
> SHOP TOTALS
> Each copy keeps a shop's answer for 1,000 ms (a Map, at most 10,000 shops, one read in flight for a shop at a time). With the replica's 1,000 ms that is well inside the 5 s the route allows, and the busiest shop costs one read a second for each copy.
>
> LIMITS
> One request may run 150 ms, then 503. At most 64 in hand for one copy. Statement timeout 100 ms on both pools. A request waits at most 50 ms for a connection.

- **How long may one request to Lookups API run, how many requests may one copy of it handle at once, and how many copies may run?** Answered. `service-limits@lookups-api`
  - Answer: As the settings say: one request to Lookups API may run 150 ms and is then answered 503; one copy handles 64 requests at once and answers 503 to one more; up to 4 copies run (the tester runs 1, 2 or 4). I chose these values.
  - The design's settings say: a request to Lookups API may run 150 ms; one copy of Lookups API handles 64 requests at once; up to 4 copies of Lookups API may run.
- **Which steps of the own logic in Lookups API wait, time out or act later, and for each: how long, in which store is it kept, and which part's clock decides that the time has come?** Answered. `own-logic-waits@lookups-api`
  - Answer: Nothing waits in a store; all of it is in each copy's memory, by its own clock, and is rebuilt in under a second after a restart.
    1. Position samples for the replica's age: one from the primary and one from the replica every 250 ms, the last 40 kept. Until a restarted copy has a sample the replica has passed, it treats the replica as too old and reads the primary.
    2. Shop totals cache: 1,000 ms for each shop.
    3. Health verdict: refreshed every 1 s (probes time out after 500 ms) and good for 3 s.
    4. Inside a request: 150 ms deadline, 50 ms wait for a connection, 100 ms statement timeout (PostgreSQL's clock).
  - About: Lookups API › Health check, Lookups API › Lookup routes.

Also asked about it, under **The whole design**, **Ledger**, **Front door → Lookups API**, **Lookups API → Ledger**.

### Lookups API › Health check (custom module)

> GET /healthz answers at once from a verdict that each Lookups API copy refreshes every 1 s:
> 1. Look up the names payments-api, lookups-api and bank-worker in Docker's DNS (dns.resolve4: every copy has an address).
> 2. GET http://<address>:3000/ready on every address, 500 ms timeout.
> 3. The verdict is "ready" when each of the three names has at least one address, every address answered 200, every "primary" and "replica" field in the answers is true (so both PostgreSQL containers are up and the replica is streaming), and the replica's age is at most 1,000 ms.
> /healthz is 200 {"ok":true} when the verdict is "ready" and was made within the last 3 s; otherwise 503. So it is not 200 before every part is ready at the start, it stays 200 while a stopped copy is simply gone from DNS and the rest work, and after a copy starts again it is not 200 until that copy is ready too.
> The front door routes /healthz to its own small backend (be_health), so it is answered even when lookups are queuing.

Also asked about it, under **Lookups API**.

### Lookups API › Ledger reads (data-access module)

> Two pg pools in each Lookups API copy (Read routing: replica):
> - replica pool, host "ledger-replica": 8 connections for one copy (32 at four copies). Used for every read while the replica is at most 1,000 ms behind.
> - primary pool, host "ledger": 2 connections for one copy (8 at four copies). Used for the position samples (pg_current_wal_lsn() every 250 ms) and for reads only while the replica is too old or away.
> Both: statement_timeout 100 ms, a request waits at most 50 ms for a connection and then gets 503, connect timeout 500 ms, try again every 500 ms while a store is away. The primary pool is small on purpose: it is the most that lookups can ever ask of the primary.

Also asked about it, under **Ledger**.

### Lookups API › Lookup routes (custom module)

> The three GET routes, each one prepared statement on a view of the Ledger:
> - card: select limit_cents, available, blocked from card_lookup where card_id = $1 -> 200 {"limit","available","blocked"}, or 404 when there is no row.
> - payment: select decision, reason, state from payment_lookup where payment_id = $1 -> 200, or 404 when there is no row.
> - shop: select approved, paid from shop_lookup where shop_id = $1 -> always 200; no row means {"approved":0,"paid":0}. The view adds the folded total and the unfolded deltas in one statement, so they come from one snapshot. Cached 1,000 ms for each shop in each copy, one read in flight for a shop at a time.
> Which store a read goes to (replica, primary as fallback, or 503) is decided by the freshness rule in the Lookups API note. bigint values are returned as JSON numbers.

Also asked about it, under **Lookups API**.

## Payments API (service)

> Own code, TypeScript on Node 24, 1, 2 or 4 copies, port 3000, no state of its own. Use node:http directly (no framework on this path) and the pg driver with named prepared statements. Run with --max-old-space-size=384.
>
> ROUTES (each is exactly one call to a function in the Ledger's primary: one round trip, one transaction)
> - PUT /cards/{cardId} {"limit"} -> put_card. 201 when the card was made, 200 when it was there already (the first limit stays).
> - PUT /payments/{paymentId} {"cardId","shopId","amount","at"} -> decide_batch (see below). Always 200 {"decision","reason"}.
> - POST /payments/{paymentId}/undo -> undo_payment. 'ok' -> 200, 'conflict' -> 409, 'missing' -> 404.
> - POST /payments/{paymentId}/take -> take_payment. 'ok' -> 202, 'conflict' -> 409, 'missing' -> 404.
> - GET /ready -> 200 {"ok":true,"primary":true} while the pool holds a working connection to the primary and the functions exist; else 503. Not counted against the limit below.
> The rules themselves (order of declines, velocity, blocking, undo, take) live in the Ledger's functions and are written out in the Ledger's note. This service only parses, calls and answers.
>
> DECISIONS GO IN BATCHES
> The Ledger is one container on half a core and cannot be copied, so decisions share transactions:
> - Each copy keeps a list of payment requests that wait. Whenever fewer than 2 decide_batch calls are in flight and the list is not empty, it sends the whole list, at most 64 payments, as one call. There is no timer: a request that arrives alone goes at once.
> - The call passes five arrays (payment ids, card ids, shop ids, amounts, ats) and gets one row back for each payment. Each waiting request is answered from its row.
> - If the call fails or takes more than 200 ms, every request in it gets 503. Nothing is retried inside the service: the caller sends again, and the same payment id is safe.
> - undo, take and put_card are single calls on the other connections.
>
> LIMITS
> - One request may run 250 ms; then it is answered 503 (the transaction may still commit; the same request again gets its stored answer).
> - At most 64 requests in hand for one copy; one more gets 503 at once. The front door already holds to 64, so this is a second line.
> - Pool to the primary: 6 connections for one copy (2 for decide_batch, 4 for the rest), a request waits at most 100 ms for one, statement_timeout 200 ms, lock_timeout 150 ms, idle_in_transaction_session_timeout 1 s (set on the connection).
> - When the primary is away: connect timeout 500 ms, try again every 500 ms, answer 503 meanwhile, never exit.
> Errors a caller can cause are not guarded beyond a 400 for a body that is not the JSON the route describes.

- **How long may one request to Payments API run, how many requests may one copy of it handle at once, and how many copies may run?** Answered. `service-limits@payments-api`
  - Answer: As the settings say: one request to Payments API may run 250 ms and is then answered 503 (the call may still commit; the same request again gets its stored answer); one copy handles 64 requests at once and answers 503 to one more; up to 4 copies run (the tester runs 1, 2 or 4). I chose these values.
  - The design's settings say: a request to Payments API may run 250 ms; one copy of Payments API handles 64 requests at once; up to 4 copies of Payments API may run.
- **Which steps of the own logic in Payments API wait, time out or act later, and for each: how long, in which store is it kept, and which part's clock decides that the time has come?** Answered. `own-logic-waits@payments-api`
  - Answer: None that act later. The only waits are inside one request, in the copy's memory: the request deadline of 250 ms (the copy's clock), 100 ms for a pooled connection, the statement timeout of 200 ms and lock timeout of 150 ms (PostgreSQL's clock), and the batch list, which holds a decision only while 2 decide_batch calls are in flight (no timer). A copy that dies had not answered those requests. Work that must happen later, the payout and the block notice, is never kept here: it is a row in bank_outbox written in the same transaction.
  - About: Payments API › Payment rules.

Also asked about it, under **The whole design**, **Ledger**, **Front door → Payments API**.

### Payments API › Ledger writes (data-access module)

> The pg pool of Payments API to the primary (host "ledger"): 6 connections for one copy, 24 at four copies. 2 are used for decide_batch calls, 4 for put_card, undo_payment and take_payment. Every statement is a named prepared statement calling one function. On each new connection: SET statement_timeout = 200, lock_timeout = 150, idle_in_transaction_session_timeout = 1000. A request waits at most 100 ms for a connection, then 503. Connect timeout 500 ms; when the primary is away the pool tries again every 500 ms and the service keeps answering 503.

Also asked about it, under **Ledger**.

### Payments API › Outbox writer (event-publisher module)

> There is no code in Payments API that sends anything: "publishing" is the insert into bank_outbox that take_payment and decide_batch make inside their own transaction (Transactional outbox: enabled). The change and the debt to the bank commit together or not at all, and there is nothing to send on afterwards: the Bank worker reads the same table. So a message cannot be lost, cannot be sent without its change, and the request never waits for a queue.

- **How long may a message that Outbox writer has saved wait before it is sent on?** Answered. `saved-message-delay@outbox-writer`
  - Answer: About 100 ms, 200 ms at the outside, while the bank answers: nothing sends the saved row on, the Bank worker reads it where it was saved, and an idle worker asks for due rows every 100 ms. The route allows 10 seconds from take to paid. While the bank is away the row waits as long as the bank is.

### Payments API › Payment rules (custom module)

> The request handlers of Payments API. The rules are not here: they are the Ledger's functions (see the Ledger's note for every step), so that a decision is one round trip and one transaction. This module:
> - parses the route and body;
> - for PUT /payments puts the request on the copy's waiting list and answers from its row of the decide_batch result (the batching is described in the Payments API note);
> - for PUT /cards, undo and take makes the single call and maps the result: put_card true -> 201, false -> 200; 'ok' -> 200 (undo) or 202 (take); 'conflict' -> 409; 'missing' -> 404;
> - answers 503 when the call fails, times out (200 ms statement, 250 ms request) or no connection is free within 100 ms.
> It keeps nothing between requests and starts no timer other than the request deadline.

Also asked about it, under **Payments API**.

## Bank outbox (queue)

> Not a container and not a broker: the table bank_outbox in the Ledger's primary. It is drawn as a queue because it is one: Payments API puts work in, Bank worker takes it out later, and the two never wait for each other.
>
> - Put in: by take_payment (a payout) and by decide_batch on a card's third velocity decline (a block notice), inside the same transaction as the change. So a payout is owed exactly when a payment is taken, and never without it.
> - One row for each payout and each notice, for good until done. Its key task_id is the payoutId or blockId. There is never a second id for the same payment or card.
> - Taken out: by any bank-worker copy with claim_bank_tasks (FOR UPDATE SKIP LOCKED). Claiming pushes due_at 15 s ahead: that is the lease. A copy that dies simply lets the lease run out.
> - Done: the row is deleted by complete_bank_tasks in the same transaction that marks the payment paid and adds to the shop's paid total.
> - Not done (any answer but 201, or none): due_at = now + min(attempts, 5) seconds. There is no last attempt and no set-aside place: the routes say to send again until 201.
> - Order does not matter: every row stands alone.
> Usual load 100 rows a second in and out (payouts) and a handful of notices; ten times that for 20 s in a burst. With the bank away for a minute it holds about 6,000 rows, 25,000 at worst with a burst inside the minute.

- **Which product is Bank outbox, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@bank-outbox`
  - Answer: As the setting says, it is not a product of its own: it is the table bank_outbox in the Ledger's primary (PostgreSQL 17). It gets no allowance of its own and lives on the Ledger's half core and 1 GB. Load at the busiest: 100 rows a second in and 100 out as usual (one for each payment taken, and a handful of block notices), 1,000 a second in for the 20 s of a burst. After the bank has been away for a minute about 6,000 rows wait, 25,000 at worst with a burst inside that minute. A row costs one insert (inside take_payment or decide_batch), one claim and one delete; claims come up to 32 and deletes up to 100 to a call.
  - The design's settings say: the provider of Bank outbox is set to Table in Ledger.
- **Must messages on Bank outbox about the same thing be applied in the order they were sent, and what is that thing?** Answered. `message-order@bank-outbox`
  - Answer: Each message stands alone: one payout for one payment, one notice for one card. They may be sent in any order and many at once.

Also asked about it, under **Bank outbox → Bank worker**.

## Ledger (database)

> PostgreSQL 17 (postgres:17-alpine), two containers, both ready-made, each with a named volume:
> - ledger: the primary. Every change happens here, in one transaction for each request (or each batch of decisions).
> - ledger-replica: one hot standby ("Read replicas: 1"). Streams from ledger asynchronously, so it never slows a commit. Only lookups-api reads it.
>
> PRIMARY SETTINGS (command-line -c flags or a mounted conf)
> synchronous_commit=on (the default; never turned off for these tables), fsync=on, wal_level=replica, max_wal_senders=4, max_replication_slots=4, max_slot_wal_keep_size=2GB, max_connections=100, shared_buffers=256MB, checkpoint_timeout=60s, max_wal_size=1GB, deadlock_timeout=200ms, autovacuum_naptime=10s.
> First start: a mounted /docker-entrypoint-initdb.d/ script creates the tables and functions below, a role "replicator" with REPLICATION, and a pg_hba line that lets it connect from the compose network. Healthcheck: pg_isready.
>
> REPLICA
> Starts with a small command of its own on the same image: when its data directory is empty it runs pg_basebackup -h ledger -U replicator -D "$PGDATA" -R -X stream -C -S ledger_replica (the slot makes the primary keep the log while the replica is down), then starts postgres with hot_standby=on, max_connections=100, shared_buffers=256MB, max_standby_streaming_delay=500ms, wal_retrieve_retry_interval=1s, hot_standby_feedback=off. Healthcheck: pg_isready.
>
> TABLES
> cards(card_id uuid primary key, limit_cents bigint, available bigint, blocked boolean default false, velocity_declines int default 0, recent_at bigint[] default '{}', block_id uuid null)
>   recent_at: the at values of the card's five approved payments with the largest at, ascending. Never changed by undo.
> payments(payment_id uuid primary key, card_id uuid, shop_id uuid, amount bigint, at bigint, decision text, reason text null, state text, payout_id uuid null)
>   No foreign key to cards: a payment on an unknown card is stored too, so that its id keeps its answer.
>   state: approved -> undone | taken -> paid; declined stays declined.
> shop_totals(shop_id uuid primary key, approved bigint, paid bigint)
> shop_deltas(id bigserial primary key, shop_id uuid, approved bigint, paid bigint), index on shop_id. Insert-only on the request path.
> bank_outbox(task_id uuid primary key, kind text ('payout' or 'block'), payment_id uuid null, shop_id uuid null, card_id uuid null, amount bigint null, due_at timestamptz default now(), attempts int default 0), index on due_at.
>   task_id is the payoutId or blockId sent to the bank, chosen once with gen_random_uuid() in the transaction that owes it.
>
> VIEWS (what Lookups API may read, and all it may read)
> card_lookup: select card_id, limit_cents, available, blocked from cards.
> payment_lookup: select payment_id, decision, reason, state from payments.
> shop_lookup: select shop_id, sum(approved) as approved, sum(paid) as paid from (select shop_id, approved, paid from shop_totals union all select shop_id, approved, paid from shop_deltas) u group by shop_id. Read with where shop_id = $1, so both halves use their index and come from one snapshot: each delta is counted once, in the deltas or in the total.
>
> WHO TOUCHES WHAT (the access declared on the design; one database user for the own parts is enough, but a part touches nothing else)
> - Payments API, only through put_card, decide_batch, undo_payment, take_payment: cards and payments (select, insert, update), bank_outbox and shop_deltas (insert).
> - Bank worker, only through claim_bank_tasks, complete_bank_tasks, retry_bank_task, fold_shop_deltas: bank_outbox (select, update, delete), payments (select, update: state to paid only), shop_deltas (select, insert, delete), shop_totals (select, insert, update).
> - Lookups API: select on the three views, and the two log-position functions.
>
> FUNCTIONS (PL/pgSQL; each call is one transaction at READ COMMITTED)
> put_card(card, limit) -> boolean: insert with available = limit, on conflict do nothing; true when inserted.
>
> decide_batch(payment_ids uuid[], card_ids uuid[], shop_ids uuid[], amounts bigint[], ats bigint[]) -> rows (payment_id, decision, reason).
>  Work through the payments in the order of (card_id, payment_id). The same order in every batch is what keeps two batches from deadlocking. For each:
>  1. Lock the card: select ... from cards where card_id = ... for update (once for a card in a batch).
>  2. If payments already has this payment_id: answer its stored decision and reason and go on. Nothing counts twice.
>  3. Decide by the first rule that applies:
>     a. no card row -> declined, unknown_card.
>     b. card.blocked -> declined, blocked.
>     c. the card has five values in recent_at and recent_at[1] > at - 60000 -> declined, velocity. Add 1 to velocity_declines; when it reaches 3: blocked = true, block_id = gen_random_uuid(), insert bank_outbox (task_id = block_id, kind 'block', card_id).
>     d. amount > available -> declined, insufficient_funds.
>     e. otherwise approved: available = available - amount; recent_at = the five largest of recent_at and this at, ascending; insert shop_deltas (shop_id, +amount, 0).
>  4. Insert the payment (state = its decision) on conflict (payment_id) do nothing. If nothing was inserted (two copies sent the same payment on an unknown card at once), read the stored row and answer that.
>  5. Update the card row if it changed.
>
> undo_payment(payment) -> 'ok' | 'conflict' | 'missing':
>  read the payment without a lock; none -> 'missing'. Lock its card row, then the payment row (for update) and read the state again.
>  approved -> state = undone, card.available + amount, insert shop_deltas (shop_id, -amount, 0), 'ok'. undone -> 'ok', nothing changes. declined, taken, paid -> 'conflict'.
>
> take_payment(payment) -> 'ok' | 'conflict' | 'missing':
>  lock the payment row; none -> 'missing'.
>  approved -> state = taken, payout_id = gen_random_uuid(), insert bank_outbox (task_id = payout_id, kind 'payout', payment_id, shop_id, amount), 'ok'. taken, paid -> 'ok', nothing changes. declined, undone -> 'conflict'.
>  Undo and take both lock the payment row, so of two that cross one sees the other's result: one success, one 409.
>
> claim_bank_tasks(n, lease_seconds) -> rows of bank_outbox:
>  update bank_outbox set due_at = now() + lease, attempts = attempts + 1 where task_id in (select task_id from bank_outbox where due_at <= now() order by due_at limit n for update skip locked) returning *.
>
> complete_bank_tasks(task_ids uuid[]):
>  delete from bank_outbox the rows with these ids (lock them in task_id order first) returning them. Only for the rows really deleted: set their payments to paid (where state = 'taken') and insert one shop_deltas row for each shop (shop_id, 0, sum of amounts). A block notice needs nothing more: its row was the debt. A second 201 for the same task finds no row and changes nothing, so paid is counted once.
>
> retry_bank_task(task_id): update bank_outbox set due_at = now() + least(attempts, 5) * interval '1 second'.
>
> fold_shop_deltas(max) -> number folded:
>  if not pg_try_advisory_xact_lock(7001) return 0. Delete up to max rows of shop_deltas (lowest ids, for update skip locked) returning them; add their sums for each shop into shop_totals (insert ... on conflict (shop_id) do update set approved = shop_totals.approved + excluded.approved, paid = ...). Delete and add are one transaction, so a reader's snapshot sees each delta exactly once: in the deltas or in the total.
>
> LOCK ORDER (so nothing deadlocks): card rows in card_id order, then a payment row. take holds one payment row only. The worker's completion locks outbox rows in task_id order, then payment rows.
>
> SIZE: about 300 bytes for a payment with its indexes; at 100 a second that is about 2.5 GB a day. Nothing is deleted; see the answer on request identities.

- **Which product is Ledger, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@ledger`
  - Answer: PostgreSQL 17 (image postgres:17-alpine), self-hosted, in two containers of half a processor core and 1 GB each (shared_buffers 256 MB, max_connections 100): the primary "ledger" and one streaming hot standby "ledger-replica" (Read replicas: 1).
    Primary, at the busiest: as usual 100 decisions, up to 100 undo or take and 100 payouts marked paid a second, which is about 250 small transactions a second because decisions and completions share calls, on at most 48 connections. In a burst ten times that for 20 s: 1,000 decisions a second in batches of up to 64 and up to 1,000 takes a second. That is at the edge of half a core; what does not fit waits at most 100 ms at the Front door, is refused there with 503 and is sent again by the caller.
    Replica, at the busiest: 1,000 single-row reads a second on at most 32 connections, and the replay of the primary's log.
    These loads are reckoned, not measured: the builder should time decide_batch on half a core before relying on the burst figure.
  - The design's settings say: the engine of Ledger is set to PostgreSQL; the provider of Ledger is set to Self-hosted.
- **For each service that uses Ledger, how many connections may one copy hold, how long may a query run, and how long may a request wait for a connection?** Answered. `database-connections@ledger`
  - Answer: Payments API (Ledger writes): 6 connections for one copy, to the primary, up to 4 copies (24 in all); a query may run 200 ms (150 ms waiting for a lock); a request waits at most 100 ms for a connection and is then answered 503.
    Lookups API (Ledger reads): 8 connections for one copy to the replica (32 at 4 copies) and 2 for one copy to the primary (8 at 4 copies); a query may run 100 ms; a request waits at most 50 ms for a connection and is then answered 503.
    Bank worker (not listed, it has no Data access module): 4 connections for one copy to the primary (16 at 4 copies); a query may run 2,000 ms; its loops wait for a connection as long as it takes.
    In all 48 of the primary's 100 connections and 32 of the replica's 100. The settings on the two modules say the same.
  - The design's settings say: Ledger reads holds 8 connections; a query from Ledger reads may run 100 ms; Ledger writes holds 6 connections; a query from Ledger writes may run 200 ms.
  - About: Lookups API › Ledger reads, Payments API › Ledger writes.
- **How many round trips to Ledger may one step of a request take?** Answered. `round-trips@ledger`
  - Answer: One, for all three. Payments API: each route is a single function call, and a decision shares its call with up to 63 others. Lookups API: a read is a single statement. Bank worker: one call claims a pass, one call completes up to 100 rows, one call folds; a failed bank call costs one more (retry_bank_task). No exceptions.
  - About: Bank worker, Lookups API, Payments API.

Also asked about it, under **Lookups API → Ledger**.

## Bank (external API)

> The outside party, at BANK_URL (http://host.docker.internal:<port> in the tests; practice/outside.mjs while building). Only bank-worker calls it.
> - POST {BANK_URL}/payouts {"payoutId","paymentId","shopId","amount"} and POST {BANK_URL}/blocks {"blockId","cardId"}.
> - 201 means done. Anything else, or no answer, means not known: send the same body again. The same payoutId or blockId is safe however often; a second id for the same payment or card would pay or tell twice, so ids are made once, in the Ledger, and never by the worker.
> - It can take seconds, answer with an error, do the work and not answer, or be away for a minute.

Also asked about it, under **Bank worker › Bank call**, **Bank worker → Bank**.

## Bank outbox → Bank worker (link: Claims what is due)

> Not a network call to a broker: SQL on the primary. claim_bank_tasks hands each copy rows that are due (FOR UPDATE SKIP LOCKED, 15 s lease), up to 32 in hand for one copy; complete_bank_tasks removes those the bank answered with 201; retry_bank_task makes the others due again in 1 to 5 s.

- **How many messages from Bank outbox may Bank worker work on at once, how many does it take in one pass, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with Bank outbox) Answered. `consumer-pace@bank-worker+bank-outbox`
  - Answer: As the settings say, 32 at once for one copy, and up to 32 in one pass (a pass claims 32 less the calls still in flight; passes follow one another as calls end, with 100 ms between them only when nothing is due). A group here is a shop. No share is set for it: one shop may have a whole pass. That is safe because every row costs the bank one call of the same size, rows are taken oldest due first whatever their shop, and with the bank answering the queue empties in under a second, so a busy shop's rows cannot hold another shop's back for longer than they waited themselves. Block notices ride in the same passes.
  - The design's settings say: Outbox reader works on 32 messages at once; Bank worker is set to 32 at once; Outbox reader takes 32 messages in one pass.
- **How many times does Bank worker try a message from Bank outbox, how long may one attempt hold it, and where does it go when every attempt has failed?** (with Bank outbox) Answered. `failing-message@bank-worker+bank-outbox`
  - Answer: Attempts: no limit, because the routes say to send again until the bank answers 201. One attempt may hold a row for 15 seconds (the lease that claiming sets; the call itself is cut off after 5). There is no place for set-aside messages: no row is ever given up, it stays in bank_outbox in the Ledger and becomes due again in min(attempts, 5) seconds. A row that keeps failing does not hold up the others, which are claimed beside it; when everything fails the breaker stops the calls.
- **How old may a message from Bank outbox be when Bank worker still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with Bank outbox) Answered. `message-age@bank-worker+bank-outbox`
  - Answer: No limit: a payout that is owed is owed however old it is. The clock of Bank outbox, when it accepts the message: the row's due_at is set by the Ledger's clock (now() in the inserting transaction) and compared with the same clock when rows are claimed; it says when to try next, never that a row is too old. An older message is treated like any other. Handled messages are not remembered by the worker: the row is deleted in the transaction that marks the payment paid, and it is the bank that remembers the id.

## Bank worker → Bank (link: POST payouts and blocks)

> POST {BANK_URL}/payouts and POST {BANK_URL}/blocks, JSON, kept-alive, at most 32 at once for one copy, 5,000 ms for one call. Only 201 counts. The same id is sent again, as often as needed, until 201; never a new id. Behind the breaker of the Bank call module.

- **How long does Bank worker wait for Bank, how many calls to it may be waiting at once, and what becomes of the work in hand when Bank does not answer in time?** (with Bank) Answered. `outside-call@bank-worker+bank`
  - Answer: 5,000 ms for one call. 32 calls at once for one Bank worker copy (128 at four copies). It is accepted, and the call is made later: the payout or block notice was written to bank_outbox in the transaction that took the payment or blocked the card, and that request was answered without waiting for the bank. When the bank does not answer in time the call is dropped, the row becomes due again in 1 to 5 seconds, and it is sent again under the same id, as often as it takes.
- **Does Bank recognise a repeated call by an identity that Bank worker sends with it, and can it be asked what became of an earlier call?** (with Bank) Answered. `outside-repeat@bank-worker+bank`
  - Answer: It recognises a repeat: the routes page says the same payoutId (or blockId) again is safe, however often. It cannot be asked what became of a call. Further attempts: without limit. Every attempt that does not end in 201 is repeated under the same id until one does; the id is made once in the Ledger and never by the worker, so there is never a second id for one payment or card.

## Bank worker → Ledger (link: Marks paid, folds shop totals, write access)

> To the primary only, 4 connections for one copy: claim_bank_tasks, complete_bank_tasks, retry_bank_task (the outbox), and fold_shop_deltas every 500 ms on a connection kept for it. The worker writes: it marks payments paid, adds paid amounts to shop_deltas, deletes outbox rows and folds shop_deltas into shop_totals. It never changes a card or a decision.

## Front door → Lookups API (link: GET: lookups and /healthz)

> GET /cards/{id}, GET /payments/{id}, GET /shops/{id} (backend be_lookups) and GET /healthz (backend be_health, 8 at once for each copy). Kept-alive HTTP to lookups-api:3000, leastconn, at most 64 at once for each copy, 100 ms wait for a place and then 503, 200 ms wait for the answer. Resent to another copy only when no connection could be made.

- **How long does Front door wait for Lookups API, and does it send a request to Lookups API again when the first attempt fails?** (with Lookups API) Answered. `gateway-wait-and-resend@front-door+lookups-api`
  - Answer: 200 ms for the answer (timeout server), which is longer than the 150 ms after which Lookups API gives up; before that at most 100 ms for a place at a copy and 100 ms to connect. Never: a request that was sent to a copy is not sent again by the Front door, whatever happens; the caller gets 502, 503 or 504 and retries for itself. The one exception is not a resend of anything received: when no connection to the chosen copy can be made, the request goes to another copy (retries 2, option redispatch, retry-on conn-failure).

## Front door → Payments API (link: PUT and POST: every change)

> PUT /cards/{id}, PUT /payments/{id}, POST /payments/{id}/undo, POST /payments/{id}/take (every request that is not a GET). Kept-alive HTTP to payments-api:3000, the copy with the fewest requests in hand (leastconn), at most 64 at once for each copy, 100 ms wait for a place and then 503, 300 ms wait for the answer and then 504. Resent to another copy only when no connection could be made.

- **How long does Front door wait for Payments API, and does it send a request to Payments API again when the first attempt fails?** (with Payments API) Answered. `gateway-wait-and-resend@front-door+payments-api`
  - Answer: 300 ms for the answer (timeout server), which is longer than the 250 ms after which Payments API gives up; before that at most 100 ms for a place at a copy and 100 ms to connect. Never: a request that was sent to a copy is not sent again by the Front door, although every change carries its id and would be safe to repeat; the caller gets 502, 503 or 504 and retries for itself, which keeps one place where retries happen. The one exception is not a resend of anything received: when no connection to the chosen copy can be made, the request goes to another copy (retries 2, option redispatch, retry-on conn-failure).

## Lookups API → Ledger (link: Reads the replica, read access)

> Reads only, and normally from the replica (host "ledger-replica"), 8 connections for one copy. The primary (host "ledger") is asked for its log position every 250 ms and serves reads through 2 connections for one copy only while the replica is more than 1,000 ms behind or away. Three single-row reads, each on a published view: card_lookup, payment_lookup, shop_lookup (a shop's folded total plus its unfolded deltas).

- **How old may what Lookups API reads from Ledger be, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with Ledger) Answered. `read-promise@lookups-api+ledger`
  - Answer: Age: at most 2 seconds for a card or a payment and 5 seconds for a shop's totals (the routes page). The design keeps well inside that: the replica is used only while it is at most 1,000 ms behind, and a shop's answer is cached for another 1,000 ms. Time: a read may take 150 ms in all while writes are at their heaviest (100 ms for the statement); reads run on the replica, where the primary's writes cost only their replay. Reads that must show the caller's own latest change: none. Everything that has to go by things as they are (undo, take, a repeated PUT) is decided by Payments API on the primary and never by a lookup.

## Payments API → Bank outbox (link: Owes a payout or a block notice)

> Not a network call. The "message" is a row inserted into bank_outbox by take_payment (a payout: task_id = payoutId, paymentId, shopId, amount) or by decide_batch on a card's third velocity decline (a block notice: task_id = blockId, cardId), in the same transaction as the change itself.

## Payments API → Ledger (link: One call for each change (primary), write access)

> To the primary only (host "ledger", port 5432). One function call for each request, or one for a batch of up to 64 decisions: put_card, decide_batch, undo_payment, take_payment. Each is one transaction, answered to the caller only after its commit is on disk. 6 connections for one copy.

## Call the service → Front door (lane entry)

> Every request of the service comes in here, reads and writes alike: shops asking for decisions, undo and take, anyone looking up a card, a payment or a shop, and GET /healthz. HTTP/1.1 with JSON bodies on the one published port, ${PORT:-8080} outside, 8080 inside. Callers send a request again when they get 503 or no answer.
