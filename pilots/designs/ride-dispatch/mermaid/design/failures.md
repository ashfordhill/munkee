# When things go wrong

What the service does when a container stops, an outside party misbehaves, or a burst arrives.
Three ideas carry all of it:

- Everything owed is a row in `db`. A copy that stops takes nothing with it.
- Every request is safe to send again, so a part that is unsure answers `503`.
- An answer that cannot be shown to be fresh is not given.

## A container is stopped dead

"Seen by callers" covers the 30 seconds it is down, plus a second or two either side.

| Stopped | Seen by callers | Keeps working | Lost | When it is back |
|---|---|---|---|---|
| `front-door` | No answers for about a second. They send again | Everything behind it: time limits, offers, charges | Nothing; it holds no state | Finds the copies again within a second |
| One of several `positions` copies | Reports on their way to it get `503` or no answer for up to 2 s, then go to the other copies | Everything | Up to 200 ms of reports it had answered | Taken back by the front door after one good probe |
| The only `positions` copy | Every report gets `503`. After 10 s no driver's report is fresh: zone counts fall to 0 and no offers are made. Both are right, since no reports are being taken | Rides in progress, pickups, drop-offs, charges, cancels, new rides (they wait) | Up to 200 ms of reports | Drivers fit again within 2 s of their next report |
| One of several `api` copies | Requests on their way to it get `503` or no answer; sent again, they land on another copy | Everything | Nothing | Ready after its first city view, about a second |
| The only `api` copy | Every route but position reports gets `503` | Position reports; the dispatcher: time limits, offers out, charges out | Nothing | As above. Accepts that could not get through meet offers that may have run out: they get `409`, rightly |
| One of several `dispatcher` copies | Nothing, except: offers it was sending stay open for up to 12 s instead of being judged at 2 s, and charges it was sending go again after 5 s | Everything; the other copies take all the work | Nothing | Joins in at once |
| The only `dispatcher` copy | Rides are taken but get no offers. Rides do not turn `no_driver` on time. `charged` stays `false` | All routes. Accept and cancel still apply time limits that have passed (see `transitions.md`), so their answers stay right | Nothing | On its first ticks: overdue rides end, overdue offers close, waiting rides get offers, due charges go out |
| `db` | Every route but position reports gets `503` (no `api` copy is ready, so the front door answers) | Position reports and the presence stores | Nothing that was answered: every answered step was on disk | Replays its log (under 20 s). `api` and `dispatcher` reconnect and are ready within a second or two. Sweeps act on every limit that ran out |
| `presence-a` or `presence-b` | Nothing | Everything, from the other store | Nothing: the other store has every report | Starts empty, is full again within about a second |

Notes on the table:

- **`/healthz`** is not `200` while a store is down, while a listed copy is not ready, or while a
  part has no copy. With several copies it can stay `200` while one copy is down (see `parts.md`).
- **In-flight requests to a copy that dies** may or may not have been done. The caller gets
  `503` from the front door, or nothing, and sends again. The repeat rules make that right:
  for example a ride whose `201` was lost gets `200` on the resend, and there is one ride.
- **A `db` call in flight when `db` dies** leaves `api` not knowing. It answers `503`. After the
  restart the resend finds the step done or not done and answers accordingly.
- **Nothing happens twice** because each thing that could: an offer to the gateway is sent once
  per id and never resent; a charge is resent only with the same id; a step repeated changes
  nothing.

## A part cannot reach something it needs

Every call has a deadline (see `timing.md`). A container that was stopped dead may not refuse
connections; it may just not answer. Without deadlines, callers would hang behind it.

| Who | Cannot reach | Does |
|---|---|---|
| `positions` | One presence store | Carries on with the other |
| `positions` | Both for 1 s | Answers reports `503`; not ready |
| `api`, `dispatcher` | One presence store | Carries on with the other |
| `api` | Both for 1.2 s | `503` on `GET /zones`, `GET /drivers/{id}`, and `GET /rides/{id}` for rides that are `accepted` or `in_progress`. The copy is also not ready, so within 2 s the front door takes it out and answers `503` for every `api` route |
| `dispatcher` | Both for 1.2 s | Makes no offers; sweeps and charges go on; not ready |
| `api` | `db` | `503` on everything that needs it; not ready, so the front door answers `503` for every `api` route |
| `dispatcher` | `db` | Loops fail and try again each tick; not ready |

Both presence stores being away at once cannot come from one stopped container. Those rows are
there so the build does something sound if it ever happens, at first start for instance.

Client libraries must be set to fail at once when a store is away, not to queue commands for
later.

## The gateway misbehaves

| The gateway | What happens |
|---|---|
| Takes seconds to answer one offer | Only that offer waits. Every send is on its own, up to 512 at a time per copy, so no other offer is held up. At 2 s the offer is closed as not made and the ride gets a new one |
| Answers with an error | The offer is closed as not made at once. The ride is waiting again and gets a new offer on the next tick, possibly to the same driver. The driver is not counted as having refused |
| Does what was asked and never answers | At 2 s the offer is closed as not made. If the driver then accepts it, the answer is `409`: by the routes page no offer was made. If the driver accepts within the 2 s, the accept stands |
| Is away or failing for everyone | After 10 failures in a row and 3 s without a `202`, each dispatcher copy makes one offer every 500 ms as a probe. Rides wait, keeping their 62 s limit. The first `202` brings full speed back, and every waiting ride with a fitting driver gets its offer within about a second |
| Answers `202` after more than 2 s | Too late: the offer was closed at 2 s and the late answer is ignored |

No route is touched by any of this: routes never wait for the gateway.

## The payment provider misbehaves

| The provider | What happens |
|---|---|
| Is slow but answers `201` within 4 s | The ride is charged when the answer comes |
| Is slower than 4 s, errors, or is away | The charge is sent again every 5 s with the same charge id, without end. After 10 failures in a row a copy keeps only 4 sends going at a time |
| Charges and never answers | We do not know, so we send again. The same charge id makes that safe; the next `201` sets `charged` |
| Comes back | The next sends succeed; `charged` is `true` for every waiting ride within about 10 s |

Drop-off is confirmed in the same time whatever the provider is doing, because drop-off only
writes to `db`.

## A burst

Ten times the ride requests for 20 seconds.

- **Position reports are not in the way.** They have their own lane, part and stores.
- **New rides** are one small write each. `api` copies take them as fast as `db` commits.
- **Drivers run out before the service does.** With about 2,000 drivers and 4,000 new rides,
  many rides wait. Waiting rides cost nothing while they wait: the dispatcher only asks `db`
  about zones that have both waiting rides and candidates.
- **When a place is too full, it says so quickly.** The front door holds a request at most
  100 ms for a place at `api`; `api` holds it at most 75 ms for a `db` connection. Past that
  the answer is `503` and the caller sends again. Nothing is taken and then dropped.
- **Afterwards.** No copy has a backlog in memory. Rides that found no driver end as `no_driver`
  at 62 s, a couple of hundred per sweep. Things are normal as soon as the requests are.

## Busy zones

Half the rides and half the drivers in one zone change nothing in the shape: no part, copy,
connection or lock belongs to a zone. Every dispatcher copy can match in the busy zone at the
same time. Each takes different waiting rides (they skip rides another copy holds) and a
different random handful of candidates, and `db` settles any overlap.

## Things that look like faults and are not

- A driver gets a second offer for the same ride after the gateway failed to take the first.
  Allowed: no offer was made the first time.
- `GET /rides/{id}` shows `searching` a moment after the 62 s. The sweep is within 250 ms; the
  routes page allows until 65 s.
- `/healthz` is `503` for 3 s after a copy joins. That is the wait for the list of copies to
  settle.
- A driver's `zone` is `null` after both presence stores were empty at once. It is right again
  within 2 s of the driver's next report.
