# Ride dispatch: the design in words

This page says in words what `diagram.png` and `blueprint.json` show: Munkee project "Ride dispatch", revision 66, blueprint version 3. Names, texts, links and settings are the diagram's own. Only the last section adds anything.

## The system

Back end of a one-city ride-hailing service. Riders ask for rides, drivers report their zones, the service offers each ride to a driver who fits and charges the fare once after the drop-off.

## The user and the action

The diagram has one user and one action, **Ride and drive**, in the upload lane. The action has one entry: it reaches **Front door**. Nothing else is reached by the user directly.

## Parts

Nine tiles: one gateway, two services, one worker, one database, one cache, one queue and two external APIs.

### 1. Front door (Gateway)

Ready-made Envoy proxy, one container, the only published port. Sends position reports to Position intake and everything else to the Ride API, spread over the live copies; a copy that cannot be reached is skipped. No code of ours.

- Settings: Exposure: Public; Routing: Path prefix; Gateway product: Envoy; Execution: Docker.
- Reached by: the action Ride and drive.
- Links to: Position intake, Ride API.
- Modules: none.

### 2. Ride API (Service)

Every route but position reports. Each request is one transaction in the Ride database, so repeats and crossing requests end one way. Reads zones from the Position store. Keeps no state; 1, 2 or 4 copies; 503 when it cannot take a request.

- Settings: Language: TypeScript; Exposure: Internal; Front door: Required; Execution: Docker.
- Reached by: Front door.
- Links to: Position store, Ride database, Work list.
- Modules (4, all of kind Custom: code written for this design):
  - **Driver routes.** PUT /drivers/{id}/online, GET /drivers/{id}, GET /zones/{zone}. Online and current ride come from the database, the zone from the store. A zone's free count is its drivers reported in 10 s that are online and not busy, kept 1 s per copy. Uses: Position store, Ride database.
  - **Ride routes.** PUT /rides/{id} makes a searching ride; a repeat returns it. GET, cancel, pickup, dropoff: each locks the ride row and moves its state or answers 409. Cancel closes the open offer; cancel and dropoff free the driver. Dropoff adds a charge. Uses: Position store, Ride database, Work list.
  - **Offer answers.** POST /offers/{id}/accept and /decline. Accept locks offer, ride and driver: if the offer is open and the ride searching, the ride is accepted and the driver busy, else 409. Decline closes the offer and bars that driver from the ride. Uses: Ride database, Work list.
  - **Health.** GET /healthz: 200 when this copy reaches the Ride database and the Position store and finds a heartbeat under 5 s old from the Dispatcher (in the database) and from Position intake (in the store). 503 before that. Uses: Position store, Ride database.

### 3. Position intake (Service)

Takes the 2,000 position reports a second, apart from everything else. Answers 204 at once, keeps the newest report per driver in memory and writes them to the Position store every 100 ms. Never touches the Ride database. 1, 2 or 4 copies.

- Settings: Language: TypeScript; Exposure: Internal; Front door: Required; Execution: Docker.
- Reached by: Front door.
- Links to: Position store.
- Modules (1, all of kind Custom: code written for this design):
  - **Position reports.** POST /drivers/{id}/position: 204. A batch is one atomic script in the store: a report whose seq is not higher than the stored one changes nothing; else it sets zone, seq and time and moves the driver between zone lists. Leaves a heartbeat. Uses: Position store.

### 4. Ride database (Database)

Ready-made PostgreSQL, one container, data on a volume, every commit flushed to disk. The only lasting state: drivers (online, current ride), rides, offers, refusals and charges. Unique indexes allow one open offer per ride and per driver.

- Settings: Engine: Unspecified; Provider: Unspecified.
- Owner: Ride API.
- Reached by: Dispatcher, Ride API.

### 5. Position store (Cache)

Ready-made Redis, one container, memory only, nothing saved to disk. Holds each driver's latest zone, seq and report time, and for each zone its drivers by report time. Empty after a restart; the next reports fill it again.

- Settings: Engine: Unspecified; Provider: Unspecified.
- Owner: Position intake. The owner's link writes it; every other link into it reads.
- Reached by: Dispatcher, Position intake, Ride API.

### 6. Work list (Queue)

Not a broker and not a container: the rows in the Ride database that still need work (searching rides, open offers, unsent charges). The Ride API adds them in the same transaction as the change and wakes the Dispatcher with NOTIFY.

- Settings: Mode: Work queue; Provider: Unspecified.
- Owner: Ride API.
- Reached by: Ride API.
- Links to: Dispatcher.

### 7. Dispatcher (Worker)

Does what is owed after a request is answered: sends offers, acts on time limits, charges fares. The work is rows in the Ride database, claimed under locks: copies share it, nothing is done twice, a restart carries on. 1, 2 or 4 copies.

- Settings: Language: TypeScript; Execution: Docker.
- Reached by: Work list.
- Links to: Driver app gateway, Payment provider, Position store, Ride database.
- Modules (4, all of kind Custom: code written for this design):
  - **Offer matcher.** On a wake-up and every 200 ms, zone by zone under a zone lock: pairs searching rides with no open offer, oldest first, with drivers seen there in 10 s who are online, free, with no open offer and not barred from the ride. Records the offer. Uses: Position store, Ride database, Work list.
  - **Offer sender.** Posts each recorded offer with its new offerId, all side by side, so a slow one holds up no other. 202 within 2 s: the offer stays open 10 s from then. Anything else, or a stop while sending: closed, and the driver may be tried again. Uses: Driver app gateway, Ride database.
  - **Time limits.** Every 200 ms, by database time: closes offers 10 s after their 202 and bars that driver from the ride; ends rides still searching 62 s after they were made as no_driver, closing their offer. Limits missed while stopped are met at start. Uses: Ride database.
  - **Charger.** Claims unsent charges, side by side and apart from offers. Posts each with the chargeId stored at drop-off, 5 s limit. 201: marks the ride charged. Anything else: again after 2 s, same chargeId, for as long as it takes. Leaves a heartbeat. Uses: Payment provider, Ride database, Work list.

### 8. Driver app gateway (External API)

Outside party at DRIVER_GATEWAY_URL. Passes offers to drivers' phones. May be slow, fail or be away.

- Settings: Category: Generic; Provider: Unspecified.
- Reached by: Dispatcher.

### 9. Payment provider (External API)

Outside party at PAYMENTS_URL. Charges a rider; the same chargeId again is safe. May be slow, fail, charge without answering, or be away.

- Settings: Category: Generic; Provider: Unspecified.
- Reached by: Dispatcher.

## Links

Every link is on the private network. A solid line is a request the caller waits for; a dotted line is work handed over without waiting.

| # | From | To | What passes along it | Protocol | Kind | Use |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | User, through the action Ride and drive | Front door | (an entry carries no text) | none shown | Request, waits | entry |
| 1 | Front door | Ride API | All routes but position reports | HTTP | Request, waits | calls |
| 2 | Front door | Position intake | POST /drivers/{id}/position | HTTP | Request, waits | calls |
| 3 | Ride API | Ride database | Reads and writes drivers, rides, offers and charges | SQL | Request, waits | writes (owner) |
| 4 | Ride API | Position store | Reads a driver's zone and a zone's recent drivers | Redis | Request, waits | reads |
| 5 | Ride API | Work list | Adds work in the same transaction, then NOTIFY | Messaging | Asynchronous, does not wait | publishes |
| 6 | Work list | Dispatcher | Wakes on NOTIFY and looks every 200 ms | Messaging | Asynchronous, does not wait | consumes |
| 7 | Position intake | Position store | Writes the newest reports in a batch every 100 ms | Redis | Request, waits | writes (owner) |
| 8 | Dispatcher | Ride database | Claims work; records offers, time limits and charges | SQL | Request, waits | writes (owner) |
| 9 | Dispatcher | Position store | Reads who reported from a zone in the last 10 s | Redis | Request, waits | reads |
| 10 | Dispatcher | Driver app gateway | POST /offers, 2 s limit, never sent twice | HTTP | Request, waits | calls |
| 11 | Dispatcher | Payment provider | POST /charges, the same chargeId until a 201 | HTTP | Request, waits | calls |

Inside the tiles, each module's lines follow its tile's links:

- Ride API / Driver routes → Position store, Ride database.
- Ride API / Ride routes → Position store, Ride database, Work list.
- Ride API / Offer answers → Ride database, Work list.
- Ride API / Health → Position store, Ride database.
- Position intake / Position reports → Position store.
- Dispatcher / Offer matcher → Position store, Ride database, Work list.
- Dispatcher / Offer sender → Driver app gateway, Ride database.
- Dispatcher / Time limits → Ride database.
- Dispatcher / Charger → Payment provider, Ride database, Work list.

## Who may write what

- The Ride database belongs to the Ride API. The Dispatcher is declared to share the Ride API's ownership, so both links into the database write.
- Declared table access in the Ride database:

| Table | Ride API | Dispatcher |
| --- | --- | --- |
| `drivers` | SELECT, INSERT, UPDATE | SELECT, UPDATE |
| `rides` | SELECT, INSERT, UPDATE | SELECT, UPDATE |
| `offers` | SELECT, UPDATE | SELECT, INSERT, UPDATE |
| `refusals` | INSERT | SELECT, INSERT |
| `charges` | SELECT, INSERT | SELECT, UPDATE |
| `heartbeats` | SELECT | SELECT, INSERT, UPDATE |

- The Position store belongs to Position intake, the only tile that writes it. The Ride API and the Dispatcher read it.
- The Work list belongs to the Ride API, which publishes to it. The Dispatcher consumes from it.

## Settings

One setting was chosen: the Front door's **Gateway product: Envoy**. Every other setting is the value Munkee gives a new tile, and was left because it fits or because Munkee does not let it be changed (see the last section):

- Front door: Exposure: Public; Routing: Path prefix; Gateway product: Envoy; Execution: Docker.
- Ride API: Language: TypeScript; Exposure: Internal; Front door: Required; Execution: Docker.
- Position intake: Language: TypeScript; Exposure: Internal; Front door: Required; Execution: Docker.
- Ride database: Engine: Unspecified; Provider: Unspecified.
- Position store: Engine: Unspecified; Provider: Unspecified.
- Work list: Mode: Work queue; Provider: Unspecified.
- Dispatcher: Language: TypeScript; Execution: Docker.
- Driver app gateway: Category: Generic; Provider: Unspecified.
- Payment provider: Category: Generic; Provider: Unspecified.
- Every link: security Private network; protocol and kind as in the table above; no timeout or retry setting.
- Every module: kind Custom, which has no settings.

## What Munkee could not show

1. **Two kinds of caller.** Munkee has one user, one action per lane, and one entry per tile. Riders, drivers and anyone reading a zone's count are therefore the one User with the one action, and reads and writes enter together.
2. **The products of the ready-made parts.** The catalogue has an Engine and a Provider for a database and a cache but refuses to set them, so both read Unspecified. The design means: Ride database is PostgreSQL, self-hosted, one container; Position store is Redis, self-hosted, one container, standalone, with no eviction, no expiry and no persistence. Only the tile texts say so.
3. **Copies.** The catalogue has minimum and maximum replicas but refuses to set them. The design means: Ride API, Position intake and Dispatcher each run as 1, 2 or 4 copies, every copy alike; Front door, Ride database and Position store are one container each. At four copies that is 15 containers (1 + 4 + 4 + 4 + 1 + 1). The Work list and the two outside parties are not containers.
4. **The Work list is not a part of its own.** In Munkee a worker takes its work only from a queue (or from a schedule in whole seconds that one copy runs), and a queue cannot link to the database that holds it. So the diagram has a Queue tile between the Ride API and the Dispatcher. In the design that tile is rows of the Ride database, and PostgreSQL NOTIFY is only a wake-up: one may be lost without harm, because the Dispatcher also looks every 200 ms. The tile's Mode and Provider settings mean nothing more than that.
5. **Time limits and retries on links.** Munkee refuses to set a link's timeout and retry, and its retry stops at 10 tries. They are in the link labels and module texts only: 2 s for an offer to the gateway and never a second send of the same offerId; 5 s for a charge and a new try every 2 s without end.
6. **The Front door's routes.** A Gateway's Routing is Path prefix or Host name. The real rule is by method and path pattern: `POST /drivers/{id}/position` goes to Position intake; everything else, `GET /healthz` included, goes to the Ride API. The diagram shows this only as the two link labels.
7. **"Front door: Required"** on the Ride API and Position intake is what Munkee gives a new service, and it cannot be changed on an internal one. Here it means only that they publish no port and are reached through the Front door. No stamp is signed or checked.
8. **Settings of the outside parties.** Category and Provider cannot be set, so the Payment provider reads Generic although the catalogue has Payments.
9. **What is inside the stores.** Munkee has no columns, keys or indexes. The Ride database's tables appear by name with the operations each tile may run on them; the Position store's contents appear only in its text.
10. **Texts in the picture.** `diagram.png` (the Detailed view) shows tiles, kinds, modules and lines. The tile texts, module texts and link labels are in `blueprint.json` and above.
11. **Leftovers in the blueprint.** Blueprint version 2 refuses this design (422), so `blueprint.json` is version 3. Its `generation`, `readiness`, `findings`, `unresolvedRequirements` and `templateAvailability` sections, and the words stub and template in them, come from a code generator Munkee no longer has. They say nothing about this design.
