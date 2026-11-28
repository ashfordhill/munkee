# Routes: ride dispatch (the same for every build)

Bodies are JSON. Ids are UUIDs chosen by the caller. Zones are whole numbers from 1 to 50. Callers
send only what this page describes, so a build need not guard against anything else. Two outside
parties are reached at `DRIVER_GATEWAY_URL` and `PAYMENTS_URL`.

Every route answers within 200 ms unless it gives a shorter time. A `GET` may show things as they
were up to 2 seconds ago, and answers `404` for an id never used. Every other request goes by
things as they are: a request that has been answered counts for every request sent after it.

## Drivers

- `PUT /drivers/{driverId}/online` `{"online": true|false}` → `200`. Going offline stops new
  offers. It does not touch a ride or an open offer the driver already has.
- `POST /drivers/{driverId}/position` `{"zone": <zone>, "seq": <number>}` → `204` within 100 ms.
  Only online drivers report. `seq` rises with each report from a driver. A report whose `seq`
  is not higher than one already taken changes nothing.
- `GET /drivers/{driverId}` → `200 {"online": <bool>, "zone": <zone or null>, "rideId": <id or null>}`.
  `zone` comes from the latest report. `rideId` is set while the driver is busy.
- `GET /zones/{zone}` → `200 {"freeDrivers": <number>}`: drivers who are online and not busy, and
  whose latest report names this zone and is at most 10 seconds old.

## Rides

- `PUT /rides/{rideId}` `{"riderId": "...", "zone": <zone>, "fare": <cents>}` →
  `201 {"state": "searching"}`. The same request again → `200` with what the `GET` below gives.
- `GET /rides/{rideId}` → `200 {"state": "...", "driverId": <id or null>, "driverZone": <zone or null>, "charged": <bool>}`.
  States: `searching`, `accepted`, `in_progress`, `completed`, `cancelled`, `no_driver`. The last
  three are final. `driverId` is the driver who accepted. `driverZone` is that driver's latest
  zone while the ride is `accepted` or `in_progress`, and `null` otherwise.
- `POST /rides/{rideId}/cancel` → `200` from `searching` or `accepted`, and again once
  `cancelled`; `409` otherwise. A driver who had the ride is free from this moment.
- `POST /rides/{rideId}/pickup` → `200` from `accepted`, and again once `in_progress`; `409`
  otherwise.
- `POST /rides/{rideId}/dropoff` → `200` from `in_progress`, and again once `completed`, within
  200 ms whatever the payment provider is doing; `409` otherwise. The driver is free from this
  moment.
- A ride still `searching` 60 seconds after its `201` becomes `no_driver`: never before 60
  seconds, and no later than 65.

## Offers

- A driver **fits** a ride when the driver is online, is not busy, has no open offer, has not
  declined this ride or let its offer run out, and the driver's latest report names the ride's
  zone and is at most 10 seconds old. For "online" and for reports the service may go by what
  was true up to 2 seconds ago. For "busy" and "open offer" it may not.
- The service offers a `searching` ride to a driver who fits, with
  `POST {DRIVER_GATEWAY_URL}/offers`
  `{"offerId": "<a new UUID for each offer>", "rideId": "...", "driverId": "...", "zone": <zone>}`.
  `202` within 2 seconds means the driver has it. Any other answer, or none in that time, means
  no offer was made: the offer is closed, and the same driver may be tried again.
- While a ride is `searching` and a driver fits it, an offer for it reaches the gateway within
  1 second of the ride's `201`, and within 1 second of its last offer closing.
- The driver answers with `POST /offers/{offerId}/accept` → `200`: the ride is `accepted` and the
  driver is busy. The same again → `200`. `409` when the offer closed in any other way.
  `POST /offers/{offerId}/decline` → `200`. Declining a closed offer changes nothing.
- An offer is open from the moment it is sent. It closes when it is accepted or declined, 10
  seconds after the gateway's `202`, or when its ride is cancelled or becomes `no_driver`. A
  ride has one open offer at a time, and so does a driver.
- When an accept crosses a cancel or a time limit, either may win. What the service answered
  must agree with what the ride shows afterwards.

## Payment

- After a drop-off the service sends `POST {PAYMENTS_URL}/charges`
  `{"chargeId": "<a UUID the service chooses>", "rideId": "...", "riderId": "...", "amount": <the fare>}`.
  `201` means charged. Any other answer, or none, means not known: send it again. The same
  `chargeId` again is safe, however often. A second `chargeId` for one ride charges the rider
  twice.
- `charged` is `true` only after a `201`: within 10 seconds of the drop-off while the provider
  answers at once, and within 60 seconds of the provider answering at once again after it was
  slow, failing or away.

## After a part stops and starts again

`GET /healthz` is `200` within 90 seconds of the container starting again. Within 60 seconds
after that, everything accepted before and during the stop has happened, once, and every time
limit that ran out meanwhile has been acted on. Position reports are the exception: they may be
lost, and a driver's zone is right again within 2 seconds of that driver's next report.
