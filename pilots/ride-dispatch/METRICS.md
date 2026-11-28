# What the ride-dispatch suite reports (for the owner's approval)

Every test plays all riders, drivers, the driver app gateway and the payment provider, so it knows the
right result of everything. Load is open-loop (fixed arrival times drawn once from seed `ride-dispatch-1`),
every build runs with 0.5 core and 1 GB per container, built parts at 2 copies unless stated, and each
test starts from `down -v` + `up` with the same drivers loaded. Time limits are the ones ROUTES.md states.

| Number | How it is measured | What in a build moves it | What else could move it, and how the suite stops that |
| --- | --- | --- | --- |
| **W1 Double assignment** (count) | Offers seen at the gateway stand-in, per driver and per ride: a new offer arriving before the earlier one could have closed (earliest possible close: decline sent, 10 s after our `202`, cancel sent, our failure answer) or while the driver's accepted ride is not yet dropped off | How choosing a driver is guarded when copies choose at once | Clock skew: none (one clock, all events stamped in one process). Only certain overlaps count; borderline cases go the build's way |
| **W2 Unfit offers** (count) | Offer to a driver who at no moment in the 2 s before it reached the gateway was online, reporting the ride's zone at most 10 s before, and not a decliner/expirer of this ride | How fresh the dispatcher's picture of drivers is | Report timing: judged from our own send/answer stamps of every report, with the 2 s allowance on both ends |
| **W3 Unexplained ride states** (count) | Rides whose reads or answers no allowed order explains: change after final, `no_driver` before 60 s or after an accepted `200`, wrong `409`/`200`, never final 60 s after its limit | Whether the 10 s / 60 s limits survive restarts and act once among copies; guards on state changes | Read lag: any read within its 2 s allowance is right. Crossing requests: the answer the build gave decides |
| **W4 Charge errors** (count) | At the payment stand-in: rides with two charged `chargeId`s, completed rides never charged, other rides charged, wrong amount, `charged:true` read before any `201` | How the state change and the provider call are tied; retry with the same id | Provider failures are every fifth call by counter, not chance |
| **W5 Lost writes** (count) | A request answered with success whose effect a later read (past the 2 s lag) or the final sweep no longer shows; reports excepted | Whether a request is stored before it is answered | Final sweep runs after every part is up and settled, so slowness is not counted as loss |
| **W6 Wrong reads** (count, *added*) | `GET` values that were never true within the allowed lag (free-driver counts, driver zone/ride, `driverZone`) | Read models and caches | Bounds use the whole lag window; reads merely older than 2 s are counted as *stale* (late), not wrong |
| **Usual-traffic answer times** (*added*) | 5 min at 2,000 drivers, 20 rides/s: p50/p95/p99 and share in time per route; offer time from `201` to gateway | Work and hops per request | Same fixed schedule; generator lag measured and reported |
| **Reports a second held** | Ladder 2k, 4k, 6k, 8k drivers (30 s steps), rides 20/s; highest step held; whole ladder reported | Where the latest position lives; whether each report is a full write | Socket pool sized at rate × limit so the generator never caps a build inside its limit; generator lag checked per step |
| **Offer time while reports climb** | Same ladder: p50 and p99 of `201` → offer at gateway, rides where a driver fitted for 2 s | Whether reports and the ride flow share anything | Stand-in answers at once in its own fixed path |
| **Rides a second held** | Ladder 20, 40, 80, 160 rides/s (30 s steps), 2,000 drivers | How fitting drivers are found; what each ride passes through | As above |
| **Rides a second held, hot zone** | As above with half the rides and half the drivers in zone 1 | What rides of one zone contend for | As above |
| **Growth with copies** | The three ladders at 1, 2 and 4 copies: highest step held at each | Whether work divides without collisions; what stays single | Same steps at every count; front door always one copy |
| **Slow payment provider** | Usual traffic; provider 3 s, then every 5th fails, then every 5th charges without answering, then away 30 s: drop-off p99 / share in 200 ms per phase; completed rides not charged 60 s after return | Whether the provider call sits in the request; how many calls wait at once; same-id retries | Phase lengths and the counter are fixed; "away" = port closed |
| **Slow gateway** | Usual traffic; gateway 1.5 s, then every 5th fails, then away 30 s: offer time p50/p99 per phase; rides with a fitting driver still without offer 1 s after return | Whether offers wait in line behind one another | As above |
| **One container stopped** | Per container, fresh start each: killed under usual traffic, down 30 s (front door started at once): share right and in time while down for reports, ride requests, drivers' answers, reads; `healthz` ≤ 90 s and settled ≤ 60 s after (yes/no); worst container named | What each part alone holds; what is buffered; what has a second copy | No average over containers; restart policy set to `no` while down so Docker cannot restart it early |
| **Burst** | 200 rides/s for 20 s, reports unchanged: share refused (`503`) and share late, over the burst and the 60 s after; seconds until a whole second is in time again | Queues and overload handling | Riders retry every 500 ms, the same for all |
| **Cost** | Docker CPU time of all the build's containers over the 5 usual minutes ÷ thousands of rides completed | Hops and stores each report and ride passes through | Throttled containers are flagged; idle cost of a store counts, as it is a design choice |

**Changed or added, and why.** W6 is added: a build with a wrong read model would otherwise go unseen.
Usual-traffic answer times are added so that a design that is slow but correct at the usual rate shows up.
Burst gains "seconds until normal", since GROUND_RULES says sooner is better. A **rules test** (declines,
ignored offers, no-driver zones, moves, going offline, repeats, `409`s) is added so W1–W3 are exercised
where ladders never go; it reports only wrong counts. Recovery times after a stop are recorded but not
ranked (TESTING rule 6). **Not reported as results:** reset times, absolute throughput across machines,
which driver gets a ride, and any step where the generator check failed.
