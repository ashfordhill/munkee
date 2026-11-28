# Guardrails for Ride dispatch

Picked from 82 generic guardrails for the design at revision 66 (blueprint version 3): 26 of them apply here, at 59 places. Each is listed once, under the piece whose builder has to act on it; "with" names the other pieces it is about. "Check" is what a tester can do from outside.

Flows in this design:

- **Ride and drive (upload lane)** enters at Front door and reaches Position intake, Ride API, Position store, Ride database, Work list, Dispatcher, Driver app gateway and Payment provider.

## Front door (gateway)

### Flow: Ride and drive (upload lane)

- **`gateway-waits-longer-than-service`** (with Position intake)
  - Because Front door must agree with Position intake on how long a request may take, the time Front door waits for Position intake (not written down yet) is longer than the time limit of Position intake itself (not written down yet): a slow request ends with the answer of Position intake, never with Front door cutting it off while Position intake is still working.
  - Why: A front door that gives up first hides the service's own answer from the caller and leaves the service working on a request nobody is waiting for.
  - Check: Slow a request inside Position intake until its own time limit passes: the caller, going through Front door, receives the timeout answer of Position intake and not an error made up by Front door.
- **`gateway-waits-longer-than-service`** (with Ride API)
  - Because Front door must agree with Ride API on how long a request may take, the time Front door waits for Ride API (not written down yet) is longer than the time limit of Ride API itself (not written down yet): a slow request ends with the answer of Ride API, never with Front door cutting it off while Ride API is still working.
  - Why: A front door that gives up first hides the service's own answer from the caller and leaves the service working on a request nobody is waiting for.
  - Check: Slow a request inside Ride API until its own time limit passes: the caller, going through Front door, receives the timeout answer of Ride API and not an error made up by Front door.
- **`gateway-resends-only-safe-requests`** (with Position intake)
  - When Front door sends a request to Position intake again after a failure or a timeout in between, the first attempt may already have been carried out: Front door repeats only requests that change nothing or that carry a request identity Position intake recognises, and never a change without one.
  - Why: A front door that retries by itself turns one request from the user into two at the service, and the user never knows.
  - Check: Have Position intake carry out a change and cut the connection before its answer reaches Front door: the change exists once, whatever Front door did next.
- **`gateway-resends-only-safe-requests`** (with Ride API)
  - When Front door sends a request to Ride API again after a failure or a timeout in between, the first attempt may already have been carried out: Front door repeats only requests that change nothing or that carry a request identity Ride API recognises, and never a change without one.
  - Why: A front door that retries by itself turns one request from the user into two at the service, and the user never knows.
  - Check: Have Ride API carry out a change and cut the connection before its answer reaches Front door: the change exists once, whatever Front door did next.
- **`gateway-stops-sending-first`** (with Position intake)
  - Because Front door must stop sending requests to a copy of Position intake before that copy stops taking them, a copy that is told to stop first says that it is leaving, goes on serving until Front door has stopped sending to it, and only then closes; and a copy that has just started gets no requests until it says it is ready.
  - Why: If a copy closes first, the front door keeps sending it requests, and each one fails until the front door notices.
  - Check: Under steady traffic through Front door, stop one copy of Position intake and start another: no request fails or is cut off.
- **`gateway-stops-sending-first`** (with Ride API)
  - Because Front door must stop sending requests to a copy of Ride API before that copy stops taking them, a copy that is told to stop first says that it is leaving, goes on serving until Front door has stopped sending to it, and only then closes; and a copy that has just started gets no requests until it says it is ready.
  - Why: If a copy closes first, the front door keeps sending it requests, and each one fails until the front door notices.
  - Check: Under steady traffic through Front door, stop one copy of Ride API and start another: no request fails or is cut off.

## Position intake (service)

### Flow: Ride and drive (upload lane)

- **`copies-no-private-state`**
  - When more than one copy of Position intake is running (this design allows a number that is not written down yet, so assume several) and one caller's requests land on different copies, every copy must answer as a single copy would: nothing a later request depends on may be kept only in one copy's memory or on its own disk.
  - Why: State held by one copy makes an answer depend on which copy a request happens to reach, and it is gone when that copy stops.
  - Check: Run several copies of Position intake behind one address, send one caller's sequence of requests to alternating copies, and compare the answers with the same sequence sent to a single copy: they must be identical.
- **`stop-finishes-requests`**
  - When a copy of Position intake is told to stop while it is handling requests, it takes no new ones, finishes those in hand or fails them with an answer the caller can safely retry, and exits within a time limit that is chosen and written down.
  - Why: A copy that simply exits cuts requests off halfway and leaves callers unsure whether their change happened.
  - Check: Send a steady stream of requests to several copies of Position intake, stop one copy, and check that no caller sees a dropped connection: every request gets a complete answer or an explicit refusal it can retry.
- **`store-restart-recovery`** (with Position store)
  - When Position store restarts or the connection to it is cut, Position intake must recover by itself: broken connections are thrown away, the first piece of work after Position store is back succeeds, and nobody has to restart Position intake.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Position store while Position intake is at work: errors are confined to the outage, and Position intake carries on afterwards without anyone touching it.
- **`request-time-limit`**
  - When a request to Position intake has been running for a time limit that must be chosen and written down, Position intake answers that it timed out and stops the work still going on for that request (queries, calls onward) instead of letting it run on unseen.
  - Why: Work that outlives its request holds connections and capacity for an answer nobody is waiting for.
  - Check: Slow a dependency of Position intake beyond the limit: the caller gets a timeout answer at about the limit, and the dependency sees the work for that request stop shortly after.
- **`refuse-when-full`**
  - When Position intake is already handling as many requests as it may at once (a limit that must be chosen and written down), it refuses the next one immediately with an explicit 'busy, try again later' instead of queueing it without bound, and it returns to normal by itself once the burst is over.
  - Why: A service that accepts everything during a burst slows down for everyone, runs out of memory and has to be restarted.
  - Check: Send Position intake more simultaneous requests than the limit: the excess is refused at once with an answer that can be retried, the accepted requests finish in their usual time, and after the burst Position intake answers normally without a restart.

## Position intake › Position reports (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Position reports needs a store, a queue, another service or an outside party that Position intake is not linked to in the design, the link is drawn first: the code written for Position reports reaches nothing outside Position intake except the pieces Position intake is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Position intake from reaching anything except the pieces it is linked to in the design, then exercise everything Position reports does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Position reports has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Position intake shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Position intake something that Position reports has to finish later, stop every copy of Position intake before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Ride API (service)

### Flow: Ride and drive (upload lane)

- **`copies-no-private-state`**
  - When more than one copy of Ride API is running (this design allows a number that is not written down yet, so assume several) and one caller's requests land on different copies, every copy must answer as a single copy would: nothing a later request depends on may be kept only in one copy's memory or on its own disk.
  - Why: State held by one copy makes an answer depend on which copy a request happens to reach, and it is gone when that copy stops.
  - Check: Run several copies of Ride API behind one address, send one caller's sequence of requests to alternating copies, and compare the answers with the same sequence sent to a single copy: they must be identical.
- **`versions-side-by-side`** (with Ride database)
  - When a new version of Ride API starts while copies of the previous version are still running, both must work on Ride database at the same time: a change to how data is stored there must stay readable and writable by the previous version until none of its copies is left.
  - Why: A storage change that only the new version understands breaks the old copies still serving, or is overwritten by them.
  - Check: Run the previous and the new version of Ride API together against one Ride database, give both the same mix of work, and check that neither fails or loses what the other wrote.
- **`stop-finishes-requests`**
  - When a copy of Ride API is told to stop while it is handling requests, it takes no new ones, finishes those in hand or fails them with an answer the caller can safely retry, and exits within a time limit that is chosen and written down.
  - Why: A copy that simply exits cuts requests off halfway and leaves callers unsure whether their change happened.
  - Check: Send a steady stream of requests to several copies of Ride API, stop one copy, and check that no caller sees a dropped connection: every request gets a complete answer or an explicit refusal it can retry.
- **`store-restart-recovery`** (with Position store)
  - When Position store restarts or the connection to it is cut, Ride API must recover by itself: broken connections are thrown away, the first piece of work after Position store is back succeeds, and nobody has to restart Ride API.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Position store while Ride API is at work: errors are confined to the outage, and Ride API carries on afterwards without anyone touching it.
- **`store-restart-recovery`** (with Ride database)
  - When Ride database restarts or the connection to it is cut, Ride API must recover by itself: broken connections are thrown away, the first piece of work after Ride database is back succeeds, and nobody has to restart Ride API.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Ride database while Ride API is at work: errors are confined to the outage, and Ride API carries on afterwards without anyone touching it.
- **`change-and-message-gap-decided`** (with Work list and Ride database)
  - When Ride API has changed Ride database and stops or fails before Work list accepts the message about it, or publishes first and then fails to store, the two disagree, and nothing in this design closes that gap: which side may be wrong, how the gap is noticed and how it is repaired must be chosen and written down, and Ride API does not answer success for a change whose message it knows was lost unless that is the written choice.
  - Why: With no saved record of what still has to be sent, a message lost at the wrong moment is never sent and nobody finds out.
  - Check: Make Work list refuse messages while Ride API handles a change: what the caller is told, what Ride database holds and what Work list later receives must match the written choice exactly.
- **`queue-away-requests-continue`** (with Work list)
  - When Work list is slow or cannot be reached, a request to Ride API that needs to publish to it is neither held up without limit nor failed by surprise: whether Ride API then refuses the request or accepts it and may lose the message is chosen and written down, and messages waiting to be sent never pile up in memory without bound.
  - Why: A queue outage otherwise becomes an outage of every request that publishes, or a silent loss of messages that shows up only later.
  - Check: Make Work list unreachable and send Ride API requests that publish: each is answered within its usual time in the way the written choice says, and the memory used by Ride API stays flat.
- **`request-time-limit`**
  - When a request to Ride API has been running for a time limit that must be chosen and written down, Ride API answers that it timed out and stops the work still going on for that request (queries, calls onward) instead of letting it run on unseen.
  - Why: Work that outlives its request holds connections and capacity for an answer nobody is waiting for.
  - Check: Slow a dependency of Ride API beyond the limit: the caller gets a timeout answer at about the limit, and the dependency sees the work for that request stop shortly after.
- **`same-record-at-once`** (with Ride database)
  - When Ride API makes two changes to the same record in Ride database at the same instant (two requests, or two messages handled side by side), or tries twice at once to create the thing with the same key, neither change is lost without notice and the thing exists once: Ride API never looks first and writes afterwards as two steps; it relies on the store's own uniqueness rule for creation and on a single atomic statement or a version check for changes, and the loser retries or is told that the thing already exists.
  - Why: A check followed by a write passes for both of two simultaneous changes, so one overwrites the other or a duplicate is created.
  - Check: Have Ride API make two conflicting changes to one record at the same instant, many times over, and check that the end state always reflects both or that one of them is reported as a conflict, then have it make two identical creations at once and check that one thing exists.
- **`refuse-when-full`**
  - When Ride API is already handling as many requests as it may at once (a limit that must be chosen and written down), it refuses the next one immediately with an explicit 'busy, try again later' instead of queueing it without bound, and it returns to normal by itself once the burst is over.
  - Why: A service that accepts everything during a burst slows down for everyone, runs out of memory and has to be restarted.
  - Check: Send Ride API more simultaneous requests than the limit: the excess is refused at once with an answer that can be retried, the accepted requests finish in their usual time, and after the burst Ride API answers normally without a restart.
- **`repeated-request-once`**
  - When a caller sends Ride API the same change twice (a double click, a retry after a timeout, a resend by something in between), the change happens once and the second request gets the first one's answer: every changing request accepts an identity chosen by the caller, Ride API remembers identities and their answers for a period that is chosen and written down, and the same identity with different content is refused.
  - Why: Callers cannot tell a lost request from a lost answer, so they send again, and without an identity the service cannot tell a resend from a new request.
  - Check: Send Ride API one changing request twice with the same identity, first one after the other and then at the same instant, and check that one change exists and both answers match, then send that identity with different content and check that it is refused.

## Ride API › Driver routes (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Driver routes needs a store, a queue, another service or an outside party that Ride API is not linked to in the design, the link is drawn first: the code written for Driver routes reaches nothing outside Ride API except the pieces Ride API is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Ride API from reaching anything except the pieces it is linked to in the design, then exercise everything Driver routes does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Driver routes has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Ride API shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Ride API something that Driver routes has to finish later, stop every copy of Ride API before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Ride API › Health (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Health needs a store, a queue, another service or an outside party that Ride API is not linked to in the design, the link is drawn first: the code written for Health reaches nothing outside Ride API except the pieces Ride API is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Ride API from reaching anything except the pieces it is linked to in the design, then exercise everything Health does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Health has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Ride API shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Ride API something that Health has to finish later, stop every copy of Ride API before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Ride API › Offer answers (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Offer answers needs a store, a queue, another service or an outside party that Ride API is not linked to in the design, the link is drawn first: the code written for Offer answers reaches nothing outside Ride API except the pieces Ride API is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Ride API from reaching anything except the pieces it is linked to in the design, then exercise everything Offer answers does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Offer answers has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Ride API shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Ride API something that Offer answers has to finish later, stop every copy of Ride API before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Ride API › Ride routes (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Ride routes needs a store, a queue, another service or an outside party that Ride API is not linked to in the design, the link is drawn first: the code written for Ride routes reaches nothing outside Ride API except the pieces Ride API is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Ride API from reaching anything except the pieces it is linked to in the design, then exercise everything Ride routes does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Ride routes has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Ride API shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Ride API something that Ride routes has to finish later, stop every copy of Ride API before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Position store (cache)

### Flow: Ride and drive (upload lane)

- **`every-entry-expires`**
  - When nothing removes an entry from Position store, it expires by itself: every entry is written with a lifetime (which must be chosen and written down) and none is stored for ever.
  - Why: An entry without a lifetime that misses its invalidation once stays wrong until somebody notices.
  - Check: Write an entry to Position store through the system, change its source without going through the system, and read again after the stated lifetime: the new value is returned.

## Dispatcher (worker)

### Flow: Ride and drive (upload lane)

- **`versions-side-by-side`** (with Ride database)
  - When a new version of Dispatcher starts while copies of the previous version are still running, both must work on Ride database at the same time: a change to how data is stored there must stay readable and writable by the previous version until none of its copies is left.
  - Why: A storage change that only the new version understands breaks the old copies still serving, or is overwritten by them.
  - Check: Run the previous and the new version of Dispatcher together against one Ride database, give both the same mix of work, and check that neither fails or loses what the other wrote.
- **`old-and-new-message-formats`** (with Work list)
  - When Dispatcher still runs its previous version while a publisher of Work list already sends a newer message format, or the other way round, Dispatcher must still deal with every message: formats change only in ways an older reader can ignore, and a message Dispatcher cannot understand is set aside where it can be seen, never dropped and never allowed to block the messages behind it.
  - Why: Publishers and consumers never change at the same instant, and messages already waiting in the queue were written by the old version.
  - Check: Publish messages in the old and the new format interleaved while old and new copies of Dispatcher are running, and check that every message is either handled or visibly set aside and that none holds up the ones behind it.
- **`acknowledge-after-effect`** (with Work list)
  - When Dispatcher stops partway through a message from Work list, that message must be delivered again and completed after the restart: a message is acknowledged only once its effects are safely stored, never on receipt.
  - Why: Acknowledging first and working afterwards loses every message that was in hand when the consumer stopped.
  - Check: Publish a batch to Work list, kill Dispatcher while it is working through it, start it again, and check that the effect of every message in the batch is present.
- **`store-restart-recovery`** (with Position store)
  - When Position store restarts or the connection to it is cut, Dispatcher must recover by itself: broken connections are thrown away, the first piece of work after Position store is back succeeds, and nobody has to restart Dispatcher.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Position store while Dispatcher is at work: errors are confined to the outage, and Dispatcher carries on afterwards without anyone touching it.
- **`store-restart-recovery`** (with Ride database)
  - When Ride database restarts or the connection to it is cut, Dispatcher must recover by itself: broken connections are thrown away, the first piece of work after Ride database is back succeeds, and nobody has to restart Dispatcher.
  - Why: A service that keeps handing out dead connections stays broken long after the store has recovered.
  - Check: Restart Ride database while Dispatcher is at work: errors are confined to the outage, and Dispatcher carries on afterwards without anyone touching it.
- **`outside-call-bounded`** (with Driver app gateway)
  - When Driver app gateway does not answer Dispatcher within a time limit that must be chosen and written down, Dispatcher stops waiting, releases whatever the call was holding and gives its own caller a defined answer, while requests that do not need Driver app gateway go on being served as before.
  - Why: Without a time limit, calls waiting on a slow outside party pile up until the service can no longer answer anything at all.
  - Check: Make Driver app gateway accept connections and never answer: requests to Dispatcher that need it get a defined failure within the time limit, and requests that do not need it are answered as fast as before.
- **`outside-call-bounded`** (with Payment provider)
  - When Payment provider does not answer Dispatcher within a time limit that must be chosen and written down, Dispatcher stops waiting, releases whatever the call was holding and gives its own caller a defined answer, while requests that do not need Payment provider go on being served as before.
  - Why: Without a time limit, calls waiting on a slow outside party pile up until the service can no longer answer anything at all.
  - Check: Make Payment provider accept connections and never answer: requests to Dispatcher that need it get a defined failure within the time limit, and requests that do not need it are answered as fast as before.
- **`outside-outcome-unknown`** (with Driver app gateway)
  - When a call from Dispatcher that changes something at Driver app gateway times out or loses its connection, the outcome is unknown, not failed: Dispatcher records the attempt as unresolved and settles it, by asking Driver app gateway or by repeating the call under the same request identity, before it reports a failure or starts a fresh attempt.
  - Why: Treating a timeout as a failure repeats changes that the outside party had in fact already made.
  - Check: Have Driver app gateway carry out a change and drop its reply: afterwards the change exists exactly once at Driver app gateway, and Dispatcher reports it as done, not as failed.
- **`outside-outcome-unknown`** (with Payment provider)
  - When a call from Dispatcher that changes something at Payment provider times out or loses its connection, the outcome is unknown, not failed: Dispatcher records the attempt as unresolved and settles it, by asking Payment provider or by repeating the call under the same request identity, before it reports a failure or starts a fresh attempt.
  - Why: Treating a timeout as a failure repeats changes that the outside party had in fact already made.
  - Check: Have Payment provider carry out a change and drop its reply: afterwards the change exists exactly once at Payment provider, and Dispatcher reports it as done, not as failed.
- **`message-applied-once`** (with Work list)
  - When Work list delivers a message to Dispatcher more than once (after a missed acknowledgement, a replay, or because two copies of Dispatcher held it at the same time), its effect is applied once: every message carries a stable identity given by its publisher, and Dispatcher records that identity as handled in the same step that stores the effect.
  - Why: Queues deliver again whenever they are unsure, so an effect that is not safe to repeat will be repeated.
  - Check: Deliver one message to Dispatcher twice, and separately kill Dispatcher after it has stored a message's effect and before it acknowledges: in both cases the system ends in the same state as after a single delivery.
- **`older-message-does-not-win`** (with Work list)
  - When a message about some subject reaches Dispatcher after a newer message about the same subject (held up by a retry, a backlog, another partition of Work list, or one of several handlers working at once), it must not undo the newer state or bring back something since removed: each message carries its subject's version, and Dispatcher ignores one that is not newer than what it has already applied.
  - Why: Order is not kept across retries, partitions and parallel handlers, so the last message to arrive is not always the latest.
  - Check: Publish a first and then a second change, or a removal, for one subject and deliver them to Dispatcher in reverse order: the end state reflects the second.
- **`failing-message-set-aside`** (with Work list)
  - When a message from Work list fails every time Dispatcher tries it, Dispatcher stops after a number of attempts that must be chosen and written down, moves the message together with the reason to a place for set-aside messages that must be chosen and written down, and carries on with the messages behind it; a set-aside message can be looked at and sent round again once the cause is fixed.
  - Why: One message that can never succeed otherwise blocks everything behind it, or is retried for ever, or is silently dropped.
  - Check: Publish to Work list a message that cannot be processed, followed by a valid one: the valid one is handled, and the bad one turns up in the set-aside place once the stated attempts are used up.
- **`same-record-at-once`** (with Ride database)
  - When Dispatcher makes two changes to the same record in Ride database at the same instant (two requests, or two messages handled side by side), or tries twice at once to create the thing with the same key, neither change is lost without notice and the thing exists once: Dispatcher never looks first and writes afterwards as two steps; it relies on the store's own uniqueness rule for creation and on a single atomic statement or a version check for changes, and the loser retries or is told that the thing already exists.
  - Why: A check followed by a write passes for both of two simultaneous changes, so one overwrites the other or a duplicate is created.
  - Check: Have Dispatcher make two conflicting changes to one record at the same instant, many times over, and check that the end state always reflects both or that one of them is reported as a conflict, then have it make two identical creations at once and check that one thing exists.
- **`burst-waits-in-queue`** (with Work list)
  - When messages arrive in Work list faster than Dispatcher can handle them, or Dispatcher is stopped, Dispatcher still takes on only so many at a time (a number that must be chosen and written down) and the rest wait in Work list, which keeps them only so long (a time that must be chosen and written down): the age of the oldest waiting message can be read from outside, and what is done when it nears that limit is written down, because a message that ages out is lost without any error.
  - Why: A consumer that takes in everything a burst offers exhausts itself or the stores behind it, and a backlog left too long is deleted by the queue without a word.
  - Check: Stop Dispatcher, publish a burst far larger than it handles at once and watch the age of the oldest waiting message grow, then start Dispatcher: the number of messages in hand never exceeds the stated number and every message is handled before the queue would have dropped it.

## Dispatcher › Charger (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Charger needs a store, a queue, another service or an outside party that Dispatcher is not linked to in the design, the link is drawn first: the code written for Charger reaches nothing outside Dispatcher except the pieces Dispatcher is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Dispatcher from reaching anything except the pieces it is linked to in the design, then exercise everything Charger does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Charger has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Dispatcher shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Dispatcher something that Charger has to finish later, stop every copy of Dispatcher before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.
- **`record-before-outside-call`** (with Payment provider and Ride database)
  - When Dispatcher stops between a change it makes in Ride database and the call Charger makes to Payment provider for the same operation, the two must not be left disagreeing with nothing to show it: a record that the call is about to be made is committed in Ride database before the call and its outcome after it, and the next run finds the open record and settles the call instead of making it blind a second time or forgetting it.
  - Why: A change with no trace of the call it set off, or a call with no committed record behind it, leaves the two sides disagreeing after a stop with nothing to say which is right.
  - Check: Kill Dispatcher just before and just after the call from Charger to Payment provider: each time Ride database shows the operation as open, and after the restart it ends as done exactly once or as failed, in agreement with what Payment provider holds.
- **`redelivered-message-same-call`** (with Payment provider and Work list)
  - When a message from Work list that made Charger call Payment provider is delivered again, the call is made again: every such call carries a request identity derived from the message's own identity, so that Payment provider applies it once however often the message comes round.
  - Why: A consumer cannot record a message as handled in the same step as an effect that happens somewhere else, so every redelivery repeats that effect unless the other side can recognise it.
  - Check: Deliver one message from Work list to Dispatcher twice, and once more after killing Dispatcher between the call and the acknowledgement: Payment provider shows the effect of the call exactly once.

## Dispatcher › Offer matcher (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Offer matcher needs a store, a queue, another service or an outside party that Dispatcher is not linked to in the design, the link is drawn first: the code written for Offer matcher reaches nothing outside Dispatcher except the pieces Dispatcher is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Dispatcher from reaching anything except the pieces it is linked to in the design, then exercise everything Offer matcher does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Offer matcher has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Dispatcher shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Dispatcher something that Offer matcher has to finish later, stop every copy of Dispatcher before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

## Dispatcher › Offer sender (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Offer sender needs a store, a queue, another service or an outside party that Dispatcher is not linked to in the design, the link is drawn first: the code written for Offer sender reaches nothing outside Dispatcher except the pieces Dispatcher is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Dispatcher from reaching anything except the pieces it is linked to in the design, then exercise everything Offer sender does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Offer sender has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Dispatcher shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Dispatcher something that Offer sender has to finish later, stop every copy of Dispatcher before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.
- **`record-before-outside-call`** (with Driver app gateway and Ride database)
  - When Dispatcher stops between a change it makes in Ride database and the call Offer sender makes to Driver app gateway for the same operation, the two must not be left disagreeing with nothing to show it: a record that the call is about to be made is committed in Ride database before the call and its outcome after it, and the next run finds the open record and settles the call instead of making it blind a second time or forgetting it.
  - Why: A change with no trace of the call it set off, or a call with no committed record behind it, leaves the two sides disagreeing after a stop with nothing to say which is right.
  - Check: Kill Dispatcher just before and just after the call from Offer sender to Driver app gateway: each time Ride database shows the operation as open, and after the restart it ends as done exactly once or as failed, in agreement with what Driver app gateway holds.
- **`redelivered-message-same-call`** (with Driver app gateway and Work list)
  - When a message from Work list that made Offer sender call Driver app gateway is delivered again, the call is made again: every such call carries a request identity derived from the message's own identity, so that Driver app gateway applies it once however often the message comes round.
  - Why: A consumer cannot record a message as handled in the same step as an effect that happens somewhere else, so every redelivery repeats that effect unless the other side can recognise it.
  - Check: Deliver one message from Work list to Dispatcher twice, and once more after killing Dispatcher between the call and the acknowledgement: Driver app gateway shows the effect of the call exactly once.

## Dispatcher › Time limits (custom module)

### Flow: Ride and drive (upload lane)

- **`own-logic-reaches-only-what-is-drawn`**
  - When the logic of Time limits needs a store, a queue, another service or an outside party that Dispatcher is not linked to in the design, the link is drawn first: the code written for Time limits reaches nothing outside Dispatcher except the pieces Dispatcher is linked to.
  - Why: A dependency that is not in the design is one for which no guardrail was picked and no failure was planned, so it fails in ways nobody prepared for.
  - Check: Block Dispatcher from reaching anything except the pieces it is linked to in the design, then exercise everything Time limits does: all of it still works.
- **`later-work-outlives-the-copy`**
  - When Time limits has to act later (after a delay, at a deadline, or when an answer it is waiting for arrives), what it is waiting for and until when is kept in a store that every copy of Dispatcher shares: a copy that restarts, or a different copy that receives the answer, carries on from there, a deadline that passed while no copy was running is acted on once, as soon as one is, and nothing is left waiting only in one copy's memory.
  - Why: A timer or a pending answer held in memory is lost when its copy stops and is invisible to every other copy, so the deadline never comes or the answer reaches a copy that does not know what it is for.
  - Check: Start through Dispatcher something that Time limits has to finish later, stop every copy of Dispatcher before that moment and start them again after it: the work is finished once, at the first chance, by whichever copy is running.

