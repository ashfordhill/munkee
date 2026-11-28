# Architecture: ride dispatch

This is the design to build. It uses the words of `BRIEF.md`, `ROUTES.md` and `GROUND_RULES.md`:
a *part* is one kind of container, a *copy* is one running container of a part, a *store* is a
part that keeps data, an *outside party* is the gateway or the payment provider.

Read this file first, then the others in `design/`:

| File | What it holds |
|---|---|
| `architecture.md` | The picture, every link, and the rules that hold everywhere |
| `parts.md` | Each part and store: what it does, holds, exposes, and when it is ready |
| `data.md` | What each store keeps, and what must always be true of it |
| `transitions.md` | Every route and every background step: what it checks, changes and answers |
| `timing.md` | Every number: time budgets, intervals, caps, deadlines |
| `failures.md` | What happens when a container stops, an outside party misbehaves, or a burst comes |

## The picture

```mermaid
flowchart LR
  subgraph OUTSIDE["Outside the build"]
    CALLERS["Callers<br/>rider apps, driver apps, anyone<br/>and the tester"]
    GW["Driver app gateway<br/>outside party at DRIVER_GATEWAY_URL"]
    PAY["Payment provider<br/>outside party at PAYMENTS_URL"]
  end

  FD["front-door<br/>HAProxy, ready-made, always 1 container<br/>the only published port<br/>keeps nothing"]

  subgraph OWN["Own code, TypeScript on Node 24. Each part runs as 1, 2 or 4 copies. No copy keeps anything it owes anyone"]
    POS["positions<br/>takes position reports and answers 204 at once<br/>in memory: the newest report per driver, for up to 200 ms"]
    API["api<br/>every other route, and /healthz<br/>in memory: city view and zone counts"]
    DSP["dispatcher<br/>no routes of its own<br/>time limits, matching, offers out, charges out<br/>in memory: city view"]
  end

  subgraph STORES["Stores, ready-made, 1 container each"]
    DB[("db<br/>PostgreSQL, on disk, the only truth<br/>drivers, rides, offers, charges, time limits")]
    PA[("presence-a<br/>Redis, memory only<br/>latest report per driver: zone, seq, time received")]
    PB[("presence-b<br/>Redis, memory only<br/>the same content as presence-a")]
  end

  CALLERS -->|"L1 every route in ROUTES.md<br/>back: the answer of the route, or 503"| FD
  FD -->|"L2 position reports only: driverId, zone, seq<br/>one driver always to the same copy, own cap on requests in flight<br/>back: 204 or 503. Also a readiness probe each second"| POS
  FD -->|"L3 every other route, and /healthz<br/>own cap on requests in flight, kept apart from L2<br/>back: the answer or 503. Also a readiness probe each second"| API
  POS -->|"L4 every 200 ms, one batch: driverId, zone, seq, time received<br/>kept only where seq is higher than the one held"| PA
  POS -->|"L5 the same batch as L4"| PB
  API -->|"L6 every 500 ms: read everything<br/>back: driverId, zone, seq, time received, for all drivers"| PA
  API -->|"L7 the same read as L6, 250 ms out of step"| PB
  DSP -->|"L8 the same read as L6"| PA
  DSP -->|"L9 the same read as L7"| PB
  API -->|"L10 one call per request: driver online, ride create, cancel, pickup, dropoff, offer accept, decline<br/>back: which answer to give, and the ride as it now stands<br/>also: a ride or driver by id for GETs. Every 500 ms: the list of drivers online and not busy"| DB
  DSP -->|"L11 on a clock: close offers and finish rides that are past their time limits, pair waiting rides with candidate drivers, claim charges that are due<br/>back: offers to send and charges to send. Then: how each send turned out<br/>every 200 ms: the list of drivers online, not busy, with no open offer"| DB
  DSP -->|"L12 POST /offers: offerId, rideId, driverId, zone<br/>back: 202 within 2 s, anything else means no offer was made<br/>each offerId is sent once and never again"| GW
  DSP -->|"L13 POST /charges: chargeId, rideId, riderId, amount<br/>back: 201 means charged<br/>the same chargeId is sent again every 5 s until 201"| PAY
  GW -.->|"L14 not ours: the gateway shows the offer to the driver, who answers through L1"| CALLERS
  API -.->|"L15 for /healthz: GET /ready on every copy<br/>back: ready or not"| POS
  API -.->|"L16 the same as L15"| DSP
  API -.->|"L17 the same as L15, to the other api copies"| API
```

## How to read it

- A box is a part. A cylinder is a store. The names in the first line of each box are the compose
  service names to use: `front-door`, `positions`, `api`, `dispatcher`, `db`, `presence-a`,
  `presence-b`.
- An arrow starts at the part that opens the exchange and points at the part that answers. The
  label says what goes out and, after "back:", what comes back.
- Solid arrows carry the work. Dotted arrows carry no work: L14 is outside the build, L15 to L17
  only feed `/healthz`.
- Copies of a part are found by looking up the part's compose service name in Docker's built-in
  DNS, which gives one address per running copy. `front-door` does this for `positions` and `api`.
  `api` does it for L15 to L17. Nothing else needs to find a copy.

## The idea in short

1. **Two kinds of data, kept apart.** Position reports are many, cheap and may be lost. They go
   by their own lane through the front door (L2), into their own part (`positions`), into their
   own stores (`presence-a`, `presence-b`). They never touch `db`. Everything else is little,
   precious and exact, and lives in `db` alone.
2. **`db` is the only truth.** Whether a driver is online, busy or holding an open offer, what
   state a ride is in, which offers exist, what is owed to the payment provider, and when each
   time limit runs out are all rows in `db`. Each route changes them in one all-or-nothing step
   and answers only after that step is safely on disk.
3. **Where drivers are is a hint.** `api` and `dispatcher` each hold a *city view* in memory: who
   is where (from the presence stores) and who is online and not busy (from `db`), at most about
   a second old. It answers the GETs that may be 2 seconds old, and it tells the dispatcher which
   drivers are worth trying. Whether a driver may really have an offer is always checked in `db`
   at the moment the offer is made.
4. **No route ever waits for an outside party.** Routes only write to `db`. The `dispatcher`
   reads from `db` what is owed to the gateway and the payment provider, and sends it.
5. **Any copy can do any work, and no copy holds work in memory.** Copies of `dispatcher` take
   work from `db` in a way that gives each piece to one copy only. A copy that stops loses
   nothing: what it was doing is still in `db` for another copy, or for itself when it is back.
6. **Two presence stores, the same content.** Reports carry a rising `seq`, so writing each
   batch to both and reading both, keeping the higher `seq`, is always right. Either one can
   stop and nobody notices.

## Container count

| Part | Kind | Copies | Counted at four copies |
|---|---|---|---|
| `front-door` | ready-made (HAProxy) | 1 | 1 |
| `positions` | own code | 1, 2 or 4 | 4 |
| `api` | own code | 1, 2 or 4 | 4 |
| `dispatcher` | own code | 1, 2 or 4 | 4 |
| `db` | ready-made (PostgreSQL) | 1 | 1 |
| `presence-a` | ready-made (Redis) | 1 | 1 |
| `presence-b` | ready-made (Redis) | 1 | 1 |
| **Total** | | | **16** |

This is exactly the limit, so there is no room for any other container: no migration job, no
admin tool, no second proxy. If the limit is lowered when the figures are settled, drop
`presence-b` first. Everything in this design works unchanged with one presence store; the only
loss is what `failures.md` says about a presence store stopping.

## Every link

"Deadline" is how long the opener waits before treating the exchange as failed. The numbers are
repeated in `timing.md`, which is the place to change them.

| Link | From, to | What goes | What comes back | When | If it fails |
|---|---|---|---|---|---|
| L1 | callers, `front-door` | Any route in `ROUTES.md`, HTTP with JSON bodies, on the one published port | The route's answer, or `503` | On every request | No answer while the front door restarts. The caller sends again |
| L2 | `front-door`, `positions` | `POST /drivers/{driverId}/position` with `zone`, `seq`. Also `GET /ready` each second | `204`, or `503` | On every report | The front door stops using a copy after 2 missed probes. A report caught in between gets `503` |
| L3 | `front-door`, `api` | Every other route, `/healthz` included. Also `GET /ready` each second | The route's answer, or `503` | On every request | As L2. With no ready copy the front door answers `503` itself |
| L4, L5 | `positions`, each presence store | One batch: for each driver heard from since the last batch, `driverId`, `zone`, `seq`, time received | Done or failed | Every 200 ms. Deadline 300 ms | One store failing is ignored. Both failing: the batch is kept and tried with the next; after 1 s reports get `503` |
| L6, L7 | `api`, each presence store | "Give me everything" | For every driver: `driverId`, `zone`, `seq`, time received | Each store every 500 ms, the two 250 ms apart. Deadline 300 ms | Keep what is held. If neither store has answered for 1.2 s, routes that need a driver's zone answer `503` |
| L8, L9 | `dispatcher`, each presence store | The same | The same | The same | Keep what is held. If neither has answered for 1.2 s, make no offers |
| L10 | `api`, `db` | One call per request, naming the step and its ids (see `transitions.md`). Reads of one ride or one driver by id. Every 500 ms, "who is online and not busy" | What to answer and the ride as it now stands. The row read. The list of driver ids | On every request but `GET /zones` and `/healthz`. Deadline 1.5 s | `503`. Every step is safe to send again |
| L11 | `dispatcher`, `db` | Sweeps for time limits run out. "Which zones have waiting rides". "Pair waiting rides in this zone with these candidates". "Give me charges that are due". Lists of how sends ended. Every 200 ms, "who is online, not busy, with no open offer" | Zones. New offers to send: `offerId`, `rideId`, `driverId`, `zone`. Charges to send: `chargeId`, `rideId`, `riderId`, amount. The list of driver ids | On the clocks in `timing.md`. Deadline 1.5 s | Try again on the next tick. Nothing is lost: it is all still in `db` |
| L12 | `dispatcher`, gateway | `POST {DRIVER_GATEWAY_URL}/offers` with `offerId`, `rideId`, `driverId`, `zone` | `202`: the driver has it. Anything else, or nothing in 2 s: no offer was made | Once per offer, straight after `db` has stored it. Deadline 2 s | The offer is closed as not made. The ride is waiting again. The `offerId` is never sent again |
| L13 | `dispatcher`, payment provider | `POST {PAYMENTS_URL}/charges` with `chargeId`, `rideId`, `riderId`, `amount` | `201`: charged. Anything else, or nothing: not known | After each drop-off, and again every 5 s until `201`. Deadline 4 s | Sent again with the same `chargeId`, for as long as it takes |
| L14 | gateway, driver apps | The offer | Nothing to us. The driver answers with accept or decline through L1 | Outside the build | Not ours |
| L15 to L17 | `api`, every copy of `positions`, `dispatcher`, `api` | `GET /ready` | `200` when that copy can do all its work now | Every 500 ms, in the background. Deadline 300 ms | That copy counts as not ready, so `/healthz` is not `200` |

For `/healthz`, `api` also checks `db`, `presence-a` and `presence-b` over L10, L6 and L7 with a
ping.

## Rules that hold everywhere

These are what keep the design right. A build plan or a piece of code that breaks one of them is
wrong even if it passes a quick test.

1. **Truth is in `db`, and only there.** Nothing a caller was told is held only in a copy's
   memory or in a presence store. The one exception is position reports, which `ROUTES.md` allows
   to be lost.
2. **One call, one step.** Every route that changes something makes exactly one call to `db`,
   which checks and changes everything it needs as one all-or-nothing step. No copy holds a `db`
   transaction open while it does anything else.
3. **Answer after the step is on disk.** A success answer goes out only after `db` has confirmed
   the step. Position reports are the one exception: `204` goes out first.
4. **Every step is safe to repeat.** Sending any request again, any number of times, leaves the
   same result and gets a success answer the route allows.
5. **The only failure answer is `503`.** A caller sees what `ROUTES.md` gives for the route
   (`200`, `201`, `204`, `404`, `409`) or `503`. Never `500`, `502`, `504`, and never a guess.
   When a copy does not know whether its step went through, it answers `503`; rule 4 makes the
   resend right.
6. **Hints may be old; checks may not.** The city view picks candidates. `db` decides. An offer
   exists only if `db` found, in the same step, that the ride is searching with no open offer and
   the driver is online, not busy, has no open offer and has not turned this ride down.
7. **No old answers.** A route that needs the city view answers `503` when the half it needs has
   not been refreshed for 1.2 s. The dispatcher makes no offers on a view that old.
8. **Routes never call outside parties.** Only `dispatcher` talks to the gateway and the payment
   provider, and never while a caller is waiting.
9. **Durable time limits use the `db` clock.** When a ride or offer runs out is worked out and
   compared inside `db`. Only the age of a position report compares time stamps taken in
   different containers.
10. **Every call inside the build has a deadline.** A call that passes it fails at once. Nothing
    queues without limit behind a part that has stopped.
11. **Position reports stay in their lane.** They pass `front-door`, `positions` and the presence
    stores. No report causes a call to `db`, to `api` or to `dispatcher`.
12. **A copy never gives up and exits because something it needs is away.** It reports not ready,
    keeps trying, and carries on when the thing is back.

## What is left out on purpose

So that nobody adds them: no message broker or queue, no cache of rides, no leader or lock
service, no splitting of `db`, no part or copy that owns a zone, no resending by the front door
of a request that reached a copy, no clean-up of old rides, no push from `db` to the dispatcher.
Each was weighed and found not needed at this size, or a way to get wrong answers.
