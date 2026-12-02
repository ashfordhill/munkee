# Probe: how much write traffic one PostgreSQL primary carries (card payments)

Measured 2026-12-01, 14:47–15:12, by a measuring agent, before the Munkee 2.0 build's hidden-test
runs. The prediction below is written down ahead of those runs. The tool is
`munkee-setup/probe/probe.mjs`; the workloads and every run's raw figures are in
`munkee-pilot-lanes/card-payments/probe/`.

## Conditions

- Each Ledger ran in `postgres:17-alpine` with `--cpus 0.5 --memory 1g --cpuset-cpus 0-7`, with
  fsync and synchronous_commit on and the design's own settings.
- The driver ran on cores 8–11, under the measuring lock, and never beside a test-suite run.
- Load came from the brief:
  - 20,000 cards and 200 shops;
  - a take (80%) or an undo (10%) 1 to 2.5 s after each payment, and a bank that answers at once;
  - steps of 100, 200, 400, 800 and 1,600 decisions a second, 20 s each.
- Each design's batching came from its code (first build) or its design notes (Munkee 2.0).
- A step is held when 99% of decisions finish within 100 ms and 99% of takes and undos within
  200 ms. A refused request counts as late.
- The Munkee 2.0 builder was load-testing its own stack at the same time. Three runs of each.

## Calibration: the probe predicts the first build to within one ladder step

| Copies of own parts | Probe | Hidden test |
| --- | --- | --- |
| 2 | 400 / 400 / 800 | 400 / 800 / 800 |
| 1 | 800 | 400 / 800 / 400 |
| 4 | 400 | 400 / 400 / 400 |

- **At 800 a second on 2 copies, both sit on the 99% line:**
  - decisions in time: probe 96.1–99.2%, hidden test 97.5–99.5%;
  - p99: probe 91–190 ms, hidden test 84–172 ms.
- **Where it misses:** at 1,600 a second the probe still had 92.6–98.0% in time, while the hidden test collapsed to 10–13%. The probe judges the step "not held" correctly but can't show how deep the failure goes. It leaves out:
  - callers resending;
  - the replica;
  - the apps;
  - the front door.

## What sets the ceiling: the flush to disk on commit, not the processor

- Each flush takes 9–10 ms on this disk, and one primary flushes one at a time: about 85–117 a second at every rate.
- A decision waits 2 to 3 flushes whatever the load. Throughput rises only by fitting more commits into each flush.
- In busy database connections:
  - 63–96% of the time went to waiting on a WAL flush (another connection's or its own);
  - processor use took 1–18%;
  - locks took under 0.3%.
- At 800 a second the Ledger uses only 0.30–0.33 of its half core.
- The processor joins in only:
  - at 1,600 a second on 2 copies;
  - at 800 a second on 4 copies, where more copies mean more, smaller transactions.

## The Munkee 2.0 architect's reckoning against the measurement

| | Architect assumed | Measured |
| --- | --- | --- |
| Processor per decision (decide_batch alone) | 0.3 ms | 0.66 ms at 100/s, 0.38 at 400/s, 0.15 at 1,600/s |
| Whole write path per decision | about 0.54 ms | 1.0–1.1 ms at 100/s, 0.40 at 800/s |
| A 1,000/s burst | the whole half core | about 0.36 of a core |
| Batches in a burst | up to 32 | 4 to 9 |
| What limits | the processor | the flush on commit; more copies lower the ceiling |

## Prediction for the Munkee 2.0 build (written before its hidden-test runs)

| Prediction | Detail |
| --- | --- |
| Payments a second held at 2 copies | 800 most likely, 400 in some runs; 1,600 not held |
| Growth at 1 / 2 / 4 copies | 800 / 800 / 400 |
| Decision p99 at 800/s | 55–90 ms end to end (46–65 ms in the Ledger) |
| Against the first build | no higher step, but more room at 800 a second |
| At 1,600/s | undos (one per call) fall behind first |

## Checked against the hidden test (Munkee 2.0 build, three runs, 2026-12-01 evening)

| Prediction | Hidden test | Held? |
| --- | --- | --- |
| 800 at 2 copies; 1,600 not held | 800 / 800 / 800; 1,600 at 29–31% in time | yes |
| 800 at 1 copy | 200 / 800 / 800 (busy shop 800 ×3) | yes, two runs of three |
| 400 at 4 copies | 800 / 800 / 800 (busy shop 400 / 800 / 800) | no: one step low |
| Decision p99 at 800/s 55–90 ms end to end | p99 at usual traffic 23–29 ms; the 800 step held | not compared step by step |

The probe got the ceiling right. At 4 copies it put the processor limit one step too low.

## The same design split over three primaries (cards hashed by id, 2 copies)

| Step | In time | p99 | Processor per primary |
| --- | --- | --- | --- |
| 400 | 99.3% | 74 ms | 0.12 |
| 800 | 100% | 72 ms | 0.18 |
| 1,600 | 99.4% | 67 ms | 0.26 |
| 3,200 | 99.3% | 48 ms | 0.37 |

Every step held up to 3,200 a second, because the disk serves three flush streams side by side.
The split costs:
- two more containers;
- a shop-totals read that needs every store;
- a way to find a payment's store, since takes and undos carry only a payment id.

## How an architect runs it

1. Put the store's tables and functions in one SQL file, as the design gives them.
2. Write a workload module:
   - one kind per database call;
   - rates from the brief (usual traffic, then up to 10× for a burst);
   - batch size, calls in flight, refusal wait and copies from the design.
3. Run `taskset -c 8-11 node probe.mjs --sql s.sql --workload w.mjs --param copies=2 --pg "<settings>" --fsync-test --out a.json` three times, under the measuring lock.
4. Read the result. The ceiling is the highest step with 99% in time in all three runs. If the waits are mostly flushes, batch more or split; if the container is throttled, the processor is the limit.
5. Repeat at 1 and 4 copies, and with `--shards 3` to see what a split buys.
