# Card payments test suite

```
suite/run.sh --dir <build folder> --project <compose project> --port <host port> --out <result.json>
```

The suite brings the build up from nothing, runs every test, writes `<result.json>`, and brings the build
down with its volumes whatever happens (an `EXIT` trap also removes everything with the project's
label). It uses host ports `<port>` (the build's front door), `<port+1>` (the bank stand-in) and
`<port+2>` (a calibration door, before the build starts). It needs Node 24 and Docker, and
uses the images `nginx:1.29-alpine` and `node:24-alpine` for calibration. Next to the result it writes
`<result>.files/`: the generated compose file, and for every test every request with every try
(`records-*.ndjson.gz`), the bank's ledger (`bank-*.json`) and every wrong result in full (`wrong.json`).

Options for trials only: `--only test1,test2` runs only those tests; `--no-calibration true` skips the
generator check; `--budget-min N` changes the 100-minute budget.

## Conditions

`docker compose config` resolves the build's compose file. The suite then writes its own copy where every
service gets 0.5 CPU and 1 GB memory with no swap. The build's own limits, reservations and
`container_name` are removed. Every built part (a service with `build:`, or one running an image built by
the same file) runs as N copies, apart from the service that publishes the port. Other services keep their
own count. `PORT` and `BANK_URL=http://host.docker.internal:<port+1>` are set. A missing
`host.docker.internal` host entry is added, and the result says so. After every start the suite checks
every container with `docker inspect` (NanoCpus, Memory, MemorySwap) and counts running copies:
`conditions.perTest`.

## The data and the load

There are 20,000 traffic cards with limits of 200, 500, 1,000 or 2,500 (cents ×100), 400 cards for the
misuse stream, and 200 shops plus one busy shop. All ids, amounts, shops and orders come from seed
20261129. Payment *k* goes to card `perm[k mod 20000]`, so a card is used again only after 20,000 other
payments. The traffic is open loop: every payment and every lookup has a planned time and goes out at
that time. If an earlier change on the same card has no answer yet, the payment is not sent (status `B`).
It then counts as not in time, and no decision is ever judged on a card whose earlier changes are still
open.

Of approved payments, 8 in 10 are taken and 1 in 10 undone, 1 to 2.5 s after their planned time. Also,
2% of payments are sent again 3 to 8 s later. Lookups: 6 in 10 cards (half random, half recently paid), 3
in 10 payments from the last 30 s (1 in 100 never sent), 1 in 10 shops. Every 5 s a misuse chain sends 9
chained payments on a fresh card, which must give 5 approved, 3 velocity (blocking it) and 1 blocked,
and must tell the bank once. Each try times out after 2 s. A request with no success answer (time-out,
`503`, error) is tried again, 0.25 to 2 s apart, until it has one. When traffic ends, every open request
is retried for up to 90 s.

## The tests (each from a fresh `down -v` / `up`, loaded with the same cards)

| Test | Copies | What it does |
|---|---|---|
| functional | 2 | 75 s of usual traffic (100 payments/s, 1,000 lookups/s), plus scenarios. Sequential rules: velocity, rule order, the 60 s window edge on `at`, undone payments still counting. Money: exact limit, insufficient funds, undo/take/409 rules. 60 same-instant groups of 20 equal payments, some sent twice. 100 undo-and-take crossings. Crossing repeats of payments, undos and takes. Unknown card, payment and shop. |
| usual | 2 | 30 s warm-up, then 5 min of usual traffic: decision time, and CPU seconds of every container (Docker API) per 1,000 decisions. |
| ladder | 2 | 100, 200, 400, 800 and 1,600 payments/s, 30 s each, with 1,000 lookups/s. |
| ladder-busy-shop | 2 | The same, with half the payments at one shop whose totals are read 10 times a second. |
| lookups-ladder | 2 | 100 payments/s, with 1,000, 2,000, 4,000 and 8,000 lookups/s. |
| burst | 2 | 30 s usual traffic, 20 s at 1,000 payments/s (lookups unchanged), then 60 s usual traffic. |
| slow-bank | 2 | Usual traffic with the busy shop. The bank answers normally, then after 3 s, then fails every 5th call, then pays without answering every 5th call (45 s each), then is away for 30 s, then answers at once for 60 s. |
| stops | 2 | Usual traffic. Every container except the front door, in order of service and copy, is killed (`docker kill`, its restart policy suspended), kept down 30 s and started again. The suite waits for `/healthz`, then watches 70 s more. After each restart, payments from the 20 s before the kill are sent again. |
| growth-1-copies, growth-4-copies (+ `-busy-shop`) | 1, 4 | The two payment ladders at 1 and 4 copies (2 copies is `ladder`). |

A ladder stops after a step where under 80% of decisions were in time. The steps above are reported
`notRun` and never count as held. If time runs short, the remaining tests are skipped and named in
`problems`. The run starts with calibration: the top step of each ladder is sent for 10 s to an nginx
door and to a Node door. Each door only passes requests on, has 0.5 core and sits in front of an
unlimited backend. nginx is also tried at 2,000 and 4,000 lookups/s.
The highest lookups step it carries is `generatorCheck.passThroughLookupsCeiling`. Lookups-ladder steps
above that ceiling are reported under `notResults` (TESTING rule 9).

## How a test ends

Traffic stops. Open requests are retried until answered (at most 90 s). The suite waits until every
accepted take and every block has a `201` at the bank, or its limit plus 60 s has passed. Once the
allowed lag has passed after the last change, it reads every card, every shop and a fixed share of
payments. It reads again what does not fit, every 2 s, until 60 s after that. Then the checker runs.

## How the checker decides (wrong results)

- A request takes effect at some moment between its first try and its first success answer. A request
  with no success answer may or may not have taken effect, at any later moment. Every try's time and
  outcome is kept, so both readings are judged (LESSONS 1).
- **Decisions (W1, W2)**: for each card, a search over every order the timing allows. It follows the
  build's own answers: after a wrong answer, the next decisions are judged from the state the build
  claimed, so one fault counts once. Same-instant groups count once per group whose answers fit no order.
- **Reads (W9)**: a read is right if it matches the state at some moment from (sent − allowed lag) to
  (answered). Lags are 2 s for cards and payments and 5 s for shops. A read that matches only an older
  state is **stale**: late, not wrong. A read that no history explains is wrong.
- **Bank (W6, W7)**: from the stand-in's ledger. A call answered 201, or done without an answer, has
  been executed. Two executed ids for one payment or card, an accepted take with no `201` by its limit
  plus 60 s, a payout for a payment never taken, and `paid` shown before the `201` are all wrong.
- **After traffic (W5, W8)**: the last final read of every item must fit the final state the answers add
  up to. In the stops test, such misfits, and repeats answered differently across a restart, count as
  W8 (lost).
- Every wrong result is counted in the phase where its request was sent, or under "after the last step"
  (LESSONS 5). The total equals the sum.

## Reading the result

- `results`: the reported numbers, each with `movedBy`. `wrongResults.counts` holds W1–W9, each with
  `byTest`. `decisionsPerSecondHeld`, `busyShop` and `growthWithCopies` are the highest ladder step held
  from the bottom, with the whole ladder. Each step gives rate asked, rate achieved, error share,
  p50/p95/p99, in-time share, wrong count, `held` and `notHeldBecause`. Also here: `decisionTimeUsual`,
  `decisionsWhileLookupsClimb`, `slowBank`, `oneContainerStopped` (per container, worst named, no
  average), `burst` and `cost`.
- A step is **held** when it has no wrong result and, for each of decisions (100 ms), takes and undos
  (200 ms) and lookups (200 ms and fresh), at least 99 in 100 come in time. `held: null` means "not
  judged": the generator or the bank was the limit in that phase (see each phase's `generator`).
- Percentiles count requests never answered as infinite. `null` means beyond the 2 s time-out.
- `tests.<name>`: everything per test. That includes `startup` (seconds to a known state), `phases`,
  `wrong` (by category, by phase, examples), `payouts`, `blocks`, `final` (items checked after traffic),
  `cardsNotJudged` (histories too tangled to search, never counted wrong) and `problems`.
- `notResults`: things measured but not defended as results, each with its reason.
- `generatorCheck`: the calibration, and the rule applied in every phase.
- `conditions`, `startedAt`, `finishedAt`, `problems`.
- A difference between two builds counts only if it is larger than the difference between a build's own
  two runs (TESTING rule 11). Rates are not absolute figures.
