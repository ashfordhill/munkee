# Decisions made while drawing

One line for each thing the three files did not settle.

- DRAW | NEEDED: whether the front door is our own code or ready-made software | MISSING FROM: GROUND_RULES.md | CHOSE: a ready-made Envoy proxy, one container, that only routes and spreads requests over live copies
- DRAW | NEEDED: how many parts of our own the 16-container limit leaves room for | MISSING FROM: GROUND_RULES.md | CHOSE: three (Ride API, Position intake, Dispatcher) beside three ready-made containers, 15 containers at four copies
- DRAW | NEEDED: how position reports are kept from slowing everything else | MISSING FROM: BRIEF.md | CHOSE: a part of their own (Position intake) with a store of their own (Redis), neither touching the Ride database
- DRAW | NEEDED: whether a position report may be answered before it is stored | MISSING FROM: ROUTES.md | CHOSE: yes: 204 at once, newest report per driver held in memory and written in a batch every 100 ms
- DRAW | NEEDED: whether the latest positions must outlive a stop of their store | MISSING FROM: ROUTES.md | CHOSE: no: Redis keeps them in memory only and starts empty
- DRAW | NEEDED: where "online" is kept, since it must not be lost but may be read 2 seconds late | MISSING FROM: ROUTES.md | CHOSE: in the Ride database, with the driver's current ride
- DRAW | NEEDED: whether the lasting state is kept in one place or in copies that survive a stop | MISSING FROM: GROUND_RULES.md | CHOSE: one PostgreSQL container with every commit flushed to disk; while it is stopped every route but position reports answers 503
- DRAW | NEEDED: how work owed after an answer (offers, time limits, charges) is handed on without loss | MISSING FROM: BRIEF.md | CHOSE: as rows written in the same database transaction as the answer, with NOTIFY as a wake-up and a look every 200 ms; no message broker
- DRAW | NEEDED: whether offers, time limits and charges are one part or several | MISSING FROM: BRIEF.md | CHOSE: one worker part (Dispatcher) with four modules, offers and charges running apart from each other inside it
- DRAW | NEEDED: how several Dispatcher copies avoid offering one ride or one driver twice | MISSING FROM: GROUND_RULES.md | CHOSE: a lock per zone while matching, and unique indexes allowing one open offer per ride and per driver
- DRAW | NEEDED: which waiting ride gets a free driver first | MISSING FROM: BRIEF.md | CHOSE: the oldest searching ride in the zone
- DRAW | NEEDED: what happens to an offer whose send was cut short by a stop | MISSING FROM: ROUTES.md | CHOSE: it is closed as not made, and the driver may be tried again
- DRAW | NEEDED: the clock for the 10-second and 60-second limits | MISSING FROM: ROUTES.md | CHOSE: database time, checked every 200 ms; an offer's 10 seconds run from when its 202 is recorded
- DRAW | NEEDED: the moment between 60 and 65 seconds at which a searching ride ends | MISSING FROM: ROUTES.md | CHOSE: 62 seconds after the ride was made
- DRAW | NEEDED: when the chargeId is chosen | MISSING FROM: ROUTES.md | CHOSE: at the drop-off, stored in the same transaction, so a ride has one chargeId for ever
- DRAW | NEEDED: how long to wait for the payment provider and how often to send again | MISSING FROM: ROUTES.md | CHOSE: 5 seconds, then again every 2 seconds with the same chargeId, without end
- DRAW | NEEDED: how fresh a zone's free-driver count must be worked out | MISSING FROM: ROUTES.md | CHOSE: worked out on request and kept for 1 second in each Ride API copy
- DRAW | NEEDED: what "every part is ready" means for /healthz when parts run as copies | MISSING FROM: GROUND_RULES.md | CHOSE: the answering Ride API copy reaches both stores and finds a heartbeat under 5 seconds old from the Dispatcher and from Position intake
- DRAW | NEEDED: how riders and drivers appear in a diagram with one user | MISSING FROM: BRIEF.md | CHOSE: one user with one action, "Ride and drive", entering at the Front door
