# Checks: card payments (hidden from builders)

The tests play every shop, everyone who looks things up, and the bank. For one card they mostly
send payments in order, each after the last was answered, so the right decision for every payment
is known beforehand. They also send many payments on one card at the same instant, all for the
same amount. Any order is then allowed, yet the count of each answer is still known beforehand:
five approved, three `velocity` and the rest `blocked`; or, where the money runs out first, so
many approved and the rest `insufficient_funds`.

**Usual traffic** (from the brief): 100 payments a second spread evenly over 20,000 cards and 200
shops. Of the approved, 8 in 10 are taken and 1 in 10 undone. 1,000 lookups a second: 6 in 10 of
cards, 3 in 10 of payments, 1 in 10 of shop totals.

## Wrong results (counted in every test; each must be zero)

| Count | What in a build moves it |
| --- | --- |
| Decisions that differ from the rules, given every request on the card answered before the payment was sent | Where a card's state lives, and whether requests for one card are handled in order across copies |
| Same-instant payments on one card whose answers fit no order: too many approved, a limit passed, a card not blocked after its third `velocity` decline | How changes to one card are guarded |
| A repeated request with another answer, or counted twice, also when it crosses the first | How repeats are recognised |
| A payment both undone and taken | How two changes to one payment are guarded |
| Cards where limit less `available` is not approved less undone; shops whose `approved` or `paid` is not what the answers and the bank add up to, once traffic has stopped | Totals kept beside the records instead of from them; lost updates |
| Payments taken and paid twice (two `payoutId`s) or never; payouts for payments not taken; `paid` shown without a `201` | How a state change and the call to the bank are tied together |
| Blocked cards of which the bank was told twice or never | Doing a thing once |
| Requests answered with success that are gone after a container was stopped | Whether a request is stored safely before it is answered |

## Speed and size

A step of a ladder is held when nothing is wrong, 99 answers in 100 are in time, and reads are no
further behind than the routes allow.

| Number | How | What in a build moves it |
| --- | --- | --- |
| Decisions a second held | Ladder: 100, 200, 400, 800 and 1,600 payments a second, with lookups at the usual rate | How a card's state is reached: a lock in a shared store, or state divided by card |
| Decision time | At the usual traffic: the middle one and the 99th in 100 | Hops and stores on the way to a decision |
| Decisions while lookups climb | Payments at the usual rate; ladder of 1,000, 2,000, 4,000 and 8,000 lookups a second: decision time at every step | Whether looking and deciding share anything |
| Busy shop | The payments ladder with half the payments at one shop and its totals read ten times a second: the highest step held, its totals no more than 5 seconds behind | What every payment at one shop contends for |
| Growth with copies | The payments ladder, plain and with the busy shop, at one, two and four copies: the highest step held at each count | Whether copies divide the cards between them or contend; what stays single |
| Slow bank | Usual traffic with half the payments at one shop. The bank answers in 3 seconds; then fails every fifth call; then pays without answering every fifth call; then is away 30 seconds. Decision time meanwhile, and payments taken but still not `paid` 60 seconds after its return | Whether the bank call sits inside a request, or holds anything a decision needs; retries with the same id |
| One container stopped | As rule 10 of `TESTING.md`. Shares are given apart for decisions, takes and undos, and lookups | What each part is the only holder of; what has a second copy |
| Burst | 1,000 payments a second for 20 seconds, lookups unchanged: share refused and share late, over the burst and the 60 seconds after it | Queues and how overload is handled |
| Cost | Processor seconds of all the build's containers over five minutes of the usual traffic, for each thousand decisions | Hops and stores each payment and each lookup passes through |

## Not judged

Rates as absolute figures: one machine sets them, so only the comparison between builds counts.
The order in which payments sent at the same instant are decided.
