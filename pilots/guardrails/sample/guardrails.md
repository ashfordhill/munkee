# Guardrails for Sample System

Picked from 92 generic guardrails for the design at revision 52 (blueprint version 3): 48 of them apply here, at 74 places. Each is listed once, under the piece whose builder has to act on it; "with" names the other pieces it is about. "Check" is what a tester can do from outside.

Flows in this design:

- **Read (download lane)** enters at Service B and reaches Cache A, Database A and Database B.
- **Write (upload lane)** enters at Service A and reaches Database A, Database B, External A, Identity A, Queue A and Worker A.

## Service B (service)

### Flow: Read (download lane)

- **`copies-no-private-state`**
  - When more than one copy of Service B is running (this design allows a number that is not written down yet, so assume several) and one caller's requests land on different copies, every copy must answer as a single copy would: nothing a later request depends on may be kept only in one copy's memory or on its own disk.
  - Why: State held by one copy makes an answer depend on which copy a request happens to reach, and it is gone when that copy stops.
  - Check: Run several copies of Service B behind one address, send one caller's sequence of requests to alternating copies, and compare the answers with the same sequence sent to a single copy: they must be identical.
- **`stop-finishes-requests`**
  - When a copy of Service B is told to stop while it is handling requests, it takes no new ones, finishes those in hand or fails them with an answer the caller can safely retry, and exits within a time limit that is chosen and written down.
  - Why: A copy that simply exits cuts requests off halfway and leaves callers unsure whether their change happened.
  - Check: Send a steady stream of requests to several copies of Service B, stop one copy, and check that no caller sees a dropped connection: every request gets a complete answer or an explicit refusal it can retry.
- **`store-restart-recovery`** (with Cache A)
  - When Cache A restarts or the connection to it is cut, Service B must recover by itself: broken connections are thrown away, the first piece of work after Cache A is back succeeds, and nobody has to restart Service B.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Cache A while Service B is at work: errors are confined to the outage, and Service B carries on afterwards without anyone touching it.
- **`store-restart-recovery`** (with Database A)
  - When Database A restarts or the connection to it is cut, Service B must recover by itself: broken connections are thrown away, the first piece of work after Database A is back succeeds, and nobody has to restart Service B.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Database A while Service B is at work: errors are confined to the outage, and Service B carries on afterwards without anyone touching it.
- **`store-restart-recovery`** (with Database B)
  - When Database B restarts or the connection to it is cut, Service B must recover by itself: broken connections are thrown away, the first piece of work after Database B is back succeeds, and nobody has to restart Service B.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Database B while Service B is at work: errors are confined to the outage, and Service B carries on afterwards without anyone touching it.
- **`request-time-limit`**
  - When a request to Service B has been running for 1000 ms, Service B answers that it timed out and stops the work still going on for that request (queries, calls onward) instead of letting it run on unseen.
  - Why: Work that outlives its request holds connections and capacity for an answer nobody is waiting for.
  - Check: Slow a dependency of Service B beyond the limit: the caller gets a timeout answer at about the limit, and the dependency sees the work for that request stop shortly after.
- **`refuse-when-full`**
  - When Service B is already handling as many requests as it may at once (1000), it refuses the next one immediately with an explicit 'busy, try again later' instead of queueing it without bound, and it returns to normal by itself once the burst is over.
  - Why: A service that accepts everything during a burst slows down for everyone, runs out of memory and has to be restarted.
  - Check: Send Service B more simultaneous requests than the limit: the excess is refused at once with an answer that can be retried, the accepted requests finish in their usual time, and after the burst Service B answers normally without a restart.
- **`excess-refused-at-the-way-in`**
  - When more requests of one kind arrive at Service B than the design allows for that kind, the excess is refused at the way in, against a limit that kind has to itself: it is not passed on to be refused further in, and a burst of one kind does not make the other kinds that come in through Service B late.
  - Why: Excess that is passed inward takes capacity from every piece it crosses before it is refused, so a burst of one kind of request delays all the kinds that share the way in.
  - Check: Send one kind of request through Service B far above its limit while another kind arrives at its usual rate: the answer times of the second kind stay as they were, and the refusals of the first are given at the way in.
- **`dead-copy-stops-getting-requests`**
  - When a copy of Service B dies without warning, requests stop being sent to it within the time the design sets, a request that never reached it is sent to another copy or failed back to its caller as the design says, and a request that may have reached it is sent again only if it changes nothing or carries a request identity.
  - Why: Until a dead copy is noticed its share of the requests fails, and a request sent again without knowing whether it arrived makes its change twice.
  - Check: Kill one copy of Service B outright under steady traffic and count the failed requests: they stop within the set time, and no change has been made twice.
- **`few-round-trips-for-a-step`** (with Database A)
  - When one step of a request needs several statements in Database A, Service B sends them in as few round trips as the step allows, as one call wherever Database A can take them together and never more than the design sets for a step: it does not send them one at a time in a loop.
  - Why: Every round trip costs the store processor time and the request a wait, so a step sent statement by statement costs several times what it costs as one call, and the store becomes the limit of the whole system.
  - Check: Count the round trips from Service B to Database A for one request of each kind: none takes more than the design sets, and the count does not grow with the number of records the step touches.
- **`few-round-trips-for-a-step`** (with Database B)
  - When one step of a request needs several statements in Database B, Service B sends them in as few round trips as the step allows, as one call wherever Database B can take them together and never more than the design sets for a step: it does not send them one at a time in a loop.
  - Why: Every round trip costs the store processor time and the request a wait, so a step sent statement by statement costs several times what it costs as one call, and the store becomes the limit of the whole system.
  - Check: Count the round trips from Service B to Database B for one request of each kind: none takes more than the design sets, and the count does not grow with the number of records the step touches.

### Flows: Read (download lane) and Write (upload lane)

- **`reader-not-held-up-by-writer`** (with Database A and Service A)
  - Because Service B must keep answering from Database A while Service A is writing to it heavily, Service A changes it in short transactions and makes large changes in small batches, Service B reads only what Service A has set out for readers, with queries that do not wait on write locks, and the time Service B may take under the heaviest write load is chosen and written down.
  - Why: Long write transactions, and reads that touch the writer's own working tables, make every reader stall whenever the writer is busy.
  - Check: Run the heaviest write load of Service A and measure the answer times of Service B meanwhile: they stay within the written figure.
- **`reader-not-held-up-by-writer`** (with Database B and Worker A)
  - Because Service B must keep answering from Database B while Worker A is writing to it heavily, Worker A changes it in short transactions and makes large changes in small batches, Service B reads only what Worker A has set out for readers, with queries that do not wait on write locks, and the time Service B may take under the heaviest write load is chosen and written down.
  - Why: Long write transactions, and reads that touch the writer's own working tables, make every reader stall whenever the writer is busy.
  - Check: Run the heaviest write load of Worker A and measure the answer times of Service B meanwhile: they stay within the written figure.
- **`background-data-may-lag`** (with Database B and Worker A)
  - When writes are heavy and Worker A falls behind on the messages waiting for it, what Service B reads from Database B is older than what has happened: Service B still answers quickly from what is there, never presents it as up to the moment, and how far behind it may be, and what users are shown when it is further, is chosen and written down.
  - Why: Data filled in the background is always somewhat behind, and an interface that presents it as exact shows users wrong figures or missing items after every burst.
  - Check: Pause Worker A, make changes that would alter what Service B shows, and query Service B, which must answer fast with the older data and not with an error, then resume Worker A and check that Service B catches up completely.

## Service B › Loader A (data-access module)

### Flow: Read (download lane)

- **`query-time-limit`** (with Database A)
  - When a query from Loader A runs longer than 2000 ms, it is stopped inside Database A itself, not merely abandoned by Service B, and its connection goes back into use in working order.
  - Why: A query the service has stopped waiting for keeps running in the database, holding locks and a connection, unless the database is told to stop it.
  - Check: Run a deliberately slow query through Service B: shortly after the limit it is no longer among the queries running in Database A, and the next requests succeed.
- **`connection-wait-bounded`** (with Database A)
  - When every connection from Loader A to Database A is busy (the pool holds 10), a request that needs one waits no longer than a time that is chosen and written down and is then refused as busy; and the pools of all copies of Service B added together stay within the number of connections Database A accepts.
  - Why: Requests queueing without limit for a connection turn a slow database into a service that answers nobody, and too many copies with full pools lock each other out of the database.
  - Check: Hold every pooled connection of Service B with slow queries and send more requests, which must be refused as busy within the written wait, then run the largest allowed number of copies under load and check that Database A refuses no connection.
- **`read-own-change-on-replica`** (with Database A)
  - When a caller reads through Loader A straight after changing something, a replica of Database A may not have the change yet: the reads that must show a caller's own latest change are listed in writing and go to the primary, and every other read through Loader A tolerates an older answer without failing and without flipping between older and newer.
  - Why: Replicas lag most just when writes are heaviest, so a user's own change seems to vanish straight after they made it.
  - Check: Under heavy writes to Database A, change a record and read it back at once through Service B, repeatedly: on the listed read paths the new value always comes back, and on no path does a newer value give way to an older one.

## Service B › Loader B (data-access module)

### Flow: Read (download lane)

- **`query-time-limit`** (with Database B)
  - When a query from Loader B runs longer than a time limit that must be chosen and written down, it is stopped inside Database B itself, not merely abandoned by Service B, and its connection goes back into use in working order.
  - Why: A query the service has stopped waiting for keeps running in the database, holding locks and a connection, unless the database is told to stop it.
  - Check: Run a deliberately slow query through Service B: shortly after the limit it is no longer among the queries running in Database B, and the next requests succeed.
- **`connection-wait-bounded`** (with Database B)
  - When every connection from Loader B to Database B is busy (the pool holds a number that must be chosen and written down), a request that needs one waits no longer than a time that is chosen and written down and is then refused as busy; and the pools of all copies of Service B added together stay within the number of connections Database B accepts.
  - Why: Requests queueing without limit for a connection turn a slow database into a service that answers nobody, and too many copies with full pools lock each other out of the database.
  - Check: Hold every pooled connection of Service B with slow queries and send more requests, which must be refused as busy within the written wait, then run the largest allowed number of copies under load and check that Database B refuses no connection.

## Service B › Reader A (cache-reader module)

### Flow: Read (download lane)

- **`cache-is-only-a-copy`** (with Cache A and Database A)
  - When Cache A is empty, slow or unreachable, Reader A still gives the right answer from Database A: a failure of Cache A alone never fails a request, a slow cache is given up on within a time that is chosen and written down, and after Cache A has lost everything the answers are the same as before, only slower.
  - Why: A cache that the service cannot work without is no longer a cache but a second database that nobody is looking after.
  - Check: Stop Cache A under traffic and check that requests keep succeeding, then empty it and check that the answers are unchanged.
- **`cache-fill-never-goes-back`** (with Cache A and Database A)
  - When a record changes in Database A while a read that loaded the old value is still on its way to fill Cache A, the old value must not end up there: every entry carries its record's version, an older version never replaces a newer one, and a change shows through Reader A no later than a bound that is chosen and written down (entries live for 300 s).
  - Why: An old read that finishes after a newer write leaves stale data in the cache for a full lifetime with nothing to correct it.
  - Check: Change a record repeatedly while reading it in parallel, then stop changing and keep reading: once the written bound has passed only the final value is ever returned, and the value never flips back to an older one.
- **`missing-then-created`**
  - When a key that was looked up and found missing is created afterwards, Reader A finds it no later than 30 s after its creation: a remembered 'not there' never outlives that time.
  - Why: A cached 'not found' hides a newly created record from the very caller who has just created it.
  - Check: Look up through Service B a key that does not exist, create it, and look it up again repeatedly: it is found within the stated time.
- **`one-load-per-missing-key`** (with Cache A and Database A)
  - When many requests miss Cache A for the same key at the same instant, one of them loads it from Database A and the rest wait for that result and share it, a failure included, each within its own time limit: the number of loads that reach the store for one key does not grow with the number of requests waiting.
  - Why: When a popular entry expires, every request in flight would otherwise hit the store at once, just when it is busiest.
  - Check: Empty the entry for one key, send Service B a large number of simultaneous requests for it, and count the loads the store receives for that key: the count stays small and does not rise with the number of requests.

## Cache A (cache)

### Flow: Read (download lane)

- **`every-entry-expires`**
  - When nothing removes an entry from Cache A, it expires by itself: every entry is written with a lifetime (300 s in this design) and none is stored for ever.
  - Why: An entry without a lifetime that misses its invalidation once stays wrong until somebody notices.
  - Check: Write an entry to Cache A through the system, change its source without going through the system, and read again after the stated lifetime: the new value is returned.
- **`ready-made-part-carries-its-load`**
  - When Cache A is the first piece to use up its allowance, it sets the limit of the whole system: the load Cache A must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Cache A on its written allowance and measure it: Cache A carries the load with room to spare.

## Database A (database)

### Flows: Read (download lane) and Write (upload lane)

- **`ready-made-part-carries-its-load`**
  - When Database A is the first piece to use up its allowance, it sets the limit of the whole system: the load Database A must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Database A on its written allowance and measure it: Database A carries the load with room to spare.

## Database B (database)

### Flows: Read (download lane) and Write (upload lane)

- **`ready-made-part-carries-its-load`**
  - When Database B is the first piece to use up its allowance, it sets the limit of the whole system: the load Database B must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Database B on its written allowance and measure it: Database B carries the load with room to spare.

## Service A (service)

### Flow: Write (upload lane)

- **`copies-no-private-state`**
  - When more than one copy of Service A is running (this design allows 4) and one caller's requests land on different copies, every copy must answer as a single copy would: nothing a later request depends on may be kept only in one copy's memory or on its own disk.
  - Why: State held by one copy makes an answer depend on which copy a request happens to reach, and it is gone when that copy stops.
  - Check: Run several copies of Service A behind one address, send one caller's sequence of requests to alternating copies, and compare the answers with the same sequence sent to a single copy: they must be identical.
- **`versions-side-by-side`** (with Database A)
  - When a new version of Service A starts while copies of the previous version are still running, both must work on Database A at the same time: a change to how data is stored there must stay readable and writable by the previous version until none of its copies is left.
  - Why: A storage change that only the new version understands breaks the old copies still serving, or is overwritten by them.
  - Check: Run the previous and the new version of Service A together against one Database A, give both the same mix of work, and check that neither fails or loses what the other wrote.
- **`stop-finishes-requests`**
  - When a copy of Service A is told to stop while it is handling requests, it takes no new ones, finishes those in hand or fails them with an answer the caller can safely retry, and exits within a time limit that is chosen and written down.
  - Why: A copy that simply exits cuts requests off halfway and leaves callers unsure whether their change happened.
  - Check: Send a steady stream of requests to several copies of Service A, stop one copy, and check that no caller sees a dropped connection: every request gets a complete answer or an explicit refusal it can retry.
- **`store-restart-recovery`** (with Database A)
  - When Database A restarts or the connection to it is cut, Service A must recover by itself: broken connections are thrown away, the first piece of work after Database A is back succeeds, and nobody has to restart Service A.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Database A while Service A is at work: errors are confined to the outage, and Service A carries on afterwards without anyone touching it.
- **`outside-call-bounded`** (with External A and its module Caller A)
  - When External A does not answer Service A within 800 ms, Service A stops waiting, releases whatever the call was holding and gives its own caller a defined answer, while requests that do not need External A go on being served as before.
  - Why: Without a time limit, calls waiting on a slow outside party pile up until the service can no longer answer anything at all.
  - Check: Make External A accept connections and never answer: requests to Service A that need it get a defined failure within the time limit, and requests that do not need it are answered as fast as before.
- **`outside-outcome-unknown`** (with External A and its module Caller A)
  - When a call from Service A that changes something at External A times out or loses its connection, the outcome is unknown, not failed: Service A records the attempt as unresolved and settles it, by asking External A or by repeating the call under the same request identity, before it reports a failure or starts a fresh attempt.
  - Why: Treating a timeout as a failure repeats changes that the outside party had in fact already made.
  - Check: Have External A carry out a change and drop its reply: afterwards the change exists exactly once at External A, and Service A reports it as done, not as failed.
- **`retry-same-identity`** (with External A)
  - When Service A repeats a call to External A (further attempts allowed: 2, 200 ms apart), every attempt of one operation carries the same request identity so that External A applies it once, and a call that External A cannot recognise as a repeat is not retried at all.
  - Why: A retry of a call whose first attempt did arrive performs the operation a second time.
  - Check: Let the first attempt from Service A reach External A and lose its reply: after the retries External A shows the effect of the operation exactly once.
- **`deadline-fits`** (with External A and its module Caller A)
  - When Service A calls External A while answering a request of its own, the call and all its retries together must fit inside the time Service A itself is allowed (3000 ms): Service A gives up rather than start an attempt that cannot finish in the time that is left.
  - Why: Work that carries on after the original caller has stopped waiting is pure load, and its result is thrown away.
  - Check: Slow External A down until the time limit of Service A has passed: Service A answers its own caller with a timeout at that limit, and no further call for that request reaches External A afterwards.
- **`request-time-limit`**
  - When a request to Service A has been running for 3000 ms, Service A answers that it timed out and stops the work still going on for that request (queries, calls onward) instead of letting it run on unseen.
  - Why: Work that outlives its request holds connections and capacity for an answer nobody is waiting for.
  - Check: Slow a dependency of Service A beyond the limit: the caller gets a timeout answer at about the limit, and the dependency sees the work for that request stop shortly after.
- **`same-record-at-once`** (with Database A)
  - When Service A makes two changes to the same record in Database A at the same instant (two requests, or two messages handled side by side), or tries twice at once to create the thing with the same key, neither change is lost without notice and the thing exists once: Service A never looks first and writes afterwards as two steps; it relies on the store's own uniqueness rule for creation and on a single atomic statement or a version check for changes, and the loser retries or is told that the thing already exists.
  - Why: A check followed by a write passes for both of two simultaneous changes, so one overwrites the other or a duplicate is created.
  - Check: Have Service A make two conflicting changes to one record at the same instant, many times over, and check that the end state always reflects both or that one of them is reported as a conflict, then have it make two identical creations at once and check that one thing exists.
- **`refuse-when-full`**
  - When Service A is already handling as many requests as it may at once (200), it refuses the next one immediately with an explicit 'busy, try again later' instead of queueing it without bound, and it returns to normal by itself once the burst is over.
  - Why: A service that accepts everything during a burst slows down for everyone, runs out of memory and has to be restarted.
  - Check: Send Service A more simultaneous requests than the limit: the excess is refused at once with an answer that can be retried, the accepted requests finish in their usual time, and after the burst Service A answers normally without a restart.
- **`repeated-request-once`**
  - When a caller sends Service A the same change twice (a double click, a retry after a timeout, a resend by something in between), the change happens once and the second request gets the first one's answer: every changing request accepts an identity chosen by the caller, Service A remembers identities and their answers for a period that is chosen and written down, and the same identity with different content is refused.
  - Why: Callers cannot tell a lost request from a lost answer, so they send again, and without an identity the service cannot tell a resend from a new request.
  - Check: Send Service A one changing request twice with the same identity, first one after the other and then at the same instant, and check that one change exists and both answers match, then send that identity with different content and check that it is refused.
- **`excess-refused-at-the-way-in`**
  - When more requests of one kind arrive at Service A than the design allows for that kind, the excess is refused at the way in, against a limit that kind has to itself: it is not passed on to be refused further in, and a burst of one kind does not make the other kinds that come in through Service A late.
  - Why: Excess that is passed inward takes capacity from every piece it crosses before it is refused, so a burst of one kind of request delays all the kinds that share the way in.
  - Check: Send one kind of request through Service A far above its limit while another kind arrives at its usual rate: the answer times of the second kind stay as they were, and the refusals of the first are given at the way in.
- **`dead-copy-stops-getting-requests`**
  - When a copy of Service A dies without warning, requests stop being sent to it within the time the design sets, a request that never reached it is sent to another copy or failed back to its caller as the design says, and a request that may have reached it is sent again only if it changes nothing or carries a request identity.
  - Why: Until a dead copy is noticed its share of the requests fails, and a request sent again without knowing whether it arrived makes its change twice.
  - Check: Kill one copy of Service A outright under steady traffic and count the failed requests: they stop within the set time, and no change has been made twice.
- **`few-round-trips-for-a-step`** (with Database A)
  - When one step of a request needs several statements in Database A, Service A sends them in as few round trips as the step allows, as one call wherever Database A can take them together and never more than the design sets for a step: it does not send them one at a time in a loop.
  - Why: Every round trip costs the store processor time and the request a wait, so a step sent statement by statement costs several times what it costs as one call, and the store becomes the limit of the whole system.
  - Check: Count the round trips from Service A to Database A for one request of each kind: none takes more than the design sets, and the count does not grow with the number of records the step touches.

## Service A › Caller A (external-call module)

### Flow: Write (upload lane)

- **`breaker-stops-calling`** (with External A)
  - When External A fails call after call, Caller A stops calling it for a pause that is chosen and written down, answers at once in the meantime, and lets a single trial call through before it resumes in full.
  - Why: Hammering a party that is down delays its recovery and makes every caller wait for a failure that is already certain.
  - Check: Keep External A failing and count the calls that reach it from Service A, which must stop after the first failures, then restore External A and check that after the pause one call arrives, succeeds, and normal traffic resumes.

## Service A › Guard A (auth-guard module)

### Flow: Write (upload lane)

- **`guard-fails-closed`** (with Identity A)
  - When Identity A is slow or away, Guard A goes on accepting what it can still verify by itself and refuses everything it cannot: a request is never let through unverified because the check could not be made.
  - Why: A guard that opens when its identity provider is down turns an outage into a breach.
  - Check: Stop Identity A and call Service A: a request without valid proof of identity is refused, and no request is admitted that would have been refused while Identity A was up.
- **`guard-follows-key-change`** (with Identity A)
  - When Identity A replaces the keys it signs tokens with, Guard A accepts tokens signed with the new key without a restart of Service A, and stops accepting tokens signed with a key that Identity A has withdrawn.
  - Why: A guard that loads keys once rejects every user after a routine key change, or goes on trusting a key that was withdrawn because it leaked.
  - Check: Change the signing key at Identity A: a token issued afterwards is accepted by a copy of Service A that was already running, and a token signed with the withdrawn key is refused.
- **`withdrawn-sign-in-stops-working`** (with Identity A)
  - When a sign-in is withdrawn (the user signs out everywhere, or the account is blocked), Guard A stops accepting its token within the time the design sets: at once only if every request is checked with Identity A or against a list of withdrawn tokens, and otherwise no later than the token's own life, which is then kept short.
  - Why: A token is proof that travels with the request, so unless something checks it against the present it stays good after the right it stood for is gone.
  - Check: Withdraw a signed-in user at Identity A and go on calling Service A with the token they hold: the calls are refused within the time the design sets.

## Service A › Publisher A (event-publisher module)

### Flow: Write (upload lane)

- **`change-and-message-together`** (with Queue A and Database A)
  - Because Service A must change Database A and announce the change on Queue A as one decision, the change and the message to be sent are saved in Database A in a single transaction, and Publisher A sends saved messages afterwards, trying again until Queue A has accepted each one: a change whose message never goes out, or a message about a change that was rolled back, is never seen.
  - Why: Writing to a store and to a queue as two separate steps leaves them disagreeing whenever a stop or an error falls between the two.
  - Check: While Service A is making changes, make Queue A unreachable and kill Service A right after a change has been stored: once both are back, Queue A receives a message for every stored change and none for a change that failed.
- **`saved-messages-identified-and-ordered`** (with Queue A and Database A)
  - When Publisher A has sent a saved message but stops before recording that it did, it sends that message again after the restart: every message therefore carries a stable identity by which consumers of Queue A drop the repeat, and messages about one subject leave in the order their changes were committed to Database A, even when several copies of Service A are sending at once.
  - Why: The sender of saved messages repeats by design, and with several copies sending in parallel it also reorders unless it is prevented from doing so.
  - Check: Kill Service A between sending a message and recording it as sent, and check that consumers of Queue A see the same message identity twice and apply it once, then make several quick changes to one subject and check that their messages arrive in order.

## Service A › Rules A (custom module)

### Flow: Write (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Rules A needs a store, a queue, another service or an outside party that Service A is not linked to in the design, the link is drawn first: the code written for Rules A reaches nothing outside Service A except the pieces Service A is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Service A from reaching anything except the pieces it is linked to in the design, then exercise everything Rules A does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Rules A has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Service A shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Service A something that Rules A has to finish later, stop every copy of Service A before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Service A › Store A (data-access module)

### Flow: Write (upload lane)

- **`query-time-limit`** (with Database A)
  - When a query from Store A runs longer than 1500 ms, it is stopped inside Database A itself, not merely abandoned by Service A, and its connection goes back into use in working order.
  - Why: A query the service has stopped waiting for keeps running in the database, holding locks and a connection, unless the database is told to stop it.
  - Check: Run a deliberately slow query through Service A: shortly after the limit it is no longer among the queries running in Database A, and the next requests succeed.
- **`connection-wait-bounded`** (with Database A)
  - When every connection from Store A to Database A is busy (the pool holds 20), a request that needs one waits no longer than a time that is chosen and written down and is then refused as busy; and the pools of all copies of Service A added together stay within the number of connections Database A accepts.
  - Why: Requests queueing without limit for a connection turn a slow database into a service that answers nobody, and too many copies with full pools lock each other out of the database.
  - Check: Hold every pooled connection of Service A with slow queries and send more requests, which must be refused as busy within the written wait, then run the largest allowed number of copies under load and check that Database A refuses no connection.

## Identity A (identity)

### Flow: Write (upload lane)

- **`ready-made-part-carries-its-load`**
  - When Identity A is the first piece to use up its allowance, it sets the limit of the whole system: the load Identity A must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Identity A on its written allowance and measure it: Identity A carries the load with room to spare.

## Queue A (queue, topic)

### Flow: Write (upload lane)

- **`ready-made-part-carries-its-load`**
  - When Queue A is the first piece to use up its allowance, it sets the limit of the whole system: the load Queue A must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Queue A on its written allowance and measure it: Queue A carries the load with room to spare.

## Worker A (worker)

### Flow: Write (upload lane)

- **`versions-side-by-side`** (with Database B)
  - When a new version of Worker A starts while copies of the previous version are still running, both must work on Database B at the same time: a change to how data is stored there must stay readable and writable by the previous version until none of its copies is left.
  - Why: A storage change that only the new version understands breaks the old copies still serving, or is overwritten by them.
  - Check: Run the previous and the new version of Worker A together against one Database B, give both the same mix of work, and check that neither fails or loses what the other wrote.
- **`old-and-new-message-formats`** (with Queue A)
  - When Worker A still runs its previous version while a publisher of Queue A already sends a newer message format, or the other way round, Worker A must still deal with every message: formats change only in ways an older reader can ignore, and a message Worker A cannot understand is set aside where it can be seen, never dropped and never allowed to block the messages behind it.
  - Why: Publishers and consumers never change at the same instant, and messages already waiting in the queue were written by the old version.
  - Check: Publish messages in the old and the new format interleaved while old and new copies of Worker A are running, and check that every message is either handled or visibly set aside and that none holds up the ones behind it.
- **`acknowledge-after-effect`** (with Queue A)
  - When Worker A stops partway through a message from Queue A, that message must be delivered again and completed after the restart: a message is acknowledged only once its effects are safely stored, never on receipt.
  - Why: Acknowledging first and working afterwards loses every message that was in hand when the consumer stopped.
  - Check: Publish a batch to Queue A, kill Worker A while it is working through it, start it again, and check that the effect of every message in the batch is present.
- **`store-restart-recovery`** (with Database B)
  - When Database B restarts or the connection to it is cut, Worker A must recover by itself: broken connections are thrown away, the first piece of work after Database B is back succeeds, and nobody has to restart Worker A.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Database B while Worker A is at work: errors are confined to the outage, and Worker A carries on afterwards without anyone touching it.
- **`message-applied-once`** (with Queue A and its module Consumer A)
  - When Queue A delivers a message to Worker A more than once (after a missed acknowledgement, a replay, or because two copies of Worker A held it at the same time), its effect is applied once: every message carries a stable identity given by its publisher, and Worker A records that identity as handled in the same step that stores the effect.
  - Why: Queues deliver again whenever they are unsure, so an effect that is not safe to repeat will be repeated.
  - Check: Deliver one message to Worker A twice, and separately kill Worker A after it has stored a message's effect and before it acknowledges: in both cases the system ends in the same state as after a single delivery.
- **`older-message-does-not-win`** (with Queue A)
  - When a message about some subject reaches Worker A after a newer message about the same subject (held up by a retry, a backlog, another partition of Queue A, or one of several handlers working at once), it must not undo the newer state or bring back something since removed: each message carries its subject's version, and Worker A ignores one that is not newer than what it has already applied.
  - Why: Order is not kept across retries, partitions and parallel handlers, so the last message to arrive is not always the latest.
  - Check: Publish a first and then a second change, or a removal, for one subject and deliver them to Worker A in reverse order: the end state reflects the second.
- **`failing-message-set-aside`** (with Queue A and its module Consumer A)
  - When a message from Queue A fails every time Worker A tries it, Worker A stops after 5 retries, moves the message together with the reason to a place for set-aside messages that must be chosen and written down, and carries on with the messages behind it; a set-aside message can be looked at and sent round again once the cause is fixed.
  - Why: One message that can never succeed otherwise blocks everything behind it, or is retried for ever, or is silently dropped.
  - Check: Publish to Queue A a message that cannot be processed, followed by a valid one: the valid one is handled, and the bad one turns up in the set-aside place once the stated attempts are used up.
- **`same-record-at-once`** (with Database B)
  - When Worker A makes two changes to the same record in Database B at the same instant (two requests, or two messages handled side by side), or tries twice at once to create the thing with the same key, neither change is lost without notice and the thing exists once: Worker A never looks first and writes afterwards as two steps; it relies on the store's own uniqueness rule for creation and on a single atomic statement or a version check for changes, and the loser retries or is told that the thing already exists.
  - Why: A check followed by a write passes for both of two simultaneous changes, so one overwrites the other or a duplicate is created.
  - Check: Have Worker A make two conflicting changes to one record at the same instant, many times over, and check that the end state always reflects both or that one of them is reported as a conflict, then have it make two identical creations at once and check that one thing exists.
- **`burst-waits-in-queue`** (with Queue A and its module Consumer A)
  - When messages arrive in Queue A faster than Worker A can handle them, or Worker A is stopped, Worker A still takes on only so many at a time (4) and the rest wait in Queue A, which keeps them only so long (86400 s): the age of the oldest waiting message can be read from outside, and what is done when it nears that limit is written down, because a message that ages out is lost without any error.
  - Why: A consumer that takes in everything a burst offers exhausts itself or the stores behind it, and a backlog left too long is deleted by the queue without a word.
  - Check: Stop Worker A, publish a burst far larger than it handles at once and watch the age of the oldest waiting message grow, then start Worker A: the number of messages in hand never exceeds the stated number and every message is handled before the queue would have dropped it.
- **`few-round-trips-for-a-step`** (with Database B)
  - When one step of a request needs several statements in Database B, Worker A sends them in as few round trips as the step allows, as one call wherever Database B can take them together and never more than the design sets for a step: it does not send them one at a time in a loop.
  - Why: Every round trip costs the store processor time and the request a wait, so a step sent statement by statement costs several times what it costs as one call, and the store becomes the limit of the whole system.
  - Check: Count the round trips from Worker A to Database B for one request of each kind: none takes more than the design sets, and the count does not grow with the number of records the step touches.
- **`one-group-cannot-fill-a-pass`** (with Queue A and its module Consumer A)
  - When one group (a tenant, a zone, a key) has far more messages waiting in Queue A than the others, Worker A still gives that group no more than its share of one pass, so that messages for the other groups are taken up in the same pass and not after the busy group is done.
  - Why: Work taken in the order it arrived lets one busy group fill every place in a pass, and the work of every other group then waits for as long as that group stays busy.
  - Check: Give Queue A a large backlog for one group and then a single message for another: Worker A starts on that message within the time of one pass, not after the backlog.
- **`message-age-by-one-clock`** (with Queue A and its module Consumer A)
  - When Worker A has to judge how old a message from Queue A is, to drop one that is too old or to act before a deadline, it goes by a time that one named part stamped on the message at one named moment (when it was sent, or when it was received): it does not compare a stamp from another part's clock with its own as if the two clocks agreed.
  - Why: An age judged by the wrong clock or at the wrong moment is off by the time in transit or by the difference between two clocks, so good messages are dropped or stale ones acted on.
  - Check: Hold a message back in Queue A and deliver it to Worker A once just inside and once just outside the age the design allows, by the stamp the design names: the first is acted on and the second is not, whatever the clock of the receiving copy says.
- **`attempt-ends-before-redelivery`** (with Queue A and its module Consumer A)
  - When one attempt at a message takes longer than Queue A lets Worker A hold it, Queue A hands the message to another copy while the first is still at work: an attempt is given up before that moment or keeps telling Queue A that it is still at work, and a copy that has lost a message does not go on to complete its effects.
  - Why: A hold time shorter than the work turns every slow message into two copies working on it at once, which doubles the load just when the consumer is slowest.
  - Check: Make one message take Worker A longer than the hold time: the attempt is either given up in time or seen to extend its hold, and the effect of the message appears once.

## Worker A › Consumer A (event-consumer module)

### Flow: Write (upload lane)

- **`handled-memory-outlasts-redelivery`** (with Queue A)
  - When a message comes round again after Consumer A has forgotten that it handled it, the message is applied a second time: Consumer A must remember handled messages (for a period that must be chosen and written down) at least as long as Queue A can still deliver one again (it keeps messages for 86400 s, and a replay may come as late as a delay that is not written down yet after the first delivery).
  - Why: Deduplication that forgets sooner than the queue does protects against quick repeats only, not against a replay after an outage.
  - Check: Let Consumer A handle a message, wait or move the clock to just short of the longest delay at which Queue A can deliver it again, and deliver it again: it must not be applied a second time.

## Worker A › Store B (data-access module)

### Flow: Write (upload lane)

- **`query-time-limit`** (with Database B)
  - When a query from Store B runs longer than a time limit that must be chosen and written down, it is stopped inside Database B itself, not merely abandoned by Worker A, and its connection goes back into use in working order.
  - Why: A query the service has stopped waiting for keeps running in the database, holding locks and a connection, unless the database is told to stop it.
  - Check: Run a deliberately slow query through Worker A: shortly after the limit it is no longer among the queries running in Database B, and the next requests succeed.
- **`connection-wait-bounded`** (with Database B)
  - When every connection from Store B to Database B is busy (the pool holds a number that must be chosen and written down), a request that needs one waits no longer than a time that is chosen and written down and is then refused as busy; and the pools of all copies of Worker A added together stay within the number of connections Database B accepts.
  - Why: Requests queueing without limit for a connection turn a slow database into a service that answers nobody, and too many copies with full pools lock each other out of the database.
  - Check: Hold every pooled connection of Worker A with slow queries and send more requests, which must be refused as busy within the written wait, then run the largest allowed number of copies under load and check that Database B refuses no connection.

## Worker A › Task A (scheduled-task module)

### Flow: Write (upload lane)

- **`timer-one-copy-per-run`** (with Database B)
  - When several copies of Worker A are running as Task A falls due (every 600 s), exactly one of them runs it, and a copy that stalls and wakes up after another has taken the run over must not be able to record its result: what is due is judged by one clock, that of Database B, and a run's completion is accepted only from the copy that holds that run.
  - Why: Without a single holder for each run every copy does the job, and a slow copy overwrites the work of the one that replaced it.
  - Check: Run several copies of Worker A over several intervals and count the visible effects of Task A, which must be one per interval, then pause the copy that holds a run until another takes it over, resume it, and check that the effect still appears once.
- **`timer-missed-runs-fold`**
  - When Worker A was stopped for several intervals of Task A, or one run takes longer than the interval (600 s), the missed runs fold into a single run as soon as one can start: runs of Task A never overlap and never queue up one for each run that was missed.
  - Why: Replaying every missed run after an outage floods the system just as it recovers, and overlapping runs do the same work twice.
  - Check: Stop every copy of Worker A for several intervals and start one again: Task A runs once, promptly, and then returns to its normal rhythm.
- **`timer-run-can-be-repeated`**
  - When a run of Task A stops partway (its copy is stopped, or loses the run to another) and the task runs again, the new run must finish the job without repeating what was already done: every run works from the present state of the data, never from a list drawn up by an earlier run and never on the assumption that the last run finished.
  - Why: A job that assumes the previous run completed either skips the unfinished part for ever or repeats its effects.
  - Check: Kill the copy of Worker A that is running Task A halfway through its work, let the next run complete, and compare the end state with that of an uninterrupted run: they must be the same, with no effect applied twice.
- **`run-shared-between-groups`**
  - When one group (a tenant, a zone, a key) has far more work due than the others, a run of Task A still takes on no more than that group's share, so that what is due for the other groups is done in the same run and not an interval later.
  - Why: A run that takes due work in the order it fell due lets one busy group use it up, and the others fall behind by a whole interval each time.
  - Check: Make far more work due for one group than one run of Task A takes on, and a single item due for another group: that item is done in the next run.

