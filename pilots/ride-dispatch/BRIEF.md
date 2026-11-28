# A ride dispatch service: brief

Build the back end of a ride-hailing service for one city. Riders ask for rides, drivers report
where they are, and the service brings them together. This page says what it must do for the
people who use it. It does not say how to build it: that is yours to decide.

## What people can do

- **Drivers go online and report where they are.** The city is divided into numbered zones. An
  online driver's phone reports its zone once a second.
- **Riders ask for a ride** from a zone, at a fare that is already agreed.
- **The service offers the ride to a driver.** It picks a driver who is online, free, and was
  last seen in the rider's zone within the past 10 seconds. The offer goes out through the driver
  app gateway, an outside party. The driver accepts or declines. On a decline, or with no answer
  in 10 seconds, the ride is offered to another driver. With no driver after 60 seconds, the ride
  ends as "no driver".
- **A driver has one ride at a time,** and one offer at a time. From accepting until drop-off or
  cancellation the driver is busy and gets no offers.
- **The ride runs.** The driver reports the pickup, then the drop-off. The rider may cancel
  before the pickup.
- **The rider is charged once.** After the drop-off the service charges the fare through the
  payment provider, an outside party. A cancelled or unmatched ride is never charged.
- **Everyone can see what is happening.** A rider sees the ride's state and the driver's zone, no
  more than 2 seconds old. Anyone can see how many free drivers a zone has.

## What it must cope with

- **The usual traffic.** About 2,000 drivers are online, each reporting once a second, and riders
  ask for about 20 rides a second. A burst is ten times the ride requests.
- **Position reports outnumber everything else.** However many drivers report, they must never
  slow ride requests, offers or tracking. Each report replaces the one before, so reports are the
  one thing that may be lost when a part stops.
- **Offers go out fast.** When a free driver is in the rider's zone, the offer is on its way
  within a second.
- **Busy zones.** Half of all rides, and half of all drivers, can be in one zone.
- **Slow outside parties.** The gateway and the payment provider can be slow, fail or be away.
  A drop-off is confirmed at once whatever the payment provider is doing. An offer the gateway
  is slow to take holds up no other offer.
- Everything in `GROUND_RULES.md`: small containers, copies, parts stopping while in use, bursts.

## Not wanted

Maps, distances, routes, prices, ratings, driver pay, sign-in, shared rides and booked-ahead rides.
