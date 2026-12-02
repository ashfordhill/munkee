# Card payments: results

Two blind architects (Fable) designed the same card payments service: one in Munkee, with its
notes and questions, and one in Mermaid with free notes. Neither asked the owner anything. A fresh
Opus planner and five fresh Opus builders turned each design into a build. A hidden test suite,
written by an agent that never saw a build, measured each build three times, taking turns
(Munkee, Mermaid; Mermaid, Munkee; Munkee, Mermaid), on 2026-11-30. No agent was working during
any measured run.

The reading rules were written down before measuring ([ANALYSIS.md](ANALYSIS.md)), and so was
what the two designs predict ([PREDICTIONS.md](PREDICTIONS.md); there A is Munkee, B is Mermaid).
Only strong, repeated differences count as findings.

## Conditions

Every container had half a core and 1 GB. The test suite set the copies of each built part (1, 2
or 4; 2 unless a test says otherwise). Both builds use HAProxy 3.0 as the front door and
PostgreSQL 17 with `fsync` and `synchronous_commit` on, so no product and no durability setting
differs between them.

| Cores given | 1 copy | 2 copies | 4 copies |
| --- | --- | --- | --- |
| Munkee build (door, 3 own parts, primary and replica) | 3 | 4.5 | 7.5 |
| Mermaid build (door, 3 own parts, three ledgers) | 3.5 | 5 | 8 |

**The ladder is steady.** The test suite's own throwaway build, run twice on the idle machine
before the builds, gave ladders that agree to within one step everywhere, so ladder readings are
used. (In the trials on a busy machine they had not.)

## Numbers

Runs 1 / 2 / 3. A ladder figure is the highest step held from the bottom; the steps are 100, 200,
400, 800 and 1,600 payments a second.

| Measure | Munkee build | Mermaid build | Strong? |
| --- | --- | --- | --- |
| Confirmed wrong results | 0 (8 flagged, none confirmed: see below) | 0 | no |
| Payments a second held | 400 / 800 / 800 | 1,600 / 1,600 / 1,600 (the top step) | **yes** |
| Busy shop: payments a second held | 800 / 800 / 800 | 1,600 / 1,600 / 1,600 | **yes** |
| Held at 1 / 2 / 4 copies (majority) | 400 / 800 / 400 | 800 / 1,600 / 1,600 | **yes** |
| Busy shop at 1 / 2 / 4 copies (majority) | 800 / 800 / 400 | 800 / 1,600 / 1,600 | **yes** |
| A database stopped: decisions answered | 0.4% / 0.5% / 0.5% | 67% (each of three) | **yes** |
| A database stopped: lookups answered | 99.7% / 99.7% / 100% | 62–63% | **yes**, the other way |
| Decision time at usual traffic, middle | 16.0 / 16.1 / 16.0 ms | 10.5 / 10.6 / 10.6 ms | passes the bar; immaterial |
| Decision time, 99th in 100 | 39 / 43 / 41 ms | 31 / 31 / 31 ms | no (1.3×) |
| Burst: decisions late | 0.9% / 8.0% / 2.9% | 0.4% / 0.8% / 0.4% | passes the bar; small |
| Decisions while lookups climb to 4,000 a second | flat | flat | no |
| Slow, failing or absent bank: effect on decisions | none | none | no |
| Payments still unpaid 60 s after the bank returned | 0 | 0 | no |
| Processor seconds per 1,000 decisions | 7.9 / 8.0 / 8.2 | 5.9 / 6.0 / 6.2 | no (1.3×) |

At 4 copies the Munkee build collapsed in the growth ladders: 4,216 requests in run 2, and 11,816
and 7,985 in run 3, were still without an answer 90 s after traffic stopped.

## Why each strong difference happened

**Payments held, busy shop, growth with copies: design shape.** The Munkee design sends every
decision, take, payout record and shop-total fold through one PostgreSQL primary
(`design/design.md`: "One transaction for each change, in one primary"); its replica takes reads
only. The Mermaid design splits cards across three PostgreSQL ledgers by a hash of the card
(`design/numbers.md`). The processor figures at usual traffic show where the ceiling is: Munkee's
primary used 48 processor seconds in 300 (a third of its half core) at 100 decisions a second,
while each Mermaid ledger used 22. More copies of the Munkee build's own parts add connections
to the one primary and no capacity, so 4 copies held less than 2, as both builds did in ride
dispatch. Not a tool choice: both builds use the same database and front door.

Why the Munkee architect chose one primary: it sized for the brief's stated load ("sized for 1,000
decisions … a second for 20 s", `decisions.md`), and it named the risk itself ("the first to check
is how many decisions a second the primary carries on half a core") but left it to be measured.
The Mermaid architect reckoned for the ground rules' 16 containers and used them in full. Nothing
in Munkee asked about growth: its guardrails and questions concern correctness, and a database
tile's one scaling setting, Read replicas, spreads reads only. See the growth-ceiling idea in
`docs/follow-ups.md`.

**A database stopped: design shape, both ways.** With its one primary down the Munkee build
refuses every change, but its replica keeps lookups going. With one of three ledgers down the
Mermaid build keeps two thirds of cards working, but a shop's totals need all three ledgers, so
its lookups drop to 62%. Neither design fails over. Exactly as predicted.

**Burst: the same ceiling.** The burst is 1,000 payments a second. The Munkee build holds 400 to
800, the Mermaid build at least 1,600. The shares are small in both.

**Decision time (middle): not traced.** Both designs batch up to 64 decisions per database call.
The 5 ms difference is far inside the 100 ms limit; its cause is not chased, as the reading rules
say for differences that do not matter.

## Predictions against results

8 of 11 calls held, including every strong call about scale and stops.

| Prediction (from the designs alone) | Result |
| --- | --- |
| Mermaid ahead on payments held, busy shop, growth (strong) | held |
| Mermaid ahead in the burst (strong) | held, though both coped |
| Stops split: Mermaid keeps decisions, Munkee keeps lookups | held, both ways |
| Mermaid ahead as lookups climb from 4,000 a second | failed: both flat to 4,000; 8,000 was beyond what a pass-through door carries, so not judged |
| Munkee ahead on reads no history explains (W9) | failed: no confirmed faults in either |
| Munkee slightly faster per decision | failed: Mermaid 1.5× faster in the middle |
| W1 to W8: no difference; slow bank: none; cost slightly Mermaid | held |

## The flagged wrong results

The checker flagged 8 results in the Munkee build (runs 2 and 3) and none in the Mermaid build.
None is a fault of the build. Each was re-checked on the saved records
([results/recheck.mjs](results/recheck.mjs), [results/gap.mjs](results/gap.mjs), run against a
copy of the test suite's checker).

- **7 shop reads "fit no moment of its history" (W9), all while `bank-worker-1` was down.** The
  bank answered `201` to a payout sent by the copy that was then killed before it recorded the
  answer. When its 15 s claim ran out, the other copy sent the payout again under the same
  `payoutId`; the bank answered `201` again and paid once. In run 2 the payout of 13,199 was
  answered at 15:42:13.4 and again at 15:42:28.3; the shop's `paid` lacked it in between. So
  `paid` was late for that one payout, during a stop, which the ground rules allow. The checker
  calls it wrong because a sum that misses one older payout but holds later ones is no single
  moment's state. Final totals were right. It depends on a kill landing between a `201` and its
  recording, which is chance: run 1 had none, and the Mermaid build had the same kind of resend
  in its run 1 with no read catching it.
- **1 shop total after traffic (W5), in run 3's 4-copy busy-shop ladder.** The final read of the
  shop was taken at 17:16:48.6; the bank paid the missing 14,129 at 17:16:52.1, after it. The
  read was right when it was taken; the checker compared it with the bank's ledger taken later.

## What the test suite needs before it is used again

1. A sum read during a stop may miss items that are owed but not yet recorded: judge each item's
   lateness, not the sum against single moments, while a container is down.
2. Judge a final read against the bank's ledger at the time of that read, not at the end.
3. The ladder tops out: the Mermaid build held the top step every time, so its real ceiling is
   unknown. Add steps above 1,600 if the generator can send them.
4. The stop test keeps a container down 30 s, about as long as automatic failover takes to act, so
   it cannot tell a design that fails over from one that does not. Keep one container down longer
   in a future pilot if failover is to be measured.

## Cost

About $181 of agent use: architects $9 (Mermaid) and $25 (Munkee), builds $58 and $70, test suite
$17, predictions $2. Measuring cost no tokens.

## Version Z: the brief alone

A third build, with no architect and no diagram: a fresh Opus planner decided the architecture
from the brief ([its plan](../designs/card-payments/brief/PLAN.md)), and five fresh Opus builders
built it (35 decisions logged). Measured three times on the evening of 2026-11-30, after the
throwaway build had shown the machine measured as in the morning.

**Its design.** One Redis ("core") takes every write: each change is one script inside Redis, and
Redis flushes it to disk before answering. Two more Redis containers copy core and serve every
lookup. Owed bank work is a stream in core that "couriers" drain. HAProxy is the front door. It is
the Munkee design's shape (one store for every write, copies for reads) on another tool.

| Measure (runs 1 / 2 / 3) | Version Z | For comparison |
| --- | --- | --- |
| Payments a second held | 1,600 / 400 / 1,600 | Mermaid 1,600; Munkee 400–800 |
| Busy shop | 1,600 / 400 / 1,600 | Mermaid 1,600; Munkee 800 |
| Held at 1 / 2 / 4 copies | 800, 1,600, 1,600 / 400, 400, 100 / 1,600, 1,600, 1,600 | Mermaid 800 / 1,600 / 1,600 |
| The one store stopped: decisions answered | 0.4% | Munkee 0.5%; Mermaid 67% |
| The one store stopped: lookups answered | 99.9% | Munkee 99.7%; Mermaid 62% |
| Decision time, middle | 29.3 / 29.4 / 29.2 ms | Mermaid 10.6; Munkee 16 |
| Burst: decisions late | 0 | Mermaid 0.4–0.8%; Munkee 0.9–8% |
| Lookups fresh while the bank takes 3 s to answer | 94.5% / 94.5% / 94.2% | Mermaid 100%; Munkee 99.9% |
| Processor seconds per 1,000 decisions | 4.9 / 4.9 / 4.9 | Mermaid 6.0; Munkee 8.0 |
| Confirmed wrong values | 0 | 0 and 0 |

**Run 2 was disturbed.** In it the 800 step failed while the 1,600 step held, twice, and the
4-copy ladder failed at 200. During that hour the coordinator copied repositories, rendered a
diagram and ran scripts on the machine, and the owner was using it; at 4 copies the build and the
load generator together need nearly all 12 cores. By the reading rules the majority of runs
stands, and a fourth run is queued for a quiet hour. The earlier six runs had nothing else going.

**Why it is this fast: the tool.** At usual traffic core used 12 processor seconds in 300, which
is 8% of its half core; the Munkee build's PostgreSQL primary used 48. Same shape, a store that
costs a quarter as much per write. Its real ceiling is unknown: the ladder ends at 1,600.

**Why its decisions take 29 ms: probably the flush.** Redis answers a change only after flushing
that turn's changes to disk. Not traced further: it is inside the 100 ms limit.

**The one real fault: totals 33 seconds late.** The checker flagged about 2,500 shop reads in every
run, all in the slow-bank test. They are one fault, and a lateness, not a wrong value: the
couriers give up on a bank call after 3 s, the bank was answering in 3 s, so most calls were
given up and sent again, and a shop's `paid` fell a median 33 s behind against a limit of 5 s.
Nothing was paid twice and every total was right in the end. The plan's own decision
(`brief-decisions.md`: "3 s per call") set it. The Munkee design waits 5 s for the bank, an answer
to Munkee's question about calls to an outside party; the Mermaid design waits 10 s.

**Against the Mermaid build.** Mermaid broke no limit, keeps two thirds of decisions when a store
stops, and decides faster. Version Z keeps lookups through a stop, had no late decision in the
burst, and costs less. On speed the ladder cannot rank them. Mermaid is ahead, by less than an
architect's worth.

**Against the Munkee build.** One step or more ahead on every ladder in two runs of three, with
the same shape. The difference is the store's cost per write, a tool choice.

## Munkee 2.0 (measured 2026-12-01)

The Munkee lane again, with Munkee 2.0: a blind Fable architect (37 questions, all answered; no
question to the owner), a fresh Opus planner and five fresh Opus builders (38 decisions). Measured
three times on a quiet machine, 15:30 to 19:30.

| Measure (runs 1 / 2 / 3) | Munkee 2.0 | First Munkee build |
| --- | --- | --- |
| Payments a second held | 800 / 800 / 800 | 400 / 800 / 800 |
| Busy shop | 800 / 800 / 800 | 800 / 800 / 800 |
| Held at 1 / 2 / 4 copies | 200, 800, 800 / 800, 800, 800 / 800, 800, 800 | 400 / 800 / 400 (majority) |
| Database stopped: decisions answered | 0.6% / 0.5% / 0.4% | 0.4–0.5% |
| Database stopped: lookups answered | 4.1% / 4.2% / 4.0% | 99.7–100% |
| Decision time, middle / 99th in 100 | 12.2 / 12.1 / 12.0 ms; 29 / 24 / 23 ms | 16 ms; 39–43 ms |
| Burst: decisions late | 0.6% / 0.6% / 0.6% | 0.9–8% |
| Processor seconds per 1,000 decisions | 7.0 / 7.1 / 7.0 | 7.9–8.2 |
| Flagged wrong results | 0 / 6 / 0 | 0 / 4 / 4 |

At 4 copies, runs 1 and 2 left 13,202 and 13,618 requests unanswered 90 s after traffic stopped.

**Same ceiling, same shape.** The architect saw the new growth-ceiling mark on its Ledger and
answered `write-growth` with "One primary is enough", on an estimate of 0.3 ms of processor per
decision. The probe ([PROBE.md](PROBE.md)) measured the limit as the flush to disk on each commit
(9 to 10 ms, one at a time) and predicted 800 before these runs.

**Faster and steadier, not higher.** More calls in flight put more commits into each flush, so
decisions are faster and the burst is late less often. It held 800 in every run where the first
build swung between 400 and 800. This is a strong difference on the 99th decision time (no overlap,
1.7×), immaterial against the 100 ms limit.

**Lookups during a database stop: worse, on purpose.** Its Lookups serve from the standby only
while they can prove it is at most 1.2 s behind, and the proof needs the primary. With the primary
stopped they refuse after 1.2 s, so 4% of lookups were answered against the first build's 99.7%.
The brief allowed lookups 2 s old; the architect chose a stricter reading
(`design-notes.md`: "nothing can prove the standby holds the last acknowledged write").

**The 6 flagged reads** were all in the stop test while `bank-worker-1` was down, the same kind
as the first build's 7: a shop total that misses one payout recorded late during a stop.
