# Ride dispatch: results

Tested 2026-11-29. Two builds of the same brief, each made by fresh builders from one architect's
design, each tested twice by the hidden test suite ([what it measures](METRICS.md)).

- **Munkee build:** built from the Munkee diagram, its text version and the generated guardrails
  ([design](../designs/ride-dispatch/munkee/)).
- **Mermaid build:** built from the other architect's Mermaid drawing and free notes
  ([design](../designs/ride-dispatch/mermaid/)).

This is one build per design. A difference below is a fact about these two builds. Whether it
would repeat with other builders is not known.

## Conditions

- Every container held to half a processor core and 1 GB. One front door and one database in both
  builds. Each service of the build's own code ran as 2 copies, and as 1 and 4 copies in the
  growth tests.
- Usual traffic: 2,000 drivers each reporting once a second, and 20 ride requests a second.
- Runs took turns on one 12-core machine. No agent was working during any of the four runs.
- Result files: [results/](results/). The recorded events (530 MB) are in
  `/home/ash/github/munkee-pilot-lanes/ride-dispatch/results/`.

## Numbers

Where two figures are shown, they are pass 1 and pass 2.

| Measure | Mermaid build | Munkee build |
| --- | --- | --- |
| Rule checks passed | 31 of 31 | 31 of 31 |
| Usual traffic answered in time | 100% (99.95% or more in pass 2) | 100% |
| Position reports a second held, 2 copies | 8,000, the top step | 2,000 / 4,000; collapsed at 6,000 |
| Ride requests a second held, 2 copies | 80 | 40 |
| Same with every ride in one zone | 80 | none: fails the first step, 20 |
| Ride requests held with 1 / 2 / 4 copies | 80 / 80 / 40 | 40 / 40 / 20 |
| Processor seconds per 1,000 rides | 32.7 / 32.8 | 46.9 / 46.3 |
| Position reports in time during a burst of ride requests | 100% | 26% / 34% |
| Ride requests in time during the burst | 17% | 2% |
| Median time from drop-off to charge | 108 / 61 ms | 29 ms |
| Median time to offer again after the driver gateway fails | 100 ms | 597 ms |
| Position reports late or failed while one copy of their service is down | 2% to 3% | 0.02% or less |
| Ride requests late or failed while one copy of their service is down | 0.3% to 1.6% | 0.15% or less |
| Rides not charged 60 s after payments came back | 0 | 0 |
| Wrong results flagged | 0 | 6 / 21, none confirmed (see below) |

Both builds refused about 77% of ride requests during the burst, and neither was back to normal
60 s after it. Both stop taking ride requests while the one database is down.

## Why each number differs

**Position reports held: the front door.** The Munkee design names Envoy
(`design.md`: "Gateway product: Envoy"). The Mermaid design names HAProxy. At usual traffic Envoy
used 86 processor seconds in 300, which is 57% of its half core. HAProxy used 46. At that rate
Envoy runs out near 3,750 requests a second. Munkee's list of gateway products is Envoy, Kong, NGINX, Traefik and
Amazon API Gateway, so HAProxy could not be chosen there.

**Cost.** Of the 14 extra processor seconds per 1,000 rides, about 7 are the front door, about 5
the database and about 2 the position path.

**Ride requests held: database work per ride.** Both builds have one database on half a core, and
that is the limit in both. The Munkee build's database used 68 processor seconds at usual traffic
against 37.

- The Munkee build runs each step of a ride as several statements sent from Node inside a
  transaction, about 40 statements per ride. It also wakes every Dispatcher copy with a database
  notice after each change. The design text asked for one transaction per request, the notices and
  a 200 ms matcher; the builder chose to send the statements from Node.
- The Mermaid build makes one call to a stored database step per ride step, about 8 calls per
  ride. Its architect's notes asked for exactly that (`parts.md`).

**More copies made both builds worse.** Each extra copy adds database connections and polling,
and no database capacity. Both builds reach 80 connections at 4 copies. That the halving comes
from this is inferred: the results hold no database figures at 4 copies.

**Every ride in one zone: a fault in the Munkee build's matcher.** Before matching a zone, the
matcher takes one place for an outgoing offer per driver seen in that zone
(`src/dispatcher/matcher.ts`, `tryAcquireUpTo(seen.length)`). The busy zone has about 1,000
drivers, so it takes all 500 places a copy has. Rides in the other zones then get none and wait,
some for 8 seconds or more. Rides in the busy zone itself were offered in time. This was the
builder's choice. The Mermaid build never takes more than 32 places for one zone, which its
architect's notes set.

**Burst: where requests are refused.** In the Munkee build, position reports and ride requests
share one Envoy worker with no cap of its own (its limits are set to 10,000). Every excess ride
request is passed on to the Ride API, which refuses it. The guardrails put refusal in the
services. In the Mermaid build, HAProxy gives each of the two lanes its own cap and refuses the
excess itself, as the architect's notes asked, so reports are not affected.

**Charge after drop-off.** The Munkee build wakes the charger with a database notice as the
drop-off commits (in the design). The Mermaid build polls every 200 ms (in its notes).

**Offering again after a gateway failure.** The Munkee build's builder chose a 500 ms pause. The
Mermaid build offers again on its next 100 ms pass. Both are inside the 1 second limit.

**One copy killed.** The test kills the container outright. Envoy, as the Munkee builder set it
up, drops a copy after 2 failed connections and sends a request that never reached a copy to
another one. The builder's plan ties this to two guardrails (`gateway-resends-only-safe-requests`,
`gateway-stops-sending-first`). HAProxy, as set up in the Mermaid build, finds a dead copy by a
check every second and needs 2 misses, so for about 1.4 seconds requests wait 200 ms and are sent
again, which makes them late.

**Position store down.** The Munkee build has one position store. With it down, reports are held
in memory and still answered, zone reads fail, and no offer is made for the 30 seconds. The
Mermaid build has two stores with the same content, and losing either changed nothing measured.

## The flagged wrong results

All 27 are from the Munkee build. All were stamped after the last step of a ladder test, while the
build was still choked. In the pass that was traced, it answered nothing in time from the 6,000
step until about 70 seconds after the position report ladder ended.

- **22 are mistakes of the test suite's checker.** When a request is sent several times and the
  early tries time out, the checker reads only the last answer. A try that timed out but was
  carried out is taken as not done. A drop-off that timed out is never taken as possibly done.
  The check of a ride's driver zone also applies a 10 second age limit that `ROUTES.md` does not
  state.
- **5 cannot be decided** ("driver had no report under 10 s old"). Either reports reached the
  build more than 2 seconds after they were sent, which the checker does not allow for, or the
  matcher offered from a picture more than 2 seconds old, which would be a real fault under
  overload. The recorded events cannot tell the two apart.

The Mermaid build never choked in these tests, so its handling was never tried the same way.

## What the test suite needs before it is used again

1. The checker must treat any try that timed out as possibly carried out, for every kind of
   request (`suite/lib/analyze.mjs`).
2. `ROUTES.md` must say whether a report's 10 seconds count from when it was sent or received.
3. The position report log must be written to the event file, so cases like the 5 above can be
   decided.
4. When the Munkee build collapsed at 6,000 reports a second, the whole machine ran out of
   processor time, so the test did not judge that step or the next. The steps are recorded as
   not judged.
