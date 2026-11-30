# When things go wrong, and when there is more to do

The stance throughout: **refuse rather than guess**. The ground rules forgive a `503` and a late
answer during trouble. They do not forgive a wrong answer, a lost request or a thing done twice.

## Any one container stopped dead

Stopped with no warning, down 30 s (the door: started again at once), disk as it was.

| Stopped | Refused meanwhile | Keeps working | How it heals | Why nothing is lost or done twice |
| --- | --- | --- | --- | --- |
| `door` | Everything, for the second or two until it is up and has probed the copies. | Inside: relay goes on paying. | It holds nothing. It finds the copies again by name and probe. | Requests in flight got no answer; callers send them again; every route counts a repeat once. |
| one `decide` copy of several | Requests that were in that copy. The door stops sending to it after two missed probes (0.6 s) and re-sends once what it can. | All routes. | It starts empty-handed: connects, checks tables, claims stripes. A few seconds. | Its open transactions are rolled back by the ledger when its connections drop. What it had committed is on disk. An answer lost on the way is given again from the stored row. |
| the only `decide` copy | All write routes, 30 s plus start. | All `GET`s. Payouts. | Same. | Same. |
| one `lookup` copy of several | Requests that were in it. | All routes. | It starts with an empty view and pulls: about a second. | It never held anything but a copy of the ledgers. |
| the only `lookup` copy | All `GET`s and `/healthz`, 30 s plus start. | All decisions, undo, take, payouts. | Same. | Same. |
| one `relay` copy of several | Nothing. | Everything. Rows it had claimed wait at most 15 s, then another copy sends them. | It starts and claims rows. | A payout it sent but did not record is sent again with the same payoutId; the bank pays once; exactly one recording turns the payment to `paid`. |
| the only `relay` copy | Nothing. | Everything except paying and telling the bank, which wait. | When it is back, everything owed is still in the ledgers and goes out. | Same. |
| one ledger | Writes for cards of that ledger: `503` at once. Undo and take of payments that are not found on the other two: `503`. `GET`s of its cards and payments: `503` from 1.5 s after the stop. `GET /shops`: `503` from 4 s after the stop. `/healthz` not `200`. | Decisions, undo, take and `GET`s for the cards of the other two ledgers: two thirds of the cards. Payouts owed in the other two ledgers. | PostgreSQL replays its log, seconds. Copies reconnect within 250 ms. Lookup copies see the new start time and pull that ledger afresh. relay finds its owed rows. | Every answered request was on disk before its answer. Transactions cut off were not answered, or were answered `503`. Lookups refuse instead of showing what they cannot vouch for. |

**After the start.** The routes page gives 90 s to `/healthz` and 60 s more for everything to
have happened. This design needs: a few seconds for an own copy, a few seconds to a few tens of
seconds for a ledger after heavy writing, and at most 15 s more for rows a dead relay copy had
claimed.

**Stops the design does not cover:** two containers at once, and a ledger whose disk does not
come back.

## The bank is slow, fails, or is away

- Only relay knows the bank exists. decide and lookup, the door and the ledgers do nothing
  different, so no route's time limit can be touched by the bank.
- A take is answered `202` when its owed row is on disk. From then on the payout cannot be
  forgotten.
- The bank does the work but never answers: relay's try ends after 10 s as "not known", and the
  next try carries the same payoutId, which the bank treats as a repeat.
- The bank answers with an error, or with any status that is not `201`: the same.
- The bank is slow but answers `201`: payouts go through at the pace of 64 at a time per relay
  copy. What piles up stays in `payouts_owed`.
- The bank is away: relay drops to 4 tries at a time, each row retried after at most 2 s.
- The bank is back: the first `201` opens all 64 places again, and the backlog drains at hundreds
  a second per copy. A minute's worth of takes at usual traffic is 6,000 rows.
- relay's memory and the number of open calls are bounded whatever the bank does: it never
  claims more rows than it has places.

## A burst: ten times the payments for 20 seconds

- Groups grow. One transaction carries up to 64 requests for one disk flush, so a ledger's cost
  per payment falls as traffic rises.
- What the copies present cannot do is refused early, in two places: the door (no place free in
  a copy within 50 ms) and decide (lane list full, or 75 ms waited). A refused request was never
  begun, so it cannot be half done.
- Nothing queues for long anywhere. The longest list is a lane's 256 requests. When the burst
  ends, the lists are empty within a fraction of a second and answers are back to normal.
- Callers repeat what was refused. Repeats are safe.
- Takes, and so payouts, may burst too. Owed rows pile up in the ledgers and relay works them
  off, during the burst and for some seconds after.
- With one copy of each part a good share of a burst will be refused. With four, most or all of
  it should be carried. That is the intended effect of copies. None of these capacities has been
  measured; they are estimates for half-core containers and the trial has to confirm them.

## A flood of lookups

- The door keeps places for lookup and decide apart, so `GET`s can never take a place a payment
  needs. A `GET` refused at the door costs the door almost nothing.
- lookup answers from memory. A flood uses up lookup copies' processor time and nothing else.
- What lookup asks of the ledgers stays the same: per copy and ledger, 5 pulls and at most 20
  capped reads a second.
- The one thing lookups and decisions share is the door's half core. HAProxy passes several
  thousand requests a second on a small part of that.

## One, two, four copies

| Part | One more copy gives | What bounds it in the end |
| --- | --- | --- |
| decide | More requests parsed, ruled on and answered per second, and more lanes, so more transactions running side by side in each ledger. | A ledger's half core and disk. Groups are there to put that bound above the burst; the trial has to show by how much. |
| lookup | More `GET`s per second, in proportion: each copy answers from its own memory. | Nothing shared, except the small fixed pull each copy adds to the ledgers. |
| relay | More bank calls in flight and more recordings per second. Copies share the owed rows by claiming, without talking to each other. | The bank, and the ledgers. |

Results are the same at every count, and if the count changes while the service holds data,
because the copies hold nothing (rule 7) and no copy needs to know the count (rule 11).

## Where the time goes

| Limit in the routes page | What uses it here |
| --- | --- |
| Decision in 100 ms | Door about 1 ms. Waiting for the lane: none at usual traffic, at most 75 ms ever. Transaction: two or three round trips and one disk flush, 5 to 15 ms. |
| Other routes in 200 ms | Writes: as a decision, plus one round to find the payment when the finder does not know it. `GET`s: memory; a capped read adds up to 50 ms of waiting and one round trip. |
| `GET` at most 2 s old, shops 5 s | Usually 200 ms. Refused beyond 1.5 s and 4 s. |
| Paid within 10 s of take | Claim within 250 ms, one bank call, one recording, one pull: under a second. |
| Paid within 60 s of the bank being back | At most 10 s for hung tries to end, 2 s to the next try, then the drain. |
| `/healthz` within 90 s of a start, all settled 60 s later | See "After the start" above. |

Each container has half a core, and a container that uses its share up is held back until the
next tenth of a second. Time limits therefore depend on every part of the decision path (door,
decide, ledger) staying well under its share at usual traffic. Nothing on that path may do work
that grows with the number of `GET`s, the state of the bank, or the size of a shop.

## If the trial changes the figures

- **Fewer or more containers allowed:** ledgers = the limit less 13 (the door and three own
  parts at four copies), at least 1. More ledgers means a smaller share of cards refused when
  one stops, and more room for writes. The count must be chosen before the first start.
- **A different share of processor or memory:** only the entries marked "starting value" in
  `numbers.md` move.
- **Different usual traffic:** the same.
