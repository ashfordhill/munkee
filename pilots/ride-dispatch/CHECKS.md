# Checks: ride dispatch (hidden from builders)

The tests play every rider, every driver, the driver app gateway and the payment provider. They
know each driver's reports and answers, and when each was sent and answered, so they can tell a
right result from a wrong one. Where the routes let either of two results stand (an accept that
crosses a cancel or a time limit), the test goes by the answers the build gave.

**Usual traffic** (from the brief): 2,000 drivers spread evenly over the 50 zones, each reporting
once a second, and 20 ride requests a second spread the same way. Drivers accept at once and
report pickup and drop-off at once. So drivers who fit always outnumber the rides searching in a
zone, except in the tests about declines, time limits and `no_driver`. The 1-second offer limit
is judged only when a driver has fitted the ride for the past 2 seconds.

## Wrong results (counted in every test; each must be zero)

| Count | What in a build moves it |
| --- | --- |
| Drivers with two rides or two open offers at once; rides with two open offers | How choosing a driver is guarded when several copies choose at the same moment |
| Offers to a driver who did not fit the ride at any moment in the 2 seconds before the offer reached the gateway. Being busy or holding an open offer gets no such allowance | How fresh the dispatcher's picture of drivers is |
| Rides in a state the answers given cannot explain: changed after a final state, `no_driver` before 60 seconds or after an accept that got `200`, never final | Whether the 10-second and 60-second limits survive a restart and act once among copies; how state changes are guarded |
| Rides charged twice (two `chargeId`s), completed rides never charged, other rides charged, `charged` shown without a `201` | How a state change and the call to the provider are tied together; retries with the same id |
| Requests answered with success that are gone after a container was stopped, position reports apart | Whether a request is stored safely before it is answered |

## Speed and size

A step of a ladder is held when nothing is wrong, 99 answers in 100 are in time, reads are no
further behind than the routes allow, and offers reach the gateway within 1 second.

| Number | How | What in a build moves it |
| --- | --- | --- |
| Position reports a second held | Ladder: 2,000, 4,000, 6,000 and 8,000 drivers, each reporting once a second, with rides at the usual rate | Where the latest position lives, and whether each report is a full write to a store |
| Offer time while reports climb | On that ladder, at every step: time from a ride's `201` to its offer reaching the gateway, the middle one and the 99th in 100 | Whether the report stream and the ride flow share anything |
| Ride requests a second held | Ladder: 20, 40, 80 and 160 a second, with reports at the usual rate | How the drivers who fit are found; what each ride passes through |
| The same with half the rides and half the drivers in one zone | As above | What all rides of one zone contend for |
| Growth with copies | The three ladders at one, two and four copies: the highest step held at each count | Whether work is divided so that copies do not collide; what stays single |
| Slow payment provider | Usual traffic. The provider answers in 3 seconds; then fails every fifth call; then charges without answering every fifth call; then is away 30 seconds. Drop-off answer time meanwhile, and completed rides still not `charged` 60 seconds after its return | Whether the outside call sits inside a request; how many calls can wait at once; retries with the same id |
| Slow gateway | Usual traffic. The gateway answers in 1.5 seconds; then fails every fifth call; then is away 30 seconds. Offer time meanwhile, and searching rides with a driver who fits but no offer 1 second after its return | Whether offers wait in line behind one another |
| One container stopped | As rule 10 of `TESTING.md`. Shares are given apart for reports, ride requests, drivers' answers and reads | What each part is the only holder of; what is buffered; what has a second copy |
| Burst | 200 ride requests a second for 20 seconds, reports unchanged: share refused and share late, over the burst and the 60 seconds after it | Queues and how overload is handled |
| Cost | Processor seconds of all the build's containers over five minutes of the usual traffic, for each thousand rides | Hops and stores each report and each ride passes through |

## Not judged

Which driver is chosen among those who fit. Rates as absolute figures: one machine sets them, so
only the comparison between builds counts.
