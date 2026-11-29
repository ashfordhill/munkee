# Questions for Sample System

The design at revision 52 (blueprint version 3) leaves 29 questions open that a builder would otherwise have to guess: 3 for the whole design, 17 for single pieces and 9 for links. Each is asked once, under the piece it is about; "with" names the other end of a link. 1 more is answered by settings in the design and listed at the end to be confirmed.

## The whole design

- **`stop-time`** How long may a copy of a service take to finish what it has in hand after it is told to stop?
  - Why it matters: With no figure, a stopping copy is either cut off in the middle of its requests, which shows as failed requests at every restart, or waited for without end, which shows as restarts that take minutes.
  - A complete answer: A time in seconds, the same for every service listed unless one is named with a time of its own.
  - Concerns: Service A and Service B.
  - Needed by: `stop-finishes-requests`.
- **`dead-copy`** How soon must requests stop going to a copy that died without warning, and is a request that never reached it sent to another copy or failed back to its caller?
  - Why it matters: Until a dead copy is noticed its share of all requests fails, so the failed share over that time is one in however many copies were running.
  - A complete answer: A time in seconds, and one of the choices.
  - Choices:
    - Sent to another copy. Fits when the piece that shares out requests can tell that the request never arrived, so that nothing is done twice.
    - Failed back to the caller. Fits when that cannot be told, or when every caller already retries under a request identity.
  - Concerns: Service A and Service B.
  - Needed by: `dead-copy-stops-getting-requests`.
- **`request-identity-memory`** For how long does a service remember the identity of a request that changed something, so that a repeat gets the first answer instead of making the change again?
  - Why it matters: Too short, and a retry that comes later than the memory lasts makes the change a second time; with no end, the stored identities grow by one for every request ever made.
  - A complete answer: A time in hours or days, longer than the longest time any caller goes on retrying.
  - Concerns: Service A.
  - Needed by: `repeated-request-once`.

## Service B (service)

- **`way-in-limits`** Which kinds of request come in through Service B, how many of each must be carried at the busiest, what is the limit for each, and is the excess refused at Service B or further in?
  - Why it matters: When kinds of request share one limit a burst of one makes the others late, and excess that is refused only further in has already cost every piece it passed through.
  - A complete answer: For each kind of request: the load at the busiest (requests a second and the size of a burst), its limit, and the piece that refuses the excess.
  - Choices:
    - Refused at the way in. Fits whenever more than one kind of request comes in through Service B, or a piece behind it can run out before it does.
    - Refused further in, by the service that does the work. Fits only when a single kind of request comes in and nothing between Service B and that service can run out first.
  - Needed by: `excess-refused-at-the-way-in`.
- **`service-limits`** How long may one request to Service B run, how many requests may one copy of it handle at once, and how many copies may run?
  - Why it matters: Unset, a slow dependency holds requests open without end, a burst is taken in until memory runs out, and no pool or limit elsewhere can be sized against the number of copies.
  - A complete answer: A time in milliseconds, a number of requests at once for one copy, and the largest number of copies.
  - The design already says: a request to Service B may run 1000 ms; one copy of Service B handles 1000 requests at once.
  - Needed by: `copies-no-private-state`, `request-time-limit`, `refuse-when-full`.
- **`read-promise`** (with Database A) How old may what Service B reads from Database A be, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?
  - Why it matters: Unstated, a reader stalls behind heavy writes or shows a user data that misses the change they have just made, and nobody can say whether a measured delay is a fault.
  - A complete answer: An age with its unit, a time in milliseconds, and the list of reads that must be up to date, or 'none'.
  - Needed by: `read-own-change-on-replica`, `reader-not-held-up-by-writer`.
- **`read-promise`** (with Database B) How old may what Service B reads from Database B be, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?
  - Why it matters: Unstated, a reader stalls behind heavy writes or shows a user data that misses the change they have just made, and nobody can say whether a measured delay is a fault.
  - A complete answer: An age with its unit, a time in milliseconds, and the list of reads that must be up to date, or 'none'.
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
- **`round-trips`** How many round trips to Database A may one step of a request take?
  - Why it matters: A step sent one statement at a time costs several times the round trips of the same step sent as one call, and on a small allowance Database A then sets the limit of the whole system.
  - A complete answer: A number, for each service listed if they differ; a step that needs more is drawn again or named as an exception.
  - Concerns: Service A and Service B.
  - Needed by: `few-round-trips-for-a-step`.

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
- **`round-trips`** How many round trips to Database B may one step of a request take?
  - Why it matters: A step sent one statement at a time costs several times the round trips of the same step sent as one call, and on a small allowance Database B then sets the limit of the whole system.
  - A complete answer: A number, for each service listed if they differ; a step that needs more is drawn again or named as an exception.
  - Concerns: Service B and Worker A.
  - Needed by: `few-round-trips-for-a-step`.

## Service A (service)

- **`way-in-limits`** Which kinds of request come in through Service A, how many of each must be carried at the busiest, what is the limit for each, and is the excess refused at Service A or further in?
  - Why it matters: When kinds of request share one limit a burst of one makes the others late, and excess that is refused only further in has already cost every piece it passed through.
  - A complete answer: For each kind of request: the load at the busiest (requests a second and the size of a burst), its limit, and the piece that refuses the excess.
  - Choices:
    - Refused at the way in. Fits whenever more than one kind of request comes in through Service A, or a piece behind it can run out before it does.
    - Refused further in, by the service that does the work. Fits only when a single kind of request comes in and nothing between Service A and that service can run out first.
  - Needed by: `excess-refused-at-the-way-in`.
- **`outside-call`** (with External A) How long does Service A wait for External A, how many calls to it may be waiting at once, and what becomes of the work in hand when External A does not answer in time?
  - Why it matters: With no limit, calls pile up behind a slow outside party until Service A answers nothing at all, and with no decided answer each code path fails in its own way.
  - A complete answer: A time in milliseconds, a number of calls at once, and one of the choices.
  - Choices:
    - It fails in a way that can be tried again. Fits when the work cannot be done without External A.
    - It goes on without that part. Fits when External A only adds to a result that is still of use without it.
    - It is accepted, and the call is made later. Fits when nobody needs the result at once and the call can safely be made afterwards.
  - The design already says: Service A waits 800 ms for External A.
  - Needed by: `outside-call-bounded`.
- **`outside-repeat`** (with External A) Does External A recognise a repeated call by an identity that Service A sends with it, and can it be asked what became of an earlier call?
  - Why it matters: If neither is known, a call that timed out can be neither repeated nor checked, and the outcome is a change made twice or a change that is silently missing.
  - A complete answer: One of the choices, and how many further attempts a call that changes something may have.
  - Choices:
    - It recognises a repeat. Then a call whose outcome is unknown is repeated under the same identity.
    - It can be asked. Then Service A asks for the outcome before it reports or repeats anything.
    - Neither. Then a call that changes something is never retried, and an attempt whose outcome is unknown is handed to a person.
  - The design already says: further attempts allowed from Service A to External A: 2.
  - Needed by: `outside-outcome-unknown`.
- **`own-logic-waits`** Which steps of the own logic in Service A wait, time out or act later, and for each: how long, in which store is it kept, and which part's clock decides that the time has come?
  - Why it matters: A wait that nobody listed ends up as a timer in one copy's memory, and the first restart shows it as work that never finishes or a deadline that never comes.
  - A complete answer: A list with, for each step, the time and its unit, the store that keeps what is waited for, and the part whose clock decides; or 'none'.
  - Concerns: Service A › Rules A.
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
- **`message-order`** Must messages on Queue A about the same thing be applied in the order they were sent, and what is that thing?
  - Why it matters: If order matters and nothing carries it, a late message overwrites a newer one and the two ends disagree until the next change, and if it does not matter, versions and one-at-a-time handling are cost with no gain.
  - A complete answer: One of the choices, and for the first the field that names the thing and the field that orders its messages.
  - Choices:
    - Order matters. Fits when a message says what something now is, so that the latest one must win.
    - Each message stands alone. Fits when a message reports something that happened and is complete in itself.
  - Needed by: `older-message-does-not-win`.

## Worker A (worker)

- **`consumer-pace`** (with Queue A) How many messages from Queue A may Worker A work on at once, how many does it take in one pass, and what is the most that one group (a tenant, a zone, a key) may have of a pass?
  - Why it matters: With no share for each group, one busy group fills every place in a pass and the work of all the others waits for as long as that group stays busy.
  - A complete answer: A number at once, a number for one pass, what a group is in this design, and the largest share of a pass that one group may take.
  - The design already says: Consumer A works on 4 messages at once; Worker A is set to 8 at once.
  - Needed by: `burst-waits-in-queue`, `one-group-cannot-fill-a-pass`.
- **`failing-message`** (with Queue A) How many times does Worker A try a message from Queue A, how long may one attempt hold it, and where does it go when every attempt has failed?
  - Why it matters: With no end one bad message is tried for ever and holds up the rest, and with no hold time a slow attempt is handed to a second copy while the first is still at work.
  - A complete answer: A number of attempts, a time in seconds for one attempt, and the name of the place for set-aside messages (a queue in the design, or a store).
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

## Worker A › Task A (scheduled-task module)

- **`task-run`** How much work may one run of Task A take on, what is the most that one group (a tenant, a zone, a key) may have of it, and after how long is a run that has stalled taken over by another copy?
  - Why it matters: With no share for each group one busy group fills the run and the others wait a whole interval longer, and with no takeover time a stalled copy holds the run for good.
  - A complete answer: A number of items for one run, what a group is in this design, the largest share one group may take, and a time in seconds.
  - Needed by: `timer-one-copy-per-run`, `run-shared-between-groups`.

## Answered by settings already in the design

Confirm that each value was chosen: Munkee fills some settings in by itself when a module is added.

- **`service-limits`** for Service A: A request to Service A may run 3000 ms; one copy of Service A handles 200 requests at once; up to 4 copies of Service A may run.

