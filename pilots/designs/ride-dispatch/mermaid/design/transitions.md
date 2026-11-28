# Every step

A **step** is one call to `db` that checks and changes everything it needs, all or nothing, and
says what happened. Steps are stored in `db` and called by name; a copy never does part of a
step itself. The names below are for talking about the design.

"Now" always means the `db` clock at the moment the step runs.

## Routes

| Route | Part | What it does | Answers |
|---|---|---|---|
| `PUT /drivers/{id}/online` | `api` | Step A1 | `200` |
| `POST /drivers/{id}/position` | `positions` | Keeps the report in memory; no step | `204`; `503` when no presence store can be reached |
| `GET /drivers/{id}` | `api` | Reads the driver by id; zone from the city view | `200`; `404` if no such driver; `503` if the view is not fresh |
| `GET /zones/{zone}` | `api` | Zone count from memory | `200`; `503` if the view is not fresh |
| `PUT /rides/{id}` | `api` | Step A2 | `201` first time; `200` after |
| `GET /rides/{id}` | `api` | Reads the ride by id; `driverZone` from the city view | `200`; `404`; `503` if a zone is needed and the view is not fresh |
| `POST /rides/{id}/cancel` | `api` | Step A3 | `200`; `409`; `404` |
| `POST /rides/{id}/pickup` | `api` | Step A4 | `200`; `409`; `404` |
| `POST /rides/{id}/dropoff` | `api` | Step A5 | `200`; `409`; `404` |
| `POST /offers/{id}/accept` | `api` | Step A6 | `200`; `409`; `404` |
| `POST /offers/{id}/decline` | `api` | Step A7 | `200`; `404` |
| `GET /healthz` | `api` | Last background result (see `parts.md`) | `200`; `503` |

Any of these can also be answered `503` when the part cannot take it (see `failures.md`).

**What a GET shows.**

- `GET /rides/{id}`: `state`; `driverId` is the ride's driver or `null`; `driverZone` is that
  driver's zone from the city view while the state is `accepted` or `in_progress`, and `null` in
  every other state; `charged`.
- `GET /drivers/{id}`: `online`; `zone` from the city view or `null` if no report is known;
  `rideId` is the driver's ride or `null`.
- A GET never changes anything. It shows the row as it is, even when a time limit has passed and
  has not been acted on yet.

## Steps called by api

### A1. Driver online

Given: driver id, online yes or no.

Make the driver if there is none. Set `online`. Touch nothing else: a ride or open offer the
driver has stays as it is.

Answer `200`.

### A2. Create ride

Given: ride id, rider, zone, fare.

- No ride with this id: store it as `searching`, with created at = now and limit at = now + 62 s.
  Answer `201` with `{"state": "searching"}`.
- A ride with this id exists: change nothing. Answer `200` with what `GET /rides/{id}` gives.

### A3. Cancel ride

Given: ride id. No such ride: `404`.

First, if the ride is `searching` and its limit has passed, end it as in D2 below.

| The ride is | Do | Answer |
|---|---|---|
| `searching` | Ride becomes `cancelled`. Its open offer, if any, closes as `withdrawn`, and that driver's `open offer` is cleared | `200` |
| `accepted` | Ride becomes `cancelled`. The driver's `ride` is cleared: the driver is free from now | `200` |
| `cancelled` | Nothing | `200` |
| `in_progress`, `completed`, `no_driver` | Nothing | `409` |

### A4. Pickup

Given: ride id. No such ride: `404`.

| The ride is | Do | Answer |
|---|---|---|
| `accepted` | Ride becomes `in_progress` | `200` |
| `in_progress` | Nothing | `200` |
| anything else | Nothing | `409` |

### A5. Drop-off

Given: ride id. No such ride: `404`.

| The ride is | Do | Answer |
|---|---|---|
| `in_progress` | Ride becomes `completed`. The driver's `ride` is cleared: the driver is free from now. A new UUID is stored as the ride's charge id, and its charge is due now | `200` |
| `completed` | Nothing | `200` |
| anything else | Nothing | `409` |

This step does not call the payment provider and does not wait for anything. The charge goes
out later through D7.

### A6. Accept offer

Given: offer id. No such offer: `404`.

First, if the offer is `open`:

- if its time has run out (expires at is not after now), close it as in D1;
- else if its ride's limit has passed, end the ride as in D2 (which closes the offer).

Then:

| The offer is | Do | Answer |
|---|---|---|
| `open` | Offer becomes `accepted`. Ride becomes `accepted` with this driver; its `open offer` is cleared. The driver's `ride` is set to this ride; the driver's `open offer` is cleared | `200` |
| `accepted` | Nothing | `200` |
| `declined`, `expired`, `undelivered`, `withdrawn` | Nothing | `409` |

An offer is `open` from the moment it is stored, before the gateway has answered. An accept
that arrives before the `202` is recorded succeeds.

### A7. Decline offer

Given: offer id. No such offer: `404`.

| The offer is | Do | Answer |
|---|---|---|
| `open` | Offer becomes `declined`. The driver is added to the ride's `refused by`. The ride's and the driver's `open offer` are cleared. The ride is waiting again | `200` |
| anything else | Nothing | `200` |

## Steps called by dispatcher

Each of these works on a bounded batch and skips rows another step holds, so several copies can
call them at once and each row is handled by one.

### D1. Close offers past their time

For up to 200 `open` offers whose expires at is not after now: the offer becomes `expired`; the
driver is added to the ride's `refused by`; the ride's and the driver's `open offer` are
cleared. Returns the zones of the rides that are now waiting.

This applies whether or not the offer was ever marked delivered (see "An offer whose sender
stopped" below).

### D2. End rides past their limit

For up to 200 `searching` rides whose limit at is not after now: the ride becomes `no_driver`;
its open offer, if any, closes as `withdrawn` and that driver's `open offer` is cleared.

### D3. Which zones have waiting rides

Returns the zones that have at least one waiting ride. Its cost must go with the number of
zones, not with the number of waiting rides.

### D4. Match a zone

Given: a zone, up to 64 candidate driver ids, the most pairs to make (32).

Go through the zone's waiting rides, oldest first, skipping any that another step holds. For
each, find the first candidate that is, right now in `db`: online, not busy, without an open
offer, not in this ride's `refused by`, not held by another step, and not already used in this
call. If there is one: store a new offer (new UUID, `open`, not delivered, created at = now,
expires at = now + 12 s), set it as the ride's and the driver's `open offer`. Stop when the
pairs or the candidates run out.

Returns the offers made (`offerId`, `rideId`, `driverId`, `zone`) and whether waiting rides
remain in the zone.

The candidates' zone and the age of their reports are **not** checked here: `db` does not know
them. The dispatcher only passes drivers whose report, in its city view, names this zone and is
at most 10 s old.

### D5. Offers delivered

Given: a list of offer ids, each with how many milliseconds ago its `202` arrived (measured by
the dispatcher copy on its own steady clock).

For each offer that is `open` and not yet delivered: mark it delivered and set expires at =
now − that many milliseconds + 10 s. Others: nothing (it was accepted or declined already).

### D6. Offers not made

Given: a list of offer ids.

For each offer that is `open` and not delivered: it becomes `undelivered`; the ride's and the
driver's `open offer` are cleared; the driver is **not** added to `refused by`. The ride is
waiting again and the same driver may get the next offer. Others: nothing (for example the
driver accepted before the send was given up on; the accept stands).

### D7. Claim charges

Given: how many.

For up to that many `completed` rides, not charged, whose charge due at is not after now: set
charge due at = now + 5 s and return `chargeId`, `rideId`, `riderId`, fare.

### D8. Charges done

Given: a list of ride ids. Set `charged` to `true` on each.

### D9. Who is free

Returns the ids of drivers who are online and not busy, each with whether it has an open offer.
Called by `api` too. Changes nothing.

## The life of an offer, end to end

1. D4 stores the offer as `open`. From this instant the driver holds it and can accept it.
2. The dispatcher copy that called D4 sends it to the gateway at once, with a 2 s deadline
   counted from the moment it sends.
3. One of:
   - `202` in time: D5. The offer now runs out 10 s after the `202` arrived.
   - Any other answer, an error, or 2 s with nothing: D6. No offer was made. If a `202` turns up
     after the 2 s it is ignored.
4. The offer closes by A6 (accept), A7 (decline), D1 (time ran out), D6 (not made), or A3/D2
   (the ride ended).
5. When it closes any way but accept while the ride is still `searching`, the ride is waiting
   again, and loop 3 of the dispatcher makes its next offer on its next tick.

**An `offerId` is sent to the gateway at most once.** If the send fails, the next try is a new
offer with a new id.

### An offer whose sender stopped

If a dispatcher copy stops between storing an offer (D4) and recording how the send ended (D5
or D6), nobody knows whether the gateway took it. The offer is then **treated as delivered**: it
simply stays `open` until its first expires at, 12 s after it was made (2 s for the send plus
10 s for the driver), and then closes as `expired` through D1. In that time the driver can
accept or decline it as normal. It is never sent again.

This is the reason an offer starts with expires at = created + 12 s: the rule needs no extra
machinery.

## The life of a charge

1. A5 stores the charge id on the ride and makes it due.
2. D7 hands it to one dispatcher copy and makes it not due for 5 s.
3. The copy posts it with a 4 s deadline. `201`: D8. Anything else: nothing.
4. If D8 has not happened, the charge is due again after the 5 s and step 2 repeats, with the
   **same** charge id, for as long as it takes.

Two copies can end up sending the same charge at the same time (one was slow, the 5 s passed).
That is safe because the charge id is the same. A second charge id for a ride can never exist:
it is written once, in A5.

## Time limits met by a request

A time limit is acted on by whichever comes first: the dispatcher's sweep (D1, D2) or a request
that touches the row (A3, A6). So the answers stay right even when no dispatcher copy is
running:

- an accept after the offer's time ran out gets `409`, and the offer is closed as `expired`
  there and then;
- an accept or cancel after the ride's limit gets `409`, and the ride becomes `no_driver` there
  and then.

When an accept and a time limit or a cancel arrive together, whichever step `db` runs first
wins, and the other sees the result. What was answered always agrees with what the ride shows.

## Repeats

Every step gives a success answer the route allows when the same request comes again:

| Request again | Gets |
|---|---|
| Online | `200`, nothing new |
| Position with a `seq` not higher | `204`, nothing new |
| Create ride | `200` with the ride as it stands (the first got `201`) |
| Cancel, once `cancelled` | `200` |
| Pickup, once `in_progress` | `200` |
| Drop-off, once `completed` | `200`; no second charge id |
| Accept, once `accepted` | `200` |
| Decline, once closed | `200` |

This is what lets `api` answer `503` whenever it is unsure, and the front door answer `503`
whenever a copy vanishes mid-request.
