# Timing and numbers

Every number in the design is here. The other files repeat some of them for reading; if two
disagree, this file is right. The figures for container size and usual traffic are to be settled
in a trial; the last section says what to change when they are.

## Limits from ROUTES.md and how each is met

| Limit | How it is met | Worst case in normal running |
|---|---|---|
| Position report: `204` within 100 ms | Answered from memory before anything is stored. Own lane at the front door | A few ms |
| Every other route within 200 ms | One call to `db` per route; `GET /zones` and `/healthz` from memory. Shed with `503` rather than wait | Tens of ms |
| Drop-off within 200 ms whatever the payment provider does | Drop-off only writes to `db`. The provider is called later by another part | As any route |
| A GET at most 2 s old | Ride and driver rows are read fresh from `db`. Zones and counts come from the city view, see below | Under 1 s |
| Offer at the gateway within 1 s of the `201` | Dispatcher asks `db` for waiting zones every 100 ms, then matches and sends at once | About 150 ms |
| Offer within 1 s of the last offer closing | Decline and not-made leave the ride waiting for the next 100 ms tick. The sweep for run-out offers also runs every 100 ms and matches at once | About 250 ms |
| Offer runs out 10 s after the `202` | Expires at is set from when the `202` arrived. Swept every 100 ms; an accept after the time is refused even before the sweep | 10.0 to 10.1 s |
| `no_driver` between 60 and 65 s | Limit is 62 s after the ride was stored. Swept every 250 ms | 62.0 to 62.3 s |
| `charged` within 10 s of drop-off | Charge loop every 200 ms | About 0.3 s |
| `charged` within 60 s of the provider being back | Each charge is retried every 5 s with a 4 s deadline | About 10 s |
| `/healthz` `200` within 90 s of a container starting | `db` replays its log in under 20 s; own parts are ready seconds after `db` is | Under 30 s |
| All caught up within 60 s after that | Sweeps act on everything overdue on their first runs | A few seconds |

### Why 62 s

"Never before 60 seconds" is counted from the `201` the caller got, which is a little after the
ride was stored, and later still if the first answer was lost and the caller had to send again.
"No later than 65" leaves room the other way. 62 s gives 2 s for a late answer and 3 s for a
late sweep.

### How old the city view can be

| What | Steps | Worst case |
|---|---|---|
| A report reaching a store | Batch every 200 ms | 0.2 s |
| A store's news reaching a copy's view | Read every 500 ms per store, 250 ms apart | 0.25 s with both stores up, 0.5 s with one |
| A change in `db` reaching the free set | Read every 500 ms (`api`), 200 ms (`dispatcher`) | 0.5 s, 0.2 s |
| Zone counts worked out again | Every 250 ms | 0.25 s |
| **A driver's zone in a GET** | report, store, view | **0.7 s** |
| **A zone count** | the slower half, then the count | **about 1 s** |
| **When reads are failing** | answers stop at 1.2 s without a good read; plus batch and count | **1.65 s**, then `503` |

All are inside the 2 seconds the routes page allows. The 1.2 s cut-off is what guarantees it.

### How fast a freed driver gets a waiting ride

Drop-off or cancel frees the driver in `db` at once. The dispatcher's free set sees it within
200 ms, its next tick is within 100 ms, and the offer goes out: about 350 ms.

## The numbers

### front-door

| What | Value |
|---|---|
| Look up copies in DNS | every 1 s |
| Probe `GET /ready` | every 1 s; out after 2 misses; in after 1 pass |
| Time for a copy to accept a connection | 200 ms, then one try on another copy |
| Requests in flight per `positions` copy | 64 |
| Wait for a place, position lane | 20 ms, then `503` |
| Requests in flight per `api` copy | 48 |
| Wait for a place, api lane | 100 ms, then `503` |
| Copy silent on a request | 3 s, then `503` |

### positions

| What | Value |
|---|---|
| Batch to the presence stores | every 200 ms |
| Deadline for a store call | 300 ms |
| No store call succeeded for | 1 s, then reports get `503` and the copy is not ready |

### City view (api and dispatcher)

| What | Value |
|---|---|
| Read each presence store | every 500 ms, the two 250 ms apart; deadline 300 ms |
| Read who is free from `db` | `api` every 500 ms; `dispatcher` every 200 ms; deadline 300 ms |
| A half counts as fresh for | 1.2 s after its last good read |
| Zone counts worked out | every 250 ms |
| A report makes a driver count for a zone for | 10 s after it was received |
| Driver left out of candidates after this copy paired it | 400 ms |

### api

| What | Value |
|---|---|
| Connections to `db` per copy | 12: 8 for changing routes, 4 for GETs and the city view |
| Wait for a `db` connection | 75 ms, then `503` |
| Deadline for a `db` call | 1.5 s, then `503` |
| `/healthz` worked out | every 500 ms; probe and ping deadline 300 ms; result good for 1.5 s |
| List of copies must be unchanged for | 3 s before `/healthz` can be `200` |

### dispatcher

| What | Value |
|---|---|
| Sweep for offers past their time (D1) | every 100 ms, up to 200 a call |
| Sweep for rides past their limit (D2) | every 250 ms, up to 200 a call |
| Matching tick (D3, D4) | every 100 ms |
| Candidates passed per match call | up to 64 |
| Pairs made per match call | up to 32 |
| Zone left alone after a call that made no offer | 250 ms |
| Gateway deadline | 2,000 ms from sending |
| Gateway sends in flight per copy | 512 |
| Gateway failing | last 10 offers failed and no `202` for 3 s: one offer per 500 ms until a `202` |
| Charge loop (D7) | every 200 ms |
| Payment deadline | 4 s |
| Charge due again after being handed out | 5 s |
| Payment sends in flight per copy | 32; 4 after 10 failures in a row, until a `201` |
| Connections to `db` per copy | 8 |
| Deadline for a `db` call | 1.5 s |

### Time limits kept in db

| What | Value |
|---|---|
| Ride limit | 62 s after the ride was stored |
| Offer, before the `202` is recorded | runs out 12 s after it was made |
| Offer, once delivered | runs out 10 s after the `202` arrived |
| A step waiting for a row another step holds | 500 ms, then it gives up |

### db and presence stores

| What | Value |
|---|---|
| `db` connections allowed | 100 (80 used at four copies) |
| `db` shared buffers | about 256 MB |
| `db` checkpoint | about every 60 s, so that restart takes under 20 s |
| Presence store memory cap | about 256 MB each |
| Node heap limit, own parts | about 512 MB |

## What the usual traffic costs

Rough sums, to show where the room is and where it is not.

- **front-door:** about 2,000 reports a second plus a few hundred other requests. A ready-made
  proxy does this on a small part of half a core, given callers keep their connections open.
- **positions:** 2,000 tiny requests a second with no call per request. One copy can carry it;
  more copies leave room.
- **presence stores:** a handful of batch writes and full reads a second each. Next to nothing.
- **api:** about 20 new rides a second and some 100 follow-on requests, plus GETs. Light.
- **dispatcher:** about 20 to 30 offers and 20 charges a second, plus its polls. Light.
- **db:** about 7 commits for a ride from request to charge, so about 150 a second, plus about
  100 cheap polls a second from sweeps and views. Comfortable.
- **In a burst** (200 ride requests a second for 20 s) `db` is the part that fills: over 1,000
  commits a second for a while. Requests may then be late or get `503`, which is allowed; no
  copy keeps a backlog, so things are normal again as soon as the burst ends.

## If the figures change after the trial

| If | Then |
|---|---|
| More drivers | More `positions` copies carry the reports. The free-set read grows with the number of drivers: if it starts to cost `db`, read it less often in `api` (up to 1 s) before touching the dispatcher's 200 ms |
| More ride requests | `db` fills first. Batch the dispatcher's calls harder (D5, D6, D8 already take lists) and keep an eye on commits per ride |
| Smaller containers | Raise the two 300 ms deadlines and the 1.2 s cut-off together, keeping "batch + cut-off + count" under 2 s |
| Fewer containers allowed | Drop `presence-b`. Nothing else changes |
| Offers arrive late under load | Shorten the 100 ms ticks first; they cost `db` very little |
