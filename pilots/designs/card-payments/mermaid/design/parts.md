# The parts, one by one

## One codebase, three services

decide, lookup and relay are one TypeScript codebase on Node 24. Each is its own compose service
with its own `build:` entry (so the tester can run copies of each), built from the same folder
and started in a different role. They share, as one piece of code each and never copied:

- **the rules**: making a card, deciding a payment, undo, take, as plain functions from "the rows
  as read" and "the request" to "the answer and the rows to write". No database and no clock
  inside. Everything in the tables of `ledger.md` lives here and only here.
- **the two hash rules**: cardId to ledger number, cardId to lock number.
- **the two bank id rules**: paymentId to payoutId, cardId to blockId.
- **ledger access**: connecting, noticing a ledger is down, making the tables.

No own part needs another own part to be up in order to start, and none needs the ledgers or the
bank to be up in order to start. Each keeps trying what it cannot reach, for ever, and meanwhile
does what it can.

A copy that finds itself in a state it cannot explain stops its process rather than carry on.
The container starts again by itself, and nothing is lost by that (rule 7).

## door

HAProxy, version 2.8 or later, from its published image. One container. Its settings are one
file kept in the build folder and mounted read-only; the service has no `build:` entry. It
publishes `${PORT:-8080}` to its inside port 8080 and is the only service that publishes
anything.

What its settings must achieve:

- **Finding copies.** It asks Docker's name service (at 127.0.0.11 inside every container) for
  the names `decide` and `lookup`, about once a second, and keeps a place for up to 8 copies of
  each. It must start and stay up when a name gives no address yet.
- **Probing.** `GET /live` on every copy every 300 ms. Two misses: no more requests to that
  copy. One hit: back in.
- **Routing.** Method `GET` goes to lookup, `/healthz` included. Every other method goes to
  decide.
- **Picking a decide copy:** by a hash of the first two segments of the path, so
  `/payments/<id>`, `/payments/<id>/undo` and `/payments/<id>/take` meet the same copy while the
  set of copies is steady. Plain hashing, spread evenly. This only raises the hit rate of the
  payment finder. Nothing may depend on it.
- **Picking a lookup copy:** the one with the fewest requests in hand.
- **Kept-open connections** to the copies, reused across callers. The own servers must keep an
  idle connection open longer than the door does, so that it is always the door that closes
  one, never a copy closing it just as the door sends a request down it.
- **Limits, kept apart for the two parts.** At most 256 requests in hand per copy. A request
  that finds every place taken waits at most 50 ms for decide, 100 ms for lookup, then gets
  `503`. A flood of `GET`s can fill only lookup's places. `/healthz` has a few places of its own
  on the lookup copies, so a flood of `GET`s cannot make the service look unready.
- **One more try.** If the connection to a copy fails, or closes before any answer came, the
  door sends the request once to another copy. This is safe because every route may be repeated.
- **Time limits.** 200 ms to connect to a copy. 2 s for a copy to answer.
- **Only 503.** Whatever the door answers on its own account (no copy up, no place free in
  time, copy broke off, copy too slow) must reach the caller as `503`. HAProxy's own 502 and 504
  answers have to be replaced.

The door holds no data. Stopped and started again, it is working within a second or two.

## decide

Serves `PUT /cards/{cardId}`, `PUT /payments/{paymentId}`, `POST /payments/{paymentId}/undo`,
`POST /payments/{paymentId}/take`, plus `/live` and `/ready`.

**Lanes.** For each ledger a copy keeps 2 lanes. A lane is one kept-open connection to that
ledger, with its own stripe number, and a short list of waiting requests. A request goes to the
lane given by its card's lock number, so two requests for one card in one copy are always in the
same lane and never contend in the ledger.

**Groups.** A lane runs one transaction at a time. When it is free and requests are waiting, it
takes up to 64 of them, in arrival order, and runs them as one transaction of the shape in
`ledger.md`. While that runs, new arrivals wait and form the next group. There is no timer: at
low traffic a group is one request and nothing waits; at high traffic groups grow and one disk
flush pays for many answers. This is the main source of headroom in a burst.

**Finding a payment for undo and take.** The path gives only a paymentId. The copy:

1. looks in its payment finder, which it fills whenever it decides or finds a payment;
2. if not there, asks all three ledgers for the card of that paymentId, on a third connection
   per ledger kept for this, several ids in one question when several are waiting;
3. found in ledger k: remembers it and puts the request in ledger k's lane for that card;
4. found nowhere and all three ledgers answered: `404`;
5. found nowhere and a ledger did not answer: `503`.

What the finder says is only "where to look". The transaction reads the payment again under the
card lock and goes by that. A payment's ledger and card never change, so the finder never holds
anything stale. It keeps the latest 200,000 payments and drops the oldest.

**Refusing.** Each lane's waiting list holds at most 256 requests; one more gets `503` at once.
A request still waiting after 75 ms gets `503`. A request whose transaction has begun is always
finished and answered, however late.

**A ledger that is down.** The copy notices by a failed connection or a 500 ms connect limit,
then answers `503` at once to everything for that ledger, and tries to reconnect every 250 ms.
Requests for the other two ledgers go on untouched: lanes, lists and connections are per ledger
and share nothing.

**Nothing kept.** No card, no balance, no count survives a transaction in a decide copy.

## lookup

Serves `GET /cards/{cardId}`, `GET /payments/{paymentId}`, `GET /shops/{shopId}`,
`GET /healthz`, plus `/live` and `/ready`.

**The read view**, in memory, per copy:

- every card: limit, available, blocked;
- per ledger and shop: approved, paid;
- the latest 500,000 payments: reason, state, version, ledger number. When full, the one least
  recently changed or asked for goes;
- per ledger: the mark, the ledger's start time, and when the last good pull began.

**The pull loop.** One loop per ledger, each pull as in `ledger.md`, the next one 200 ms after
the last began or as soon as the last ends if that is later. One connection per ledger for this.
A failed pull changes nothing and is tried again.

**Fresh enough.** Ledger k is "fresh for cards and payments" when its last good pull began less
than 1.5 s ago, and "fresh for shops" when it began less than 4 s ago, by the copy's own steady
clock. Both are inside what the routes page allows (2 s and 5 s) with room to spare. A ledger
never pulled is not fresh.

**Answers.**

| Route | Answer |
| --- | --- |
| `GET /cards/{id}` | k is the card's ledger number. k not fresh: `503`. Card in the view: `200` with limit, available, blocked. Else `404`. |
| `GET /payments/{id}` | In the view, from ledger k: `200` if k is fresh, else `503`. Not in the view: the capped read below. |
| `GET /shops/{id}` | All three ledgers fresh for shops: `200` with the sums over the three, zeros when the shop is unknown. Else `503`. |

**The capped read**, for a payment that is not in the view (older than the copy, or pushed out,
or never sent). Every 50 ms the copy sends each ledger one question with at most 50 of the
waiting paymentIds, on a second connection per ledger kept for this, one question at a time per
ledger.

- Found in a ledger: put it in the view, answer `200`. It is a fresh read, so no freshness test.
- All three answered and none has it: `404`. Not remembered.
- A ledger did not answer and the others do not have it: `503`.
- More than 500 ids waiting, or an id waiting more than 150 ms: `503`.

This is what keeps rule 9. A lookup copy asks a ledger for at most 5 pulls and 20 capped reads
of 50 ids a second, whatever arrives at the door. Everything else is answered from memory.

**Starting.** A copy starts with an empty view and makes a first pull of each ledger: all cards
and all shop sums, a few thousand rows each. It takes well under a second. Payments are not
loaded at the start; they come by pulls as they change and by capped reads when asked for.

## relay

Serves only `/ready`. The door never sends it anything. It is the only service given
`BANK_URL`, and the only one that needs the `extra_hosts` line of the ground rules.

**The bank ids.** payoutId is the name-based UUID (version 5, SHA-1) of the paymentId's
36-character lower-case text under the namespace `6f1d3c5a-8b7e-4c2d-9a41-0e5b7c9d2f10`. blockId
is the same of the cardId under the namespace `b2a94e07-3d18-4f6a-8c55-71e0a4d9c3b6`. Any copy,
at any try, after any restart, gets the same id. That is the whole defence against paying twice,
so these two namespaces are frozen.

**The loop**, per ledger, the same for payouts and for blocks:

1. If the copy has free sending places, claim that many owed rows (first transaction in
   `ledger.md`). Nothing free to claim: look again in 250 ms. A full claim: look again at once.
2. Send each claimed row to the bank. One try waits at most 10 s.
3. `201`: hand the row to the recorder, which records many at once (second transaction in
   `ledger.md`).
4. Anything else, or nothing in 10 s: the outcome is not known. Free the row for a new try after
   the retry delay: 0.25 s the first time, doubling, never more than 2 s. Same id next time.

**Sending places.** A copy has at most 64 bank calls in flight. After 5 failed tries in a row it
goes down to 4, so a bank that is away is not hammered and the copy does little work; the first
`201` puts it back to 64.

**Why the limits fit the routes page.** While the bank answers at once, a taken payment is
claimed within 250 ms and paid in well under a second (limit 10 s). When the bank comes back
after trouble, the worst case is a try that hangs for its 10 s, then a retry within 2 s, then a
backlog that drains at hundreds a second per copy (limit 60 s).

**Rules for relay.** No ledger transaction is open during a bank call (rule 10). Trouble with
the bank is never a reason to stop, to be "not ready", or to drop a row. Trouble with one ledger
does not stop the loops of the others.

## Health answers

Three different questions, three different answers. Mixing them up would turn the stop of one
ledger into the stop of everything.

| Answer | Who asks | `200` means |
| --- | --- | --- |
| `GET /live` on a decide or lookup copy | The door, to choose copies | "Send me requests." decide: its server is up and it has tried every ledger. lookup: its server is up and it has finished a first pull of every ledger that answers. A ledger that is down does **not** make a copy not live: the copy still serves the other two. |
| `GET /ready` on a decide, lookup or relay copy | lookup, for `/healthz` | "I can do all of my work now." decide: connected to all three ledgers, tables checked, stripes claimed. lookup: all three ledgers fresh for cards and payments. relay: connected to all three ledgers, `BANK_URL` set, loops running. The bank being away does **not** make relay not ready. |
| `GET /healthz` through the door | The tester | Every part is ready to work: for each of `decide`, `lookup`, `relay`, Docker's name service lists at least one copy, and every listed copy answers `/ready` with `200` within 300 ms. |

- `/healthz` is answered by whichever lookup copy the door picks. It asks the name service for
  all addresses of the three names, asks each address, and may reuse its result for 250 ms.
- Ledgers are covered because every copy's `/ready` needs all three.
- A container that is starting is already listed by the name service, so `/healthz` is not `200`
  until it is ready. A container that is stopped is not listed. So with one of four decide
  copies stopped and all else well, `/healthz` is `200`; with the only decide copy stopped, or
  any ledger stopped, it is not.
- If no lookup copy is up, the door answers `503`, which is also right.

## Compose-level facts

- Services: `door`, `decide`, `lookup`, `relay`, `ledger-0`, `ledger-1`, `ledger-2`. No
  `container_name` anywhere. Only `door` publishes a port. Only the three own services have a
  `build:` entry.
- Own services listen for HTTP on inside port 8080.
- Own services are told the ledgers as an ordered list, `ledger-0,ledger-1,ledger-2`. Position
  in the list is the ledger number. The order is frozen.
- `BANK_URL` is passed on to `relay` only, and only `relay` has
  `extra_hosts: ["host.docker.internal:host-gateway"]`.
- No named volumes. Ledgers use the volume their image declares.
- Every service restarts by itself if its process ends on its own (`restart: unless-stopped`).
  A container the tester stops stays stopped until the tester starts it.
- Start order does not matter and must not be relied on, because after a stop the tester starts
  one container alone.
- Ledger settings are passed on the command line (`ledger.md`).
