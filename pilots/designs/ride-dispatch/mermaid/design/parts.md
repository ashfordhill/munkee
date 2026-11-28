# Parts and stores

What each part does, what it holds, what it exposes and when it counts as ready. Numbers given
here are repeated in `timing.md`; change them there.

## Compose facts

- Seven services with exactly these names: `front-door`, `positions`, `api`, `dispatcher`, `db`,
  `presence-a`, `presence-b`. Other parts find them by these names.
- `positions`, `api` and `dispatcher` are own code and each has a `build:` entry. They may share
  one source tree and one Dockerfile and differ only in the command they start with. The city
  view and the `db` calls are shared code.
- `front-door`, `db` and `presence-a`/`-b` run from their published images. Their settings and
  the front door's config file are mounted in or passed as command options. They have no `build:`.
- Only `front-door` publishes a port: `${PORT:-8080}:8080`. No `container_name` anywhere.
- No copy count is written in the compose file. The tester sets it.
- No restart policy. The tester starts what it stopped. See rule 12 in `architecture.md`: own
  parts never exit because something they need is away.
- Do not rely on start order. Every part waits for what it needs and reports not ready meanwhile.
- `db` keeps its data on a named volume, so it starts again with its disk as it was. The presence
  stores have no volume.
- `DRIVER_GATEWAY_URL` and `PAYMENTS_URL` go to `dispatcher` only.
- Design for half a core and 1 GB per container. Give Node a heap limit of about 512 MB.
- No other containers. The count is at the limit of 16.

## front-door

HAProxy from its published image, one container, no state. It is ready-made because one
container on half a core must pass every request the service gets, position reports included,
and a ready-made proxy does that with far less processor than Node would.

What it must do:

1. Listen on 8080 inside the container.
2. Send `POST /drivers/{driverId}/position` to `positions`. Send every other request, `/healthz`
   included, to `api`.
3. Find the copies of `positions` and `api` by looking up those service names in Docker's
   built-in DNS, again at least every second, with room for 8 copies of each. It must start and
   stay up when no copy can be found yet, and take copies in as they appear.
4. Probe each copy with `GET /ready` every second. Two misses take the copy out. One pass puts it
   back.
5. For `positions`: send one driver's reports to the same copy while the set of copies stays the
   same (hash on the request path). For `api`: send to the copy with the fewest requests in
   flight.
6. Keep the two lanes apart. Each copy of `positions` gets at most 64 requests in flight and a
   request may wait 20 ms for a place. Each copy of `api` gets at most 48 in flight and a request
   may wait 100 ms. A request that cannot get a place in that time is answered `503`. This is
   what stops any number of position reports from holding up a ride request.
7. Never show a caller anything of its own but `503`. No ready copy, a connection refused, a copy
   that died mid-answer, a wait that ran out, a copy silent for 3 s: all `503`. A `502` or `504`
   must never leave the front door.
8. Give a copy 200 ms to accept a connection. If it does not, try once more on another copy.
   Never resend a request that reached a copy.
9. Keep connections open and reuse them, to callers and to copies.
10. Write no log line per request.

Pointers for whoever writes the config (names of HAProxy features, to look up in its manual):
`resolvers` with Docker's DNS at `127.0.0.11`, `server-template` with `init-addr none`,
`balance uri` with `hash-type consistent`, `balance leastconn`, per-server `maxconn`,
`timeout queue`, `timeout connect`, `timeout server`, `option redispatch`, `retry-on
conn-failure`, `option httpchk`, `http-reuse`, and `errorfile` (whose file can carry a `503`
status line whatever error it stands in for).

The front door has no part in `/healthz` beyond passing it to `api`. When no `api` copy is
ready, rule 7 makes `/healthz` a `503`, which is the right answer.

## positions

Own code. Takes position reports and nothing else. Talks only to the presence stores.

- **Route:** `POST /drivers/{driverId}/position`. Also `GET /ready` for probes.
- **On a report:** stamp it with the time received (wall clock, milliseconds). Keep it in a map
  in memory, one entry per driver, replacing the entry only if the new `seq` is higher. Answer
  `204`. Do nothing else: no check that the driver exists or is online, no call to anything.
- **Every 200 ms:** take the whole map as one batch and start a fresh map. Send the batch to
  `presence-a` and to `presence-b` at the same time, each with a 300 ms deadline. A store that
  fails is ignored for that batch. If both fail, merge the batch back into the map (higher `seq`
  wins) so it goes with the next one. When the map is empty, ping the stores instead.
- **When it cannot take reports:** if no call to either store has succeeded for 1 s, answer every
  report `503` until one succeeds. A `204` must mean "this will be seen within 2 seconds unless a
  part stops".
- **Ready when:** it is listening and a call to at least one presence store succeeded within the
  last second.
- **Holds:** up to 200 ms of reports. Losing them when the copy stops is allowed.
- **Keep it lean.** At one copy this part takes every report on half a core. No per-request
  logging, no heavy framework on this route.

More copies take more reports. Copies do not know of each other.

## The city view (shared by api and dispatcher)

A structure in memory, one per copy, rebuilt from the stores on a clock. It has two halves.

**Who is where** (from the presence stores). A map from driver to `zone`, `seq`, time received.

- Each store is read in full every 500 ms, with a 300 ms deadline. The two reads are 250 ms out
  of step, so with both stores up the view takes in news every 250 ms.
- Each entry read is merged in: it replaces what is held only if its `seq` is higher. Entries are
  never removed. So a store that has just restarted empty does no harm.
- This half is *fresh* when at least one store has answered within the last 1.2 s.

**Who is free** (from `db`). The set of drivers that are online and not busy, each marked with
whether it has an open offer.

- Read every 500 ms in `api` and every 200 ms in `dispatcher`, with a 300 ms deadline. Each read
  replaces the set.
- This half is *fresh* when the last good read is at most 1.2 s old.

**What is worked out from it:**

- *A driver's zone*: the entry's zone, or `null` when there is none. Any age. Used for `zone` in
  `GET /drivers/{id}` and `driverZone` in `GET /rides/{id}`.
- *Zone counts* (`api` only): for each zone 1 to 50, how many drivers are in the free set (open
  offer or not), with an entry naming that zone and received at most 10 s ago. Worked out again
  every 250 ms, because entries age even when nothing arrives.
- *Candidates for a zone* (`dispatcher` only): drivers in the free set with no open offer, with
  an entry naming that zone and received at most 10 s ago, leaving out drivers this copy paired
  in the last 400 ms (the free set has not caught up with those yet).

The time received is stamped by a `positions` copy and compared with the clock of the `api` or
`dispatcher` copy. All containers run on one host and share its clock.

## api

Own code. Serves every route except position reports. Talks to `db` and reads the presence
stores. Never calls an outside party.

- **Routes:** all in `ROUTES.md` but the position report, plus `GET /ready`. The table in
  `transitions.md` says what each does.
- **Changing routes** make one call to `db` (L10) that does the whole step, and turn what comes
  back into the answer. The copy decides nothing itself.
- **`GET /rides/{id}` and `GET /drivers/{id}`** read one row from `db` by id, and take the zone
  from the city view. When the answer needs a zone (a ride that is `accepted` or `in_progress`;
  any driver) and the who-is-where half is not fresh, answer `503`.
- **`GET /zones/{zone}`** is answered from the zone counts in memory, with no call to anything.
  When either half of the city view is not fresh, answer `503`.
- **Connections to `db`:** 12 per copy. 8 for changing routes, 4 kept for GETs and the city view,
  so that a rush of one kind cannot starve the other.
- **Shedding:** a request that cannot get a `db` connection within 75 ms is answered `503`. A
  `db` call that is not back in 1.5 s, or whose connection breaks, is answered `503`.
- **Bodies:** JSON. Where `ROUTES.md` gives a body, exactly that. Where it gives none (`200` on
  online, cancel, pickup, dropoff, accept, decline; `404`; `409`; `503`), an empty JSON object.
- **At start:** connect to `db`, waiting as long as it takes. Under a `db`-wide lock, put the
  tables and stored steps in place if they are not there at the expected version (the dispatcher
  does the same; whoever is first does it, the rest find it done). Load both halves of the city
  view. Then listen.
- **Ready when:** a ping to `db` succeeded within the last second, the tables are in place, and
  both halves of the city view are fresh.
- **Holds:** the city view and zone counts. Nothing that matters if lost.

### /healthz

Each `api` copy works this out in the background every 500 ms and answers `GET /healthz` from
the last result, at once. The result is good when all of these hold:

- this copy is ready;
- Docker's DNS lists at least one copy each of `positions`, `api` and `dispatcher`;
- every listed copy answers `GET /ready` with `200` within 300 ms;
- `db`, `presence-a` and `presence-b` each answer a ping within 300 ms;
- the list of copies has been the same for 3 s (so that at first start a copy that is up early
  does not say `200` before the others even exist).

Answer `200` when the last result is good and at most 1.5 s old. Otherwise `503`.

A copy that is stopped is not in the DNS list. So with two or four copies, `/healthz` can be
`200` while one copy is down, provided the rest are ready. It is never `200` while a store is
down, while a listed copy is not ready, or while a part has no copy at all.

## dispatcher

Own code. Has no public routes, only `GET /ready`. It does everything that happens without a
caller asking: time limits, matching, sending offers, sending charges. Talks to `db`, reads the
presence stores, and is the only part that calls the outside parties.

It runs four loops. A loop never overlaps itself: if a run is still going when the next is due,
that run is skipped. Every call to `db` hands back only work that no other copy has been given,
so any number of copies can run the same loops.

**1. Offers past their time, every 100 ms.** Ask `db` to close open offers whose time has run
out. `db` returns the zones of the rides that are now waiting; match those zones at once (loop 3)
without waiting for its tick.

**2. Rides past their time, every 250 ms.** Ask `db` to end searching rides whose limit has
passed as `no_driver`.

**3. Matching, every 100 ms.** Only when the who-is-where half of the city view is fresh.

- Ask `db` which zones have waiting rides. Usually none or a few.
- For each such zone with candidates in the city view, pick up to 64 candidates at random and ask
  `db` to pair the zone's waiting rides, oldest first, with them, up to 32 pairs a call. `db`
  does the real checks and returns the offers it made.
- Send each returned offer to the gateway straight away (L12), all at once, each on its own. Do
  not wait for answers before going on. Up to 512 sends may be in flight per copy; at that many,
  matching pauses until some finish.
- If `db` says rides are still waiting in the zone and offers were made, go round again with new
  candidates. If a call made no offers, leave that zone alone for 250 ms.
- When a send ends, tell `db`: `202` in time means delivered, with how many milliseconds ago the
  `202` arrived; anything else, or 2 s with no answer, means not made. These reports may be
  gathered for a few milliseconds and sent as one call.

**4. Charges, every 200 ms.** Ask `db` for charges that are due, as many as there are free
places (32 sends in flight per copy). `db` marks each as not due again for 5 s and returns it.
Send each to the payment provider (L13) with a 4 s deadline. On `201`, tell `db` it is charged.
On anything else do nothing: it comes due again by itself.

**When an outside party is failing:**

- *Gateway.* When this copy's last 10 offers all failed and it has seen no `202` for 3 s, it
  makes at most one offer every 500 ms until a `202` comes, then goes back to full speed. Without
  this, a gateway that is away would have every waiting ride making and closing offers as fast as
  the loop turns, and `db` could not keep up with the routes.
- *Payment provider.* When this copy's last 10 charges all failed, it keeps only 4 sends in
  flight until a `201` comes, then goes back to 32.

**Connections to `db`:** 8 per copy.

**At start:** as `api`: wait for `db`, put the tables in place if needed, load the city view,
start the loops.

**Ready when:** a ping to `db` succeeded within the last second, the tables are in place, both
halves of the city view are fresh, and each loop has run within the last second. The state of
the outside parties plays no part.

**Holds:** the city view, and sends in flight. A send lost with its copy is covered by what `db`
already holds: see "An offer whose sender stopped" in `transitions.md` and the 5 s on charges.

More copies send more offers and charges at once and turn the loops more often between them.

## db

PostgreSQL from its published image, one container, data on a named volume. It holds everything
in `data.md` and runs every step in `transitions.md` as a stored step called once.

What its settings must achieve:

- **A commit is on disk before it is confirmed.** Keep synchronous commit and fsync on. This is
  what "nothing accepted may be lost" rests on. Do not trade it for speed.
- **Starts again fast after being stopped dead.** Keep checkpoints frequent enough (about every
  minute) that replaying the log takes well under 20 s on half a core.
- **Fits the container.** About 256 MB of shared buffers, at most 100 connections. At four
  copies the parts use 80.
- **Steps do not wait long on each other.** A step that cannot get a row within half a second
  gives up, and the caller is answered `503`.

`db` is the scarce part: it does not gain from more copies. Spend it carefully. Every route is
one call. Lists from the dispatcher go as one call. Keep the tables lean (`data.md` says which
look-ups must be quick, and no more than those need an index).

## presence-a and presence-b

Redis from its published image, two containers that know nothing of each other. Nothing is kept
on disk: turn snapshots and the append log off. Cap memory at about 256 MB.

Each offers three things, used the same way on both:

- **Write a batch.** For each entry (`driverId`, `zone`, `seq`, time received): keep it if there
  is no entry for that driver or the held `seq` is lower; otherwise change nothing. Each entry's
  compare-and-keep must be one indivisible act inside the store (a script run by the store),
  because two `positions` copies can write the same driver.
- **Read everything.** All entries.
- **Ping.**

They hold only the latest report per driver. A store that restarts is empty and fills again
within about a second as drivers report.
