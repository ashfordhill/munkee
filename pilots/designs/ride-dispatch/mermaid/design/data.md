# What the stores keep

Field names here are for talking about the design. The build may spell them as it likes, but
each field and each rule must exist.

## In db (PostgreSQL): the truth

All times in these records are taken from the `db` clock.

### Driver

One per driver id. Made by the first `PUT /drivers/{driverId}/online`. Never deleted.

| Field | Meaning |
|---|---|
| id | The driver id the caller chose |
| online | The last value put |
| ride | The ride this driver is busy with, or nothing. Set from accept until drop-off or cancel |
| open offer | The offer this driver holds open, or nothing |

A driver's zone is **not** here. It lives in the presence stores only.

### Ride

One per ride id. Made by the first `PUT /rides/{rideId}`. Never deleted.

| Field | Meaning |
|---|---|
| id, rider, zone, fare | As put |
| state | `searching`, `accepted`, `in_progress`, `completed`, `cancelled`, `no_driver` |
| created at | When the ride was stored |
| limit at | Created at plus 62 s. A ride still searching then becomes `no_driver` |
| driver | The driver who accepted, or nothing. Stays set after the ride ends |
| open offer | The ride's open offer, or nothing |
| refused by | The drivers who declined this ride or let its offer run out |
| charge id | A UUID chosen at drop-off, never changed. Nothing before drop-off |
| charge due at | When the charge should next be sent. Set to "now" at drop-off, pushed on 5 s each time it is handed out |
| charged | `true` once the payment provider answered `201` |

A **waiting ride** is one that is `searching`, has no open offer, and whose limit has not passed.

### Offer

One per offer ever made. The id is a new UUID chosen when the offer is made. Never deleted, so
an accept or decline for any offer ever sent can be answered rightly.

| Field | Meaning |
|---|---|
| id, ride, driver, zone | Who it is for. Zone is the ride's zone |
| state | `open`, or closed as one of `accepted`, `declined`, `expired`, `undelivered`, `withdrawn` |
| delivered | Whether the gateway's `202` has been recorded |
| created at | When the offer was stored, just before it was sent |
| expires at | When it runs out. At first: created at plus 12 s. Once delivered: the moment the `202` arrived plus 10 s |

How an offer closes:

| Closed as | When | Counts against the driver for this ride |
|---|---|---|
| `accepted` | The driver accepted | — |
| `declined` | The driver declined | yes |
| `expired` | Its time ran out | yes |
| `undelivered` | The gateway did not answer `202` within 2 s | no |
| `withdrawn` | Its ride was cancelled or became `no_driver` | no |

### What must always be true in db

`db` itself must enforce 1, 2 and 6 (as constraints), so that no fault in a copy can break them.

1. A ride has at most one open offer.
2. A driver has at most one open offer.
3. A driver's `open offer` names an offer exactly while that offer is `open`; the same for a
   ride's `open offer`.
4. A driver's `ride` names ride R exactly while R is `accepted` or `in_progress` and R's driver
   is that driver. So a driver is busy with at most one ride.
5. A busy driver has no open offer.
6. An offer id, a ride id and a driver id are each unique.
7. An offer is made only for a waiting ride, to a driver who at that instant is online, not
   busy, has no open offer and is not in the ride's `refused by`.
8. Only an `open` offer can change state, and only once.
9. `completed`, `cancelled` and `no_driver` never change. The one thing that changes after a
   ride is final is `charged`, from `false` to `true`, on a `completed` ride.
10. A ride has a charge id exactly when it is `completed`. It has one, for ever.
11. A ride is `searching` with its limit passed only until the next sweep or the next request
    that touches it.

### What must be quick to find

Each of these is asked many times a second and must cost the same however many old rides and
offers there are:

- a ride, an offer or a driver by its id;
- whether a given zone has any waiting ride, and its waiting rides oldest first;
- the `searching` rides whose limit has passed;
- the `open` offers whose time has run out;
- the `completed` rides not yet charged whose charge is due;
- the drivers who are online and not busy (a pass over the whole driver table is fine: it is a
  few thousand short rows).

### Lock order

A step that needs more than one row takes them in this order: ride, then offer, then driver. A
step that starts from an offer id first reads which ride it belongs to, then takes the ride.
Matching takes rides and drivers by skipping any that another step holds, never by waiting.
This order is what rules out two steps waiting on each other for ever.

## In presence-a and presence-b (Redis): the latest report

One entry per driver, the same in both stores.

| Field | Meaning |
|---|---|
| driver id | The key |
| zone | From the report |
| seq | From the report. An entry is replaced only by a higher `seq` |
| received at | Wall-clock time, in milliseconds, when a `positions` copy took the report |

Nothing else is kept. Entries are never removed. Nothing is on disk.

A report is **taken** when it is in a presence store. A report with a `seq` not higher than the
one held changes nothing, not even `received at`.

## In memory

| Where | What | Lost when the copy stops |
|---|---|---|
| `positions` | Newest report per driver since the last batch (up to 200 ms) | Yes, and that is allowed |
| `api`, `dispatcher` | The city view (see `parts.md`) | Yes; rebuilt within a second of starting |
| `api` | Zone counts; the last `/healthz` result | Yes; rebuilt |
| `dispatcher` | Sends in flight; counters for failing outside parties | Yes; `db` covers the sends |
| `front-door` | Which copies are up | Yes; rebuilt within a second |

Nothing in this table is owed to anyone.

## How much there is

At the usual traffic: about 2,000 driver rows; about 20 new rides and a little over 20 new
offers a second, so around 150,000 rows an hour between them. Nothing is cleaned up. The look-ups
above are built so that old rows cost nothing. If the build is to run for days, add a clean-up
then; it is not part of this design.
