# Lessons, by class

Every lesson from a pilot or a review is filed under a class of failure. The point is the tally
at the end: if new lessons keep landing in classes that already exist, Munkee's questions are
converging on a finite set. If each pilot needs a new class, we are playing whack-a-mole.

This page lives under `pilots/` on purpose: architects' copies of Munkee have no `pilots/`, so
no architect can read results from it.

## The classes

| # | Class | The question behind it |
| --- | --- | --- |
| 1 | Growth | What stops this carrying more: which part has a fixed count or a fixed cost that all the work passes through? |
| 2 | Losing a part | When any one part stops, what stops with it, what keeps going, and what takes over? |
| 3 | Overload | When more arrives than fits, what is refused, where, and can one kind of work or one group starve the rest? |
| 4 | Time | What waits on what, for how long, by whose clock, and does a limit match how slow the other side can be? |
| 5 | Once only | What happens when a thing is sent, done or recorded twice, or in another order? |
| 6 | Change | What is fixed for ever by today's choice: data layout, history, shape of tables, versions running together? |
| 7 | Seeing and steering | What can a person running it see, and what can they do about one stuck thing? |
| 8? | Who may do what | Who is calling, and what may they touch? (A candidate: raised only by the review, never measured.) |
| 9 | Fitting the box | Does each part, with its own housekeeping, fit its machine's memory and disk, including as data grows with running time? (Raised by 6 of 14 design reviews; 8 of Zulip's 60 later fixes.) |
| 10? | Keeping data | When the system itself deletes, purges or rewrites stored data, what proves nothing still needs it, and how is it recovered if that is wrong? (A candidate: 3 of Zulip's 60 later fixes.) |

## The lessons

Cause: **shape** (how the design is arranged), **tool** (a product, library or API), **builder**
(code the design left open), **suite** (what a test can or cannot show). Fit: how well the class
holds the lesson; "awkward" marks a lesson that may point to a missing class.

### Ride dispatch (measured, 2026-11-29)

| Lesson | Class | Fit | Cause | In Munkee now |
| --- | --- | --- | --- | --- |
| The front door's product set the ceiling: Envoy ran out near 3,750 requests a second on half a core, HAProxy carried 8,000 | 1 Growth | clean | tool | long product lists; growth-ceiling mark on a fixed-count gateway; `ready-made-part` |
| One database was the limit in both builds; more copies made both worse | 1 Growth | clean | shape | `write-growth`; growth-ceiling mark |
| About 40 statements a ride sent one at a time, against 8 calls, used most of the database | 1 Growth | awkward (cost of one request) | builder | `round-trips` |
| A cap for each kind of traffic at the door kept one kind's burst from the other | 3 Overload | clean | shape | `way-in-limits` |
| Refusing in the services, not at the door, let every excess request cross the door | 3 Overload | clean | shape (a guardrail) | `way-in-limits` |
| One busy zone took every place for outgoing work, so other zones waited | 3 Overload | clean | builder | `task-run` |
| How soon the door stops sending to a dead copy | 2 Losing a part | clean | tool setting | `dead-copy` |
| A second copy of a store: losing one changed nothing | 2 Losing a part | clean | shape | single-holder mark; `primary-stops` |
| Waking a worker on commit against polling every 200 ms | 4 Time | clean | shape | `own-logic-waits` |
| A 500 ms pause before trying again, against 100 ms | 4 Time | clean | builder | `outside-call` |

### Card payments, Munkee against Mermaid (measured, 2026-11-30)

| Lesson | Class | Fit | Cause | In Munkee now |
| --- | --- | --- | --- | --- |
| Every write through one primary: 400 to 800 a second, and no gain from copies | 1 Growth | clean | shape | `write-growth`; growth-ceiling mark; Split setting |
| Cards split across three stores held the top step and grew with copies | 1 Growth | clean | shape | Split setting |
| One primary stopped: every write stops, a read copy keeps reads going | 2 Losing a part | clean | shape | `primary-stops`; single-holder mark |
| One of three stores stopped: a third of writes stop, and every read that needs all three | 2 Losing a part | clean | shape | `data-split` |
| Neither design fails over | 2 Losing a part | clean | shape | `primary-stops`; When-the-primary-stops setting |
| Owed work written with the change and sent by a worker: a slow bank never slowed a decision | 4 Time | clean | shape (both designs) | `publish-when-queue-away`; a queue kept in a database |
| A copy killed between the bank's answer and recording it: sent again after its claim ran out, paid once, shown 15 s late | 5 Once only | clean | shape | `outside-repeat` |

### Card payments, Version Z (measured, 2026-11-30: three runs, the second disturbed)

| Lesson | Class | Fit | Cause | In Munkee now |
| --- | --- | --- | --- | --- |
| The same one-store shape held twice as much on Redis scripts as on PostgreSQL functions | 1 Growth | clean | tool | `write-growth` ("one primary is enough" asks for the sum); product lists |
| Giving up on the bank after 3 s when the bank takes 3 s: totals 33 s behind | 4 Time | clean | shape (the planner's number) | `outside-call` |
| The one store stopped: no decisions | 2 Losing a part | clean | shape | `primary-stops` |

### Card payments, Munkee 2.0 (measured 2026-12-01)

| Lesson | Class | Fit | Cause | In Munkee now |
| --- | --- | --- | --- | --- |
| The growth-ceiling mark was seen and accepted on an estimate of the wrong resource: the processor, where the flush on each commit sets the ceiling | 1 Growth | clean | shape | a question and a mark, which did not change the design; a measured decision by a focused agent is proposed |
| Refusing lookups when a copy's freshness cannot be proven turned 99.7% answered into 4% during a database stop, though the brief allowed 2 s old answers | 2 Losing a part | clean | shape (the architect's reading) | `primary-stops` made it explicit; nothing checks an answer against what the brief allows |

### Zulip 1.3.0, backtested (2026-12-01)

Zulip's first open-source release (2015) was drawn in Munkee 2.0 as built, from its code alone
(126 questions; 15 answered outright "not decided in this version"). A separate agent listed 60
things the project later had to fix, from its changelog and commit history. A third scored each
against the drawing's marks and answers ([the backtest](backtests/zulip-1.3.0/score.md)).

| Class | Later fixes | Flagged | Asked | Missed |
| --- | --- | --- | --- | --- |
| 1 Growth | 9 | 5 | 2 | 2 |
| 2 Losing a part | 9 | 5 | 3 | 1 |
| 3 Overload | 6 | 1 | 4 | 1 |
| 4 Time | 5 | 2 | 3 | 0 |
| 5 Once only | 9 | 3 | 2 | 4 |
| 6 Change | 6 | 2 | 3 | 1 |
| 7 Seeing and steering | 5 | 3 | 1 | 1 |
| 9 Fitting the box | 8 | 2 | 1 | 5 |
| 10? Keeping data | 3 | 1 | 2 | 0 |
| Total | 60 | 24 | 21 | 15 |

What the 15 misses needed: 10 a new question (locks taken by killed jobs, row lock order,
uniqueness the database enforces, derived values kept true, what an operator can do by hand, disk
growth outside the database, memory for one-off jobs, response size growing with organisation
size, what stored data depends on in the host OS), 3 a measurement (memory leaks, a cost found
only under real load), none a new mark. One mark gap: a worker running one copy got no
growth-ceiling mark.

**The control: a plain review found more.** A Fable architect given the same 1.3.0 source with no
Munkee, asked only for the weaknesses it expected, was scored the same way
([its score](backtests/zulip-1.3.0/control/score.md)):

| | Flagged | Asked | Missed |
| --- | --- | --- | --- |
| Munkee 2.0 record (drawn as built, 126 questions answered) | 24 | 21 | 15 |
| Plain review (no Munkee) | 36 | 20 | 4 |
| Either | 38 | | |

Munkee flagged 2 fixes the review did not (a search extension crash taking the whole database
down; uncoordinated timeouts between nginx and the app server). The review flagged 14 that Munkee
did not, among them the 32-bit message id, memory leaks behind the weekly restart, bulk jobs sharing
queues with urgent work, logs and old deployments filling the disk, and unpinned dependencies. The
review names nothing that 1.3.0 did not contain (no later product or feature), so it does not look
like recalled history.

Two differences in the tasks favour the review: the drawer was told to record, not to judge, and
the review's prompt listed kinds of trouble close to the classes. Even so, the reading is the same
as the decision-only test on card payments: an agent told to look for one thing finds more than an
agent answering a long checklist. Munkee's questions add little to a focused review (2 of 60).

### The Stripe-like review of the Mermaid design (reviewed, not measured, 2026-11-30)

Its 43 questions ([STRIPE-REVIEW.md](card-payments/STRIPE-REVIEW.md), Part 3) by class:

| Class | Questions | Fit |
| --- | --- | --- |
| 1 Growth | A8, B1, B4, C3, E2, F1, F4 | clean |
| 2 Losing a part | B2, E1, E5, F5, G1, G2, G3 | clean |
| 3 Overload | D3, E4 | clean |
| 4 Time | A3, A4, A12, C4, D2 | A3 awkward (clocks, not waits) |
| 5 Once only | A6, C1, C2, D1, D5 | D1 awkward (order) |
| 6 Change | A1, A2, A5, A7, A9, A10, A11, B3, F2, F3 | A10, A11 awkward (what a stored value means) |
| 7 Seeing and steering | C5, D4, H1, H2, H3 | clean |
| 8? Who may do what | E3, H4 | new |

## The tally

| Source | Lessons | In classes already seen | New classes |
| --- | --- | --- | --- |
| Ride dispatch (the first, so every class is new) | 10 | – | 4: Growth, Losing a part, Overload, Time |
| Card payments, Munkee against Mermaid | 7 | 6 | 1: Once only |
| Card payments, Version Z | 3 | 3 | 0 |
| Card payments, Munkee 2.0 | 2 | 2 | 0 |
| Design-only round and Zulip backtest (classes 9 and 10?) | 14 reviews; 60 later fixes | 57 of the 60 fixes | 1, and 1 candidate: Fitting the box (6 reviews, 8 fixes); Keeping data (3 fixes) |
| Stripe-like review (not measured) | 43 | 26 | 2, and 1 candidate: Change, Seeing and steering, Who may do what |
| Design-only round, 3 new briefs (reviewed, not measured; 14 of 18 reviews in) | 14 reviews | all but 10 findings | 1 candidate: **Fitting the box** (a part's own housekeeping, such as an append-only-file rewrite, and data that grows with running time, against its container's memory and disk), raised independently by 6 of 14 reviews |

Measured lessons have needed five classes, and the last pilot's lessons added one. The reviews
keep adding classes that no measurement has touched yet, because no test so far changes a running
system, asks a person to operate it, or runs long enough for a part to outgrow its box.

## Does a fix stick?

New classes per pilot say whether the *kinds* of failure converge. They do not say whether
Munkee's answer to a kind works: a lesson counts as "in Munkee" as soon as a question exists. This
table follows each lesson already in Munkee into the next Munkee designs.

| Lesson already in Munkee | Kind of fix | Next Munkee designs | Stuck? |
| --- | --- | --- | --- |
| One primary takes every write (1 Growth) | a question (`write-growth`) and a mark | One primary, ceiling answered with the architect's own estimate: card payments 2.0, social feed, ticket sales, sensor alerts. Split by room into 4 stores: group chat (as the words-only and Mermaid designs of that brief also did) | **no**, 1 of 5 |
| Nothing takes over when the primary stops (2 Losing a part) | a question (`primary-stops`) and a setting | All: no promotion, chosen in writing (card payments: a keeper needs more containers, and two primaries could pay twice) | made explicit; not changed |
| Nothing for stopping, changing or watching a running system (6, 7) | questions (`stop-time`, `watching`) | Ticket sales, group chat, sensor alerts: graceful stop, metrics and alert thresholds added because of these questions; reviewers scored Munkee 2.0 6 points in each of these two classes, against 9 to 10 and 12 for the words-only and Mermaid designs | **yes**, 3 of 3 |

Design-only round, all three briefs (two blind reviewers each): Munkee 2.0 designs scored 12
weakness points on every brief, words-only 14 to 16, Mermaid 14 to 15. The whole difference is
in classes 6 and 7; Growth, Overload and Time scored the same for all three.

The pattern so far: a question changes a design when the architect had simply not thought of
something (6, 7). It does not change a design when the architect has a reason and an estimate,
because any written reckoning counts as an answer. That needs a different kind of fix: Munkee
checks the answer (a measured figure against a growth target) or sends it to the owner.

**Reading rule (set 2026-12-01, before the next pilots).** The approach is converging when, over
two pilots in a row: no new measured class; most lessons already in Munkee do not recur in the
next Munkee designs; and the Munkee designs are ahead on briefs Munkee was never tuned on (the
design-only round, the social feed). It is whack-a-mole if each pilot needs a new class, or new
questions for lessons in classes that already have one, while the old lessons keep recurring.

## Other signals that cost little

Each is read from what a pilot already leaves behind, or from a few dollars of agent time.

| Signal | What it says | So far |
| --- | --- | --- |
| New classes per pilot | Whether the lessons converge (the tally above) | 4, 1, 0 |
| Would today's Munkee have warned us? | Run the current marks and questions on an old design and compare with what was later measured | Card payments: marks the Ledger as a growth ceiling (measured: yes) and the front door. Ride dispatch: marks the ride database as a single holder (measured: yes) but not as the ceiling it was, nor the front door, because that design never stated its copies. 2 of 4 |
| Predictions that held | How much of a result the design alone explains | Card payments 8 of 11 |
| A builder's own numbers against the hidden test | Whether a build's self-testing can be trusted | The Munkee builder measured 3,500 to 4,800 decisions a second for its database alone; the hidden test held 400 to 800 with the full traffic. The Mermaid builder measured 2,574 to 3,314; the hidden ladder tops out at 1,600 |
| Decisions left to the planner and builders | What a design failed to say | Ride dispatch 52 (Munkee) and 43 (Mermaid); card payments 37, 41 and 35 (Version Z) |
| Flagged wrong results that were real | How far a raw count from the checker can be trusted | Ride dispatch 0 of 27; card payments 0 of 8; Version Z's 2,567 flags are one real fault (totals late), not 2,567 |
| Spread between a build's own runs | How big a difference must be to count | One ladder step (Munkee 400 / 800 / 800); decision time within 1% |
| Questions asked, answered, marked as not applying, and answers that changed the design | Which questions earn their place | First read from the Munkee 2.0 architect |
| Picture quiz (not yet run) | Give a blind agent only the picture and ask the same factual questions of each ("what stops when this store stops?") | – |

Two gaps the second signal showed in Munkee 2.0: a ceiling is not marked when the copies of the
parts in front are not stated, and the builders' page says "None" for a blueprint that was
served before marks existed.

## About measuring itself

Not lessons about systems, so not in the tally:

- A measured run is disturbed by small things when a build runs at 4 copies, because the build and the
  load generator then need nearly every core. Version Z's second run failed steps below steps that
  held while the coordinator copied repositories and rendered a diagram, and the owner used the
  machine. Nothing at all may run beside a measured run, the coordinator's own work included.
- A step that fails below a step that holds is the sign of a disturbed run. Run it again.

## How to add to this page

- File each new lesson under the class that holds it, with its cause and what Munkee now does
  about it. If none holds it, add a class and count it in the tally.
- A lesson whose fit is awkward is worth a second look after the next pilot: three awkward
  lessons of one kind are a class.
- A class with lessons but nothing in the last column is a gap in Munkee.
- Classes 6, 7 and 8 have never been measured. A pilot that deploys a new version while running,
  or asks an agent to find and release one stuck item, would test them.
