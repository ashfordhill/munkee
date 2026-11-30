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

## Version Z

A third build from the brief alone (no architect, no design) is queued; its results will be added
here.
