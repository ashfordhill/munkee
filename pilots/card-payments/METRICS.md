# What the suite reports (for the owner to approve)

Every test starts from a build brought up afresh (`down -v`, `up`), loaded through its routes with the
same 20,400 cards (20,000 for traffic, 400 for the misuse stream; the functional test creates 400 more), and runs the same requests, drawn once
from seed 20261129. Load is open-loop: each request goes out at its planned time whether or not earlier
ones were answered. Every container runs at 0.5 core and 1 GB; built parts at 2 copies (1, 2, 4 in growth).

| # | Number | How it is measured (one line) | What in a build moves it | What else could move it, and how the suite stops that |
|---|---|---|---|---|
| W1 | Wrong decisions | Each payment answer against the rules applied to that card's history as the build answered it; crossing requests may take any order | Where a card's state lives; whether one card's requests are handled in order across copies | Our own timing: a payment on a card is sent only after every earlier change on it is answered (else it is skipped and counted late); unanswered tries count as "maybe happened" both ways |
| W2 | Same-instant groups that fit no order | 20 equal payments on one fresh card sent in one instant; the multiset of answers must be the one every order gives (5/3/rest blocked, or n approved/rest insufficient) | How changes to one card are guarded | Nothing else: the right multiset does not depend on order or timing |
| W3 | Repeats answered differently or counted twice | Same request sent again later, and twice at the same instant; answers compared; effect checked in card, shop and bank totals | How repeats are recognised | Nothing: the plan of repeats is fixed |
| W4 | Payments both undone and taken | Undo and take sent at the same instant on 100 approved payments; then payment state, card and bank | How two changes to one payment are guarded | Nothing |
| W5 | Totals that do not add up | After traffic stops: every touched card's `available`, every shop's `approved` and `paid`, against the answers and the bank's ledger | Totals kept beside records; lost updates | Read lag: read after the allowed lag, re-read until it matches or 60 s past the lag (rule 3) |
| W6 | Payout faults | Bank ledger: two executed `payoutId`s for one payment; an accepted take with no `201` 60 s past its limit; a payout for a payment not taken; a read showing `paid` before the bank's `201` | How the state change and the bank call are tied | Bank timing is fixed per phase; "every fifth call" is counted, not random |
| W7 | Block faults | Bank ledger against the build's own third `velocity` decline: told twice, never, or for a card it never blocked | Doing a thing once | A misuse stream (one fresh card every 5 s, 9 chained payments) runs in every test, fixed |
| W8 | Accepted changes lost after a stop | After each restart: earlier payments re-sent must answer as before; reads after the 60 s allowance and final totals must contain every accepted change | Whether a request is stored safely before it is answered | Reads inside the allowance are not judged; a change whose request got no answer may be absent |
| W9 | Reads that no history explains (added) | Each lookup must match a state the record could have had; a value it never could have had is wrong, an old one is only late | Read models, caches, totals kept apart | Lag window taken in the reading most kind to the build (below) |
| S1 | Decisions a second held | Ladder 100, 200, 400, 800, 1,600 payments/s, 30 s each, 1,000 lookups/s: highest step held from the bottom | How a card's state is reached (shared lock vs divided by card) | Generator/bank checked every step (step "not judged" if they lag); whole ladder reported |
| S2 | Decision time, usual traffic | 5 min at 100 payments/s + 1,000 lookups/s after 30 s warm-up: 50th and 99th percentile | Hops and stores before a decision | Same requests and connections for all; generator send lag reported |
| S3 | Decision time while lookups climb | Payments at 100/s; lookups 1,000, 2,000, 4,000, 8,000/s, 30 s each: decision p50/p99 at each step | Whether looking and deciding share anything | As S1; steps above what a pass-through nginx door (0.5 core) carries, measured at the start of each run, go to `notResults` (TESTING rule 9) |
| S4 | Busy shop: decisions a second held | S1 ladder with half the payments at one shop, its totals read 10/s; a step needs its totals at most 5 s behind | What every payment at one shop contends for | As S1 |
| S5 | Growth with copies | S1 and S4 ladders at 1, 2 (= S1, S4) and 4 copies: highest step held at each | Whether copies divide cards or contend; what stays single | Build at 4 copies is at most 8 cores; generator and bank checked |
| S6 | Slow bank | Usual traffic, busy shop; bank slow 3 s, then fails every 5th, then pays without answering every 5th, 45 s each, then away 30 s: decision p50/p99 per phase; takes still unpaid 60 s after its return | Whether the bank call sits inside a request or holds what a decision needs | Phases fixed; "every 5th" is a counter |
| S7 | One container stopped | Usual traffic at 2 copies; each container but the front door in turn killed and kept down 30 s: share answered rightly and in time while down, apart for decisions, takes/undos, lookups; limits afterwards met yes/no; worst named | What each part is the only holder of | Fixed order (service, copy); no average over containers; recovery times are shown but not ranked |
| S8 | Burst: share not in time | 1,000 payments/s for 20 s, lookups unchanged: share refused or late, over the burst and over the 60 s after | Queues and how overload is handled | Same burst for all; generator checked |
| S9 | Cost | Sum of CPU seconds of all build containers (cgroup counters) over the 5 min of S2, per 1,000 decisions | Hops and stores each request passes through | Same 5 min, same requests; the two runs hours apart show the noise |

A step is **held** when it has no wrong result, 99 in 100 decisions are in time (100 ms), 99 in 100 other
requests in time (200 ms), and 99 in 100 reads no further behind than allowed (2 s; shop totals 5 s).
A refused (`503`) or unsent-because-busy request is not in time.

**Clocks (lesson 3).** All times are the suite's, on the host. A request's time runs from just before it is
written to the socket to its full answer. A write takes effect at some moment between its sending and its
answer; a read is right if it matches the state at any moment from its sending minus the allowed lag to its
answer. "Paid within 10 s" runs from the take's answer to the bank sending `201`; "within 60 s of the bank
answering again" from the moment the stand-in answers at once again. After a stop, the 90 s runs from
`docker start` returning to the last failed `/healthz` probe, and the 60 s from the first `200`. Cross-process
comparisons get 50 ms of slack in the build's favour.

**Changed from CHECKS.md, and why.**
- *Burst*: CHECKS asks for share refused and share late apart. Their split can be set by one queue-length or
  time-out setting chosen at will; only their sum is reported. The split is kept under `notResults`.
- *Busy shop*: how far behind the totals are (p99) is decided, inside 5 s, by a flush interval a builder can
  pick at will. It is used only as pass/fail inside "held"; the figure itself goes under `notResults`.
- *Stops*: the front door is never stopped (the owner's condition overrides TESTING rule 10, which
  kills it and starts it at once). A build whose only container is its front door has nothing stopped.
- *Slow bank*, *stops*: recovery times inside their limits are not ranked (TESTING rule 6), only "met".
- *Added W9*: a read that no history explains is a wrong result in TESTING's sense but has no row in CHECKS.
- *Ladder steps are 30 s*, not 60 s, so all 12 fresh starts fit in 100 minutes. A ladder stops after a step
  where under 80% of decisions are in time; the steps above are reported "not run", never "held".

**Not sure it is fair.**
- *Stops (S7)*: while one copy of a part is down, the share can be moved by how fast the front door notices
  it (a health-check or time-out interval, a setting) as much as by having a second copy (design).
- *Cost (S9)*: also moved by log level and polling intervals; it is a design reading only when the
  difference between builds is larger than between a build's own two runs.
- *Highest step held* has the coarse resolution of doubling steps; builds in the same step tie. For a build
  whose 99th percentile sits near 100 ms the 99-in-100 test can flip from step to step (a trial build held
  800/s but not 400/s), so "highest held from the bottom" is then noisy; the whole ladder is reported and
  the two runs hours apart show whether a difference is real.
- *Lookups ladder (S3)*: in trials a pass-through nginx door at 0.5 core did not carry 8,000 lookups/s, so
  the steps above the ceiling measured in each run are moved to `notResults`. The ceiling is measured per
  run, so it may differ between a build's two runs; compare S3 only over steps judged in both.
- A front door written in Node may be the cap at the top steps at 0.5 core. That is a design choice, but
  the suite measures what a pass-through nginx and a pass-through Node door carry at each top step and
  reports it in `generatorCheck`, so the owner can see where that cap lies.
- The trial machine shares its 12 cores with other work and pins the suite to 4; generator figures from
  trials are a lower bound for the measuring machine.
