# Guardrails for Card payments

Picked from 92 generic guardrails for the design at revision 10 (blueprint version 3): 37 of them apply here, at 62 places. Each is listed once, under the piece whose builder has to act on it; "with" names the other pieces it is about. "Check" is what a tester can do from outside.

Flows in this design:

- **Call the service (upload lane)** enters at Front door and reaches Lookups API, Payments API, Ledger, Bank outbox, Bank worker and Bank.

## Front door (gateway)

### Flow: Call the service (upload lane)

- **`gateway-waits-longer-than-service`** (with Lookups API)
  - Because Front door must agree with Lookups API on how long a request may take, the time Front door waits for Lookups API (not written down yet) is longer than the time limit of Lookups API itself (150 ms): a slow request ends with the answer of Lookups API, never with Front door cutting it off while Lookups API is still working.
  - Why: A front door that gives up first hides the service's own answer from the caller and leaves the service working on a request nobody is waiting for.
  - Check: Slow a request inside Lookups API until its own time limit passes: the caller, going through Front door, receives the timeout answer of Lookups API and not an error made up by Front door.
- **`gateway-waits-longer-than-service`** (with Payments API)
  - Because Front door must agree with Payments API on how long a request may take, the time Front door waits for Payments API (not written down yet) is longer than the time limit of Payments API itself (250 ms): a slow request ends with the answer of Payments API, never with Front door cutting it off while Payments API is still working.
  - Why: A front door that gives up first hides the service's own answer from the caller and leaves the service working on a request nobody is waiting for.
  - Check: Slow a request inside Payments API until its own time limit passes: the caller, going through Front door, receives the timeout answer of Payments API and not an error made up by Front door.
- **`gateway-resends-only-safe-requests`** (with Lookups API)
  - When Front door sends a request to Lookups API again after a failure or a timeout in between, the first attempt may already have been carried out: Front door repeats only requests that change nothing or that carry a request identity Lookups API recognises, and never a change without one.
  - Why: A front door that retries by itself turns one request from the user into two at the service, and the user never knows.
  - Check: Have Lookups API carry out a change and cut the connection before its answer reaches Front door: the change exists once, whatever Front door did next.
- **`gateway-resends-only-safe-requests`** (with Payments API)
  - When Front door sends a request to Payments API again after a failure or a timeout in between, the first attempt may already have been carried out: Front door repeats only requests that change nothing or that carry a request identity Payments API recognises, and never a change without one.
  - Why: A front door that retries by itself turns one request from the user into two at the service, and the user never knows.
  - Check: Have Payments API carry out a change and cut the connection before its answer reaches Front door: the change exists once, whatever Front door did next.
- **`gateway-stops-sending-first`** (with Lookups API)
  - Because Front door must stop sending requests to a copy of Lookups API before that copy stops taking them, a copy that is told to stop first says that it is leaving, goes on serving until Front door has stopped sending to it, and only then closes; and a copy that has just started gets no requests until it says it is ready.
  - Why: If a copy closes first, the front door keeps sending it requests, and each one fails until the front door notices.
  - Check: Under steady traffic through Front door, stop one copy of Lookups API and start another: no request fails or is cut off.
- **`gateway-stops-sending-first`** (with Payments API)
  - Because Front door must stop sending requests to a copy of Payments API before that copy stops taking them, a copy that is told to stop first says that it is leaving, goes on serving until Front door has stopped sending to it, and only then closes; and a copy that has just started gets no requests until it says it is ready.
  - Why: If a copy closes first, the front door keeps sending it requests, and each one fails until the front door notices.
  - Check: Under steady traffic through Front door, stop one copy of Payments API and start another: no request fails or is cut off.
- **`excess-refused-at-the-way-in`**
  - When more requests of one kind arrive at Front door than the design allows for that kind, the excess is refused at the way in, against a limit that kind has to itself: it is not passed on to be refused further in, and a burst of one kind does not make the other kinds that come in through Front door late.
  - Why: Excess that is passed inward takes capacity from every piece it crosses before it is refused, so a burst of one kind of request delays all the kinds that share the way in.
  - Check: Send one kind of request through Front door far above its limit while another kind arrives at its usual rate: the answer times of the second kind stay as they were, and the refusals of the first are given at the way in.
- **`ready-made-part-carries-its-load`**
  - When Front door is the first piece to use up its allowance, it sets the limit of the whole system: the load Front door must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Front door on its written allowance and measure it: Front door carries the load with room to spare.

## Lookups API (service)

### Flow: Call the service (upload lane)

- **`copies-no-private-state`**
  - When more than one copy of Lookups API is running (this design allows 4) and one caller's requests land on different copies, every copy must answer as a single copy would: nothing a later request depends on may be kept only in one copy's memory or on its own disk.
  - Why: State held by one copy makes an answer depend on which copy a request happens to reach, and it is gone when that copy stops.
  - Check: Run several copies of Lookups API behind one address, send one caller's sequence of requests to alternating copies, and compare the answers with the same sequence sent to a single copy: they must be identical.
- **`stop-finishes-requests`**
  - When a copy of Lookups API is told to stop while it is handling requests, it takes no new ones, finishes those in hand or fails them with an answer the caller can safely retry, and exits within a time limit that is chosen and written down.
  - Why: A copy that simply exits cuts requests off halfway and leaves callers unsure whether their change happened.
  - Check: Send a steady stream of requests to several copies of Lookups API, stop one copy, and check that no caller sees a dropped connection: every request gets a complete answer or an explicit refusal it can retry.
- **`store-restart-recovery`** (with Ledger)
  - When Ledger restarts or the connection to it is cut, Lookups API must recover by itself: broken connections are thrown away, the first piece of work after Ledger is back succeeds, and nobody has to restart Lookups API.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Ledger while Lookups API is at work: errors are confined to the outage, and Lookups API carries on afterwards without anyone touching it.
- **`request-time-limit`**
  - When a request to Lookups API has been running for 150 ms, Lookups API answers that it timed out and stops the work still going on for that request (queries, calls onward) instead of letting it run on unseen.
  - Why: Work that outlives its request holds connections and capacity for an answer nobody is waiting for.
  - Check: Slow a dependency of Lookups API beyond the limit: the caller gets a timeout answer at about the limit, and the dependency sees the work for that request stop shortly after.
- **`refuse-when-full`**
  - When Lookups API is already handling as many requests as it may at once (64), it refuses the next one immediately with an explicit 'busy, try again later' instead of queueing it without bound, and it returns to normal by itself once the burst is over.
  - Why: A service that accepts everything during a burst slows down for everyone, runs out of memory and has to be restarted.
  - Check: Send Lookups API more simultaneous requests than the limit: the excess is refused at once with an answer that can be retried, the accepted requests finish in their usual time, and after the burst Lookups API answers normally without a restart.
- **`reader-not-held-up-by-writer`** (with Ledger and Bank worker)
  - Because Lookups API must keep answering from Ledger while Bank worker is writing to it heavily, Bank worker changes it in short transactions and makes large changes in small batches, Lookups API reads only what Bank worker has set out for readers, with queries that do not wait on write locks, and the time Lookups API may take under the heaviest write load is chosen and written down.
  - Why: Long write transactions, and reads that touch the writer's own working tables, make every reader stall whenever the writer is busy.
  - Check: Run the heaviest write load of Bank worker and measure the answer times of Lookups API meanwhile: they stay within the written figure.
- **`reader-not-held-up-by-writer`** (with Ledger and Payments API)
  - Because Lookups API must keep answering from Ledger while Payments API is writing to it heavily, Payments API changes it in short transactions and makes large changes in small batches, Lookups API reads only what Payments API has set out for readers, with queries that do not wait on write locks, and the time Lookups API may take under the heaviest write load is chosen and written down.
  - Why: Long write transactions, and reads that touch the writer's own working tables, make every reader stall whenever the writer is busy.
  - Check: Run the heaviest write load of Payments API and measure the answer times of Lookups API meanwhile: they stay within the written figure.
- **`background-data-may-lag`** (with Ledger and Bank worker)
  - When writes are heavy and Bank worker falls behind on the messages waiting for it, what Lookups API reads from Ledger is older than what has happened: Lookups API still answers quickly from what is there, never presents it as up to the moment, and how far behind it may be, and what users are shown when it is further, is chosen and written down.
  - Why: Data filled in the background is always somewhat behind, and an interface that presents it as exact shows users wrong figures or missing items after every burst.
  - Check: Pause Bank worker, make changes that would alter what Lookups API shows, and query Lookups API, which must answer fast with the older data and not with an error, then resume Bank worker and check that Lookups API catches up completely.
- **`dead-copy-stops-getting-requests`**
  - When a copy of Lookups API dies without warning, requests stop being sent to it within the time the design sets, a request that never reached it is sent to another copy or failed back to its caller as the design says, and a request that may have reached it is sent again only if it changes nothing or carries a request identity.
  - Why: Until a dead copy is noticed its share of the requests fails, and a request sent again without knowing whether it arrived makes its change twice.
  - Check: Kill one copy of Lookups API outright under steady traffic and count the failed requests: they stop within the set time, and no change has been made twice.
- **`few-round-trips-for-a-step`** (with Ledger)
  - When one step of a request needs several statements in Ledger, Lookups API sends them in as few round trips as the step allows, as one call wherever Ledger can take them together and never more than the design sets for a step: it does not send them one at a time in a loop.
  - Why: Every round trip costs the store processor time and the request a wait, so a step sent statement by statement costs several times what it costs as one call, and the store becomes the limit of the whole system.
  - Check: Count the round trips from Lookups API to Ledger for one request of each kind: none takes more than the design sets, and the count does not grow with the number of records the step touches.

## Lookups API › Health check (custom module)

### Flow: Call the service (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Health check needs a store, a queue, another service or an outside party that Lookups API is not linked to in the design, the link is drawn first: the code written for Health check reaches nothing outside Lookups API except the pieces Lookups API is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Lookups API from reaching anything except the pieces it is linked to in the design, then exercise everything Health check does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Health check has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Lookups API shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Lookups API something that Health check has to finish later, stop every copy of Lookups API before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Lookups API › Ledger reads (data-access module)

### Flow: Call the service (upload lane)

- **`query-time-limit`** (with Ledger)
  - When a query from Ledger reads runs longer than 100 ms, it is stopped inside Ledger itself, not merely abandoned by Lookups API, and its connection goes back into use in working order.
  - Why: A query the service has stopped waiting for keeps running in the database, holding locks and a connection, unless the database is told to stop it.
  - Check: Run a deliberately slow query through Lookups API: shortly after the limit it is no longer among the queries running in Ledger, and the next requests succeed.
- **`connection-wait-bounded`** (with Ledger)
  - When every connection from Ledger reads to Ledger is busy (the pool holds 8), a request that needs one waits no longer than a time that is chosen and written down and is then refused as busy; and the pools of all copies of Lookups API added together stay within the number of connections Ledger accepts.
  - Why: Requests queueing without limit for a connection turn a slow database into a service that answers nobody, and too many copies with full pools lock each other out of the database.
  - Check: Hold every pooled connection of Lookups API with slow queries and send more requests, which must be refused as busy within the written wait, then run the largest allowed number of copies under load and check that Ledger refuses no connection.
- **`read-own-change-on-replica`** (with Ledger)
  - When a caller reads through Ledger reads straight after changing something, a replica of Ledger may not have the change yet: the reads that must show a caller's own latest change are listed in writing and go to the primary, and every other read through Ledger reads tolerates an older answer without failing and without flipping between older and newer.
  - Why: Replicas lag most just when writes are heaviest, so a user's own change seems to vanish straight after they made it.
  - Check: Under heavy writes to Ledger, change a record and read it back at once through Lookups API, repeatedly: on the listed read paths the new value always comes back, and on no path does a newer value give way to an older one.

## Lookups API › Lookup routes (custom module)

### Flow: Call the service (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Lookup routes needs a store, a queue, another service or an outside party that Lookups API is not linked to in the design, the link is drawn first: the code written for Lookup routes reaches nothing outside Lookups API except the pieces Lookups API is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Lookups API from reaching anything except the pieces it is linked to in the design, then exercise everything Lookup routes does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Lookup routes has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Lookups API shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Lookups API something that Lookup routes has to finish later, stop every copy of Lookups API before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Payments API (service)

### Flow: Call the service (upload lane)

- **`copies-no-private-state`**
  - When more than one copy of Payments API is running (this design allows 4) and one caller's requests land on different copies, every copy must answer as a single copy would: nothing a later request depends on may be kept only in one copy's memory or on its own disk.
  - Why: State held by one copy makes an answer depend on which copy a request happens to reach, and it is gone when that copy stops.
  - Check: Run several copies of Payments API behind one address, send one caller's sequence of requests to alternating copies, and compare the answers with the same sequence sent to a single copy: they must be identical.
- **`versions-side-by-side`** (with Ledger)
  - When a new version of Payments API starts while copies of the previous version are still running, both must work on Ledger at the same time: a change to how data is stored there must stay readable and writable by the previous version until none of its copies is left.
  - Why: A storage change that only the new version understands breaks the old copies still serving, or is overwritten by them.
  - Check: Run the previous and the new version of Payments API together against one Ledger, give both the same mix of work, and check that neither fails or loses what the other wrote.
- **`stop-finishes-requests`**
  - When a copy of Payments API is told to stop while it is handling requests, it takes no new ones, finishes those in hand or fails them with an answer the caller can safely retry, and exits within a time limit that is chosen and written down.
  - Why: A copy that simply exits cuts requests off halfway and leaves callers unsure whether their change happened.
  - Check: Send a steady stream of requests to several copies of Payments API, stop one copy, and check that no caller sees a dropped connection: every request gets a complete answer or an explicit refusal it can retry.
- **`store-restart-recovery`** (with Ledger)
  - When Ledger restarts or the connection to it is cut, Payments API must recover by itself: broken connections are thrown away, the first piece of work after Ledger is back succeeds, and nobody has to restart Payments API.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Ledger while Payments API is at work: errors are confined to the outage, and Payments API carries on afterwards without anyone touching it.
- **`request-time-limit`**
  - When a request to Payments API has been running for 250 ms, Payments API answers that it timed out and stops the work still going on for that request (queries, calls onward) instead of letting it run on unseen.
  - Why: Work that outlives its request holds connections and capacity for an answer nobody is waiting for.
  - Check: Slow a dependency of Payments API beyond the limit: the caller gets a timeout answer at about the limit, and the dependency sees the work for that request stop shortly after.
- **`same-record-at-once`** (with Ledger)
  - When Payments API makes two changes to the same record in Ledger at the same instant (two requests, or two messages handled side by side), or tries twice at once to create the thing with the same key, neither change is lost without notice and the thing exists once: Payments API never looks first and writes afterwards as two steps; it relies on the store's own uniqueness rule for creation and on a single atomic statement or a version check for changes, and the loser retries or is told that the thing already exists.
  - Why: A check followed by a write passes for both of two simultaneous changes, so one overwrites the other or a duplicate is created.
  - Check: Have Payments API make two conflicting changes to one record at the same instant, many times over, and check that the end state always reflects both or that one of them is reported as a conflict, then have it make two identical creations at once and check that one thing exists.
- **`refuse-when-full`**
  - When Payments API is already handling as many requests as it may at once (64), it refuses the next one immediately with an explicit 'busy, try again later' instead of queueing it without bound, and it returns to normal by itself once the burst is over.
  - Why: A service that accepts everything during a burst slows down for everyone, runs out of memory and has to be restarted.
  - Check: Send Payments API more simultaneous requests than the limit: the excess is refused at once with an answer that can be retried, the accepted requests finish in their usual time, and after the burst Payments API answers normally without a restart.
- **`repeated-request-once`**
  - When a caller sends Payments API the same change twice (a double click, a retry after a timeout, a resend by something in between), the change happens once and the second request gets the first one's answer: every changing request accepts an identity chosen by the caller, Payments API remembers identities and their answers for a period that is chosen and written down, and the same identity with different content is refused.
  - Why: Callers cannot tell a lost request from a lost answer, so they send again, and without an identity the service cannot tell a resend from a new request.
  - Check: Send Payments API one changing request twice with the same identity, first one after the other and then at the same instant, and check that one change exists and both answers match, then send that identity with different content and check that it is refused.
- **`dead-copy-stops-getting-requests`**
  - When a copy of Payments API dies without warning, requests stop being sent to it within the time the design sets, a request that never reached it is sent to another copy or failed back to its caller as the design says, and a request that may have reached it is sent again only if it changes nothing or carries a request identity.
  - Why: Until a dead copy is noticed its share of the requests fails, and a request sent again without knowing whether it arrived makes its change twice.
  - Check: Kill one copy of Payments API outright under steady traffic and count the failed requests: they stop within the set time, and no change has been made twice.
- **`few-round-trips-for-a-step`** (with Ledger)
  - When one step of a request needs several statements in Ledger, Payments API sends them in as few round trips as the step allows, as one call wherever Ledger can take them together and never more than the design sets for a step: it does not send them one at a time in a loop.
  - Why: Every round trip costs the store processor time and the request a wait, so a step sent statement by statement costs several times what it costs as one call, and the store becomes the limit of the whole system.
  - Check: Count the round trips from Payments API to Ledger for one request of each kind: none takes more than the design sets, and the count does not grow with the number of records the step touches.

## Payments API › Ledger writes (data-access module)

### Flow: Call the service (upload lane)

- **`query-time-limit`** (with Ledger)
  - When a query from Ledger writes runs longer than 200 ms, it is stopped inside Ledger itself, not merely abandoned by Payments API, and its connection goes back into use in working order.
  - Why: A query the service has stopped waiting for keeps running in the database, holding locks and a connection, unless the database is told to stop it.
  - Check: Run a deliberately slow query through Payments API: shortly after the limit it is no longer among the queries running in Ledger, and the next requests succeed.
- **`connection-wait-bounded`** (with Ledger)
  - When every connection from Ledger writes to Ledger is busy (the pool holds 6), a request that needs one waits no longer than a time that is chosen and written down and is then refused as busy; and the pools of all copies of Payments API added together stay within the number of connections Ledger accepts.
  - Why: Requests queueing without limit for a connection turn a slow database into a service that answers nobody, and too many copies with full pools lock each other out of the database.
  - Check: Hold every pooled connection of Payments API with slow queries and send more requests, which must be refused as busy within the written wait, then run the largest allowed number of copies under load and check that Ledger refuses no connection.

## Payments API › Outbox writer (event-publisher module)

### Flow: Call the service (upload lane)

- **`change-and-message-together`** (with Bank outbox and Ledger)
  - Because Payments API must change Ledger and announce the change on Bank outbox as one decision, the change and the message to be sent are saved in Ledger in a single transaction, and Outbox writer sends saved messages afterwards, trying again until Bank outbox has accepted each one: a change whose message never goes out, or a message about a change that was rolled back, is never seen.
  - Why: Writing to a store and to a queue as two separate steps leaves them disagreeing whenever a stop or an error falls between the two.
  - Check: While Payments API is making changes, make Bank outbox unreachable and kill Payments API right after a change has been stored: once both are back, Bank outbox receives a message for every stored change and none for a change that failed.
- **`saved-messages-identified-and-ordered`** (with Bank outbox and Ledger)
  - When Outbox writer has sent a saved message but stops before recording that it did, it sends that message again after the restart: every message therefore carries a stable identity by which consumers of Bank outbox drop the repeat, and messages about one subject leave in the order their changes were committed to Ledger, even when several copies of Payments API are sending at once.
  - Why: The sender of saved messages repeats by design, and with several copies sending in parallel it also reorders unless it is prevented from doing so.
  - Check: Kill Payments API between sending a message and recording it as sent, and check that consumers of Bank outbox see the same message identity twice and apply it once, then make several quick changes to one subject and check that their messages arrive in order.

## Payments API › Payment rules (custom module)

### Flow: Call the service (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Payment rules needs a store, a queue, another service or an outside party that Payments API is not linked to in the design, the link is drawn first: the code written for Payment rules reaches nothing outside Payments API except the pieces Payments API is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Payments API from reaching anything except the pieces it is linked to in the design, then exercise everything Payment rules does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Payment rules has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Payments API shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Payments API something that Payment rules has to finish later, stop every copy of Payments API before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Ledger (database)

### Flow: Call the service (upload lane)

- **`ready-made-part-carries-its-load`**
  - When Ledger is the first piece to use up its allowance, it sets the limit of the whole system: the load Ledger must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Ledger on its written allowance and measure it: Ledger carries the load with room to spare.

## Bank outbox (queue, work-queue)

### Flow: Call the service (upload lane)

- **`ready-made-part-carries-its-load`**
  - When Bank outbox is the first piece to use up its allowance, it sets the limit of the whole system: the load Bank outbox must carry and the processor and memory allowance it gets are written down, and the product chosen for it is shown to carry that load on that allowance before anything is built to depend on it.
  - Why: Products that do the same job differ widely in what one request costs them, and a ready-made part that runs out first caps the system however well the rest is built.
  - Check: Drive the written load through Bank outbox on its written allowance and measure it: Bank outbox carries the load with room to spare.

## Bank worker (worker)

### Flow: Call the service (upload lane)

- **`versions-side-by-side`** (with Ledger)
  - When a new version of Bank worker starts while copies of the previous version are still running, both must work on Ledger at the same time: a change to how data is stored there must stay readable and writable by the previous version until none of its copies is left.
  - Why: A storage change that only the new version understands breaks the old copies still serving, or is overwritten by them.
  - Check: Run the previous and the new version of Bank worker together against one Ledger, give both the same mix of work, and check that neither fails or loses what the other wrote.
- **`old-and-new-message-formats`** (with Bank outbox)
  - When Bank worker still runs its previous version while a publisher of Bank outbox already sends a newer message format, or the other way round, Bank worker must still deal with every message: formats change only in ways an older reader can ignore, and a message Bank worker cannot understand is set aside where it can be seen, never dropped and never allowed to block the messages behind it.
  - Why: Publishers and consumers never change at the same instant, and messages already waiting in the queue were written by the old version.
  - Check: Publish messages in the old and the new format interleaved while old and new copies of Bank worker are running, and check that every message is either handled or visibly set aside and that none holds up the ones behind it.
- **`acknowledge-after-effect`** (with Bank outbox)
  - When Bank worker stops partway through a message from Bank outbox, that message must be delivered again and completed after the restart: a message is acknowledged only once its effects are safely stored, never on receipt.
  - Why: Acknowledging first and working afterwards loses every message that was in hand when the consumer stopped.
  - Check: Publish a batch to Bank outbox, kill Bank worker while it is working through it, start it again, and check that the effect of every message in the batch is present.
- **`store-restart-recovery`** (with Ledger)
  - When Ledger restarts or the connection to it is cut, Bank worker must recover by itself: broken connections are thrown away, the first piece of work after Ledger is back succeeds, and nobody has to restart Bank worker.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Ledger while Bank worker is at work: errors are confined to the outage, and Bank worker carries on afterwards without anyone touching it.
- **`outside-call-bounded`** (with Bank and its module Bank call)
  - When Bank does not answer Bank worker within a time limit that must be chosen and written down, Bank worker stops waiting, releases whatever the call was holding and gives its own caller a defined answer, while requests that do not need Bank go on being served as before.
  - Why: Without a time limit, calls waiting on a slow outside party pile up until the service can no longer answer anything at all.
  - Check: Make Bank accept connections and never answer: requests to Bank worker that need it get a defined failure within the time limit, and requests that do not need it are answered as fast as before.
- **`outside-outcome-unknown`** (with Bank and its module Bank call)
  - When a call from Bank worker that changes something at Bank times out or loses its connection, the outcome is unknown, not failed: Bank worker records the attempt as unresolved and settles it, by asking Bank or by repeating the call under the same request identity, before it reports a failure or starts a fresh attempt.
  - Why: Treating a timeout as a failure repeats changes that the outside party had in fact already made.
  - Check: Have Bank carry out a change and drop its reply: afterwards the change exists exactly once at Bank, and Bank worker reports it as done, not as failed.
- **`message-applied-once`** (with Bank outbox and its module Outbox reader)
  - When Bank outbox delivers a message to Bank worker more than once (after a missed acknowledgement, a replay, or because two copies of Bank worker held it at the same time), its effect is applied once: every message carries a stable identity given by its publisher, and Bank worker records that identity as handled in the same step that stores the effect.
  - Why: Queues deliver again whenever they are unsure, so an effect that is not safe to repeat will be repeated.
  - Check: Deliver one message to Bank worker twice, and separately kill Bank worker after it has stored a message's effect and before it acknowledges: in both cases the system ends in the same state as after a single delivery.
- **`older-message-does-not-win`** (with Bank outbox)
  - When a message about some subject reaches Bank worker after a newer message about the same subject (held up by a retry, a backlog, another partition of Bank outbox, or one of several handlers working at once), it must not undo the newer state or bring back something since removed: each message carries its subject's version, and Bank worker ignores one that is not newer than what it has already applied.
  - Why: Order is not kept across retries, partitions and parallel handlers, so the last message to arrive is not always the latest.
  - Check: Publish a first and then a second change, or a removal, for one subject and deliver them to Bank worker in reverse order: the end state reflects the second.
- **`failing-message-set-aside`** (with Bank outbox and its module Outbox reader)
  - When a message from Bank outbox fails every time Bank worker tries it, Bank worker stops after a number of attempts that must be chosen and written down, moves the message together with the reason to a place for set-aside messages that must be chosen and written down, and carries on with the messages behind it; a set-aside message can be looked at and sent round again once the cause is fixed.
  - Why: One message that can never succeed otherwise blocks everything behind it, or is retried for ever, or is silently dropped.
  - Check: Publish to Bank outbox a message that cannot be processed, followed by a valid one: the valid one is handled, and the bad one turns up in the set-aside place once the stated attempts are used up.
- **`same-record-at-once`** (with Ledger)
  - When Bank worker makes two changes to the same record in Ledger at the same instant (two requests, or two messages handled side by side), or tries twice at once to create the thing with the same key, neither change is lost without notice and the thing exists once: Bank worker never looks first and writes afterwards as two steps; it relies on the store's own uniqueness rule for creation and on a single atomic statement or a version check for changes, and the loser retries or is told that the thing already exists.
  - Why: A check followed by a write passes for both of two simultaneous changes, so one overwrites the other or a duplicate is created.
  - Check: Have Bank worker make two conflicting changes to one record at the same instant, many times over, and check that the end state always reflects both or that one of them is reported as a conflict, then have it make two identical creations at once and check that one thing exists.
- **`burst-waits-in-queue`** (with Bank outbox and its module Outbox reader)
  - When messages arrive in Bank outbox faster than Bank worker can handle them, or Bank worker is stopped, Bank worker still takes on only so many at a time (32) and the rest wait in Bank outbox, which keeps them only so long (a time that must be chosen and written down): the age of the oldest waiting message can be read from outside, and what is done when it nears that limit is written down, because a message that ages out is lost without any error.
  - Why: A consumer that takes in everything a burst offers exhausts itself or the stores behind it, and a backlog left too long is deleted by the queue without a word.
  - Check: Stop Bank worker, publish a burst far larger than it handles at once and watch the age of the oldest waiting message grow, then start Bank worker: the number of messages in hand never exceeds the stated number and every message is handled before the queue would have dropped it.
- **`few-round-trips-for-a-step`** (with Ledger)
  - When one step of a request needs several statements in Ledger, Bank worker sends them in as few round trips as the step allows, as one call wherever Ledger can take them together and never more than the design sets for a step: it does not send them one at a time in a loop.
  - Why: Every round trip costs the store processor time and the request a wait, so a step sent statement by statement costs several times what it costs as one call, and the store becomes the limit of the whole system.
  - Check: Count the round trips from Bank worker to Ledger for one request of each kind: none takes more than the design sets, and the count does not grow with the number of records the step touches.
- **`one-group-cannot-fill-a-pass`** (with Bank outbox and its module Outbox reader)
  - When one group (a tenant, a zone, a key) has far more messages waiting in Bank outbox than the others, Bank worker still gives that group no more than its share of one pass, so that messages for the other groups are taken up in the same pass and not after the busy group is done.
  - Why: Work taken in the order it arrived lets one busy group fill every place in a pass, and the work of every other group then waits for as long as that group stays busy.
  - Check: Give Bank outbox a large backlog for one group and then a single message for another: Bank worker starts on that message within the time of one pass, not after the backlog.
- **`message-age-by-one-clock`** (with Bank outbox and its module Outbox reader)
  - When Bank worker has to judge how old a message from Bank outbox is, to drop one that is too old or to act before a deadline, it goes by a time that one named part stamped on the message at one named moment (when it was sent, or when it was received): it does not compare a stamp from another part's clock with its own as if the two clocks agreed.
  - Why: An age judged by the wrong clock or at the wrong moment is off by the time in transit or by the difference between two clocks, so good messages are dropped or stale ones acted on.
  - Check: Hold a message back in Bank outbox and deliver it to Bank worker once just inside and once just outside the age the design allows, by the stamp the design names: the first is acted on and the second is not, whatever the clock of the receiving copy says.
- **`attempt-ends-before-redelivery`** (with Bank outbox and its module Outbox reader)
  - When one attempt at a message takes longer than Bank outbox lets Bank worker hold it, Bank outbox hands the message to another copy while the first is still at work: an attempt is given up before that moment or keeps telling Bank outbox that it is still at work, and a copy that has lost a message does not go on to complete its effects.
  - Why: A hold time shorter than the work turns every slow message into two copies working on it at once, which doubles the load just when the consumer is slowest.
  - Check: Make one message take Bank worker longer than the hold time: the attempt is either given up in time or seen to extend its hold, and the effect of the message appears once.

## Bank worker › Bank call (external-call module)

### Flow: Call the service (upload lane)

- **`breaker-stops-calling`** (with Bank)
  - When Bank fails call after call, Bank call stops calling it for a pause that is chosen and written down, answers at once in the meantime, and lets a single trial call through before it resumes in full.
  - Why: Hammering a party that is down delays its recovery and makes every caller wait for a failure that is already certain.
  - Check: Keep Bank failing and count the calls that reach it from Bank worker, which must stop after the first failures, then restore Bank and check that after the pause one call arrives, succeeds, and normal traffic resumes.

## Bank worker › Outbox reader (event-consumer module)

### Flow: Call the service (upload lane)

- **`handled-memory-outlasts-redelivery`** (with Bank outbox)
  - When a message comes round again after Outbox reader has forgotten that it handled it, the message is applied a second time: Outbox reader must remember handled messages (for a period that must be chosen and written down) at least as long as Bank outbox can still deliver one again (it keeps messages for a time that is not written down yet, and a replay may come as late as a delay that is not written down yet after the first delivery).
  - Why: Deduplication that forgets sooner than the queue does protects against quick repeats only, not against a replay after an outage.
  - Check: Let Outbox reader handle a message, wait or move the clock to just short of the longest delay at which Bank outbox can deliver it again, and deliver it again: it must not be applied a second time.

## Bank worker › Shop totals fold (custom module)

### Flow: Call the service (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Shop totals fold needs a store, a queue, another service or an outside party that Bank worker is not linked to in the design, the link is drawn first: the code written for Shop totals fold reaches nothing outside Bank worker except the pieces Bank worker is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Bank worker from reaching anything except the pieces it is linked to in the design, then exercise everything Shop totals fold does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Shop totals fold has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Bank worker shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Bank worker something that Shop totals fold has to finish later, stop every copy of Bank worker before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

