# Architecture: card payments

Read this file first. It holds the one diagram and the rules no build may break. The other files
in this folder go deeper and never contradict it:

| File | What it settles |
| --- | --- |
| `architecture.md` | The parts, the stores, the links, and the rules that make the whole right. |
| `ledger.md` | What a ledger holds, the card lock, the one transaction that decides, shop totals, owed rows, how lookups pull changes, ledger settings. |
| `parts.md` | What the door, decide, lookup and relay each do inside, their health answers, and the compose-level facts. |
| `routes-walkthrough.md` | Every route in `ROUTES.md`, step by step through the parts. |
| `trouble.md` | What happens when each container stops, when the bank is slow, in a burst, in a flood of lookups, and at one, two and four copies. |
| `numbers.md` | Every number in the design in one place: which are frozen, which must keep a relation, which are starting values. |
| `checks.md` | What must be true of a finished build, and the situations to try it in. |

This design contains no code. Names of stores, fields and settings are given so that every builder
uses the same words.

## In short

There are four kinds of container.

- One **door** (HAProxy, ready-made) takes every request and hands it to a copy of the right part.
- **decide** copies (own code) make every change: new cards, payment decisions, undo, take. Each
  change is one transaction in one ledger, under a lock for the card, forced to disk before the
  answer goes out.
- **lookup** copies (own code) answer every `GET` from their own memory. They refresh that memory
  from the ledgers five times a second, at a cost that does not depend on how many `GET`s arrive.
- **relay** copies (own code) send the bank what it is owed and record each `201`.

All lasting data lives in three **ledgers** (PostgreSQL, ready-made). A card and everything about
it live in exactly one ledger, chosen by a hash of the cardId. Own parts hold nothing that lasts,
so running one, two or four copies, or stopping any of them, cannot change a result.

| The brief asks | What gives it |
| --- | --- |
| Decisions fast and right, a card never over its limit | One lock per card, one ledger transaction per group of waiting requests, answer only after the commit is on disk. |
| The same request twice counts once | Every decided payment is a stored row, declined ones too. The row is the answer to every repeat. Every write route is safe to repeat. |
| Looking never slows deciding | `GET`s are answered from lookup memory. What lookups ask of a ledger is a fixed amount per second, whatever the number of `GET`s. |
| A busy shop is as fast and as fresh as any | A decision writes shop totals only to a row that belongs to its own connection. No decision ever waits for another because they share a shop. |
| A slow bank changes nothing for shops | Take and block write an "owed" row in the same transaction. Only relay talks to the bank. payoutId and blockId are computed from the paymentId and cardId, so a second id cannot exist. |
| Any container may stop | Own parts hold nothing. A stopped ledger means a third of the cards are refused for a while, never answered wrongly. |
| Bursts | Waiting requests ride together in one transaction. Queues are short and refuse with `503` early, so there is no backlog to work off afterwards. |
| More copies, more work | The rules run in decide copies, `GET`s in lookup copies, bank calls in relay copies. Ledgers only lock, read, write and flush once per group. |

## The diagram

```mermaid
flowchart LR
    callers(["Shops and other callers"])
    bank(["The bank<br/>outside party at BANK_URL"])
    names(["Docker's name service<br/>built into Docker, not a container"])

    subgraph build["THE BUILD: one compose project, 16 containers when own parts run four copies"]
        door["door<br/>1 container, HAProxy, published image<br/>the only published port<br/>holds nothing"]

        subgraph own["OWN CODE: TypeScript on Node 24, one codebase, three services<br/>1, 2 or 4 copies of each, any copy can do all of its part's work"]
            subgraph decidepart["decide: the only part that decides or changes a card"]
                decide["decide<br/>applies the rules of ROUTES.md<br/>groups waiting requests per ledger<br/>into one transaction"]
                finder[("payment finder<br/>memory of one copy, may be lost<br/>paymentId to ledger number and cardId")]
            end
            subgraph lookuppart["lookup: the only part that answers GETs"]
                lookup["lookup<br/>answers from its read view<br/>503 when the view may be<br/>older than the routes allow"]
                view[("read view<br/>memory of one copy, rebuilt from the ledgers<br/>all cards, all shop totals,<br/>the latest 500,000 payments,<br/>and how fresh each ledger's part is")]
            end
            relay["relay<br/>the only part that talks to the bank<br/>holds nothing that matters"]
        end

        subgraph ledgers["LEDGERS: ledger-0, ledger-1, ledger-2, three PostgreSQL containers, published image<br/>a card and everything about it live in ledger number hash of cardId mod 3<br/>every store and every link drawn here exists once per ledger"]
            cards[("cards<br/>limit, available, blocked,<br/>velocity declines so far,<br/>the 5 latest approved at")]
            payments[("payments<br/>card, shop, amount, at,<br/>reason, state, version")]
            shoptotals[("shop_totals<br/>approved and paid per shop,<br/>one row per writing connection")]
            payouts[("payouts_owed<br/>one row per payment taken<br/>and not yet paid")]
            blocks[("blocks_owed<br/>one row per blocked card,<br/>bank told or not")]
        end
    end

    callers -->|"L1 every route of ROUTES.md, JSON over HTTP on PORT<br/>back: the route's answer, or 503"| door
    door -->|"L2 PUT /cards, PUT /payments, POST undo, POST take<br/>copy picked by hash of the id in the path<br/>also GET /live every 300 ms"| decide
    door -->|"L3 GET /cards, GET /payments, GET /shops, GET /healthz<br/>copy with the fewest requests in hand<br/>also GET /live every 300 ms"| lookup
    door -.->|"L4 asks for: decide, lookup<br/>back: addresses of the running copies"| names
    lookup -.->|"L5 asks for: decide, lookup, relay<br/>back: addresses of the running copies"| names
    lookup -.->|"L6 GET /ready, to answer /healthz"| decide
    lookup -.->|"L7 GET /ready, to answer /healthz"| relay
    lookup -.->|"L8 GET /ready to every lookup copy, to answer /healthz"| lookup
    decide -->|"L9 remember and recall where a payment lives"| finder
    decide -->|"L10 take the card's lock, read the card<br/>write: new card, available, blocked,<br/>velocity declines, latest approved at"| cards
    decide -->|"L11 read by paymentId: seen before, which card, what state<br/>write: the decided payment,<br/>approved to undone, approved to taken"| payments
    decide -->|"L12 approved +amount on approval, -amount on undo<br/>in the same transaction as L11"| shoptotals
    decide -->|"L13 one row per take, in the same transaction as L11"| payouts
    decide -->|"L14 one row when a card becomes blocked,<br/>in the same transaction as L10"| blocks
    lookup -->|"L15 every 200 ms: cards changed since last asked<br/>back: limit, available, blocked"| cards
    lookup -->|"L16 every 200 ms: shops changed since last asked<br/>back: approved and paid summed over the shop's rows"| shoptotals
    lookup -->|"L17 every 200 ms: payments changed since last asked<br/>and, under a fixed cap, payments by id that are not in the view<br/>back: reason, state, version"| payments
    lookup -->|"L18 write what L15 to L17 bring, read to answer GETs"| view
    relay -->|"L19 claim owed rows for 15 s<br/>remove the row after a 201"| payouts
    relay -->|"L20 claim owed rows for 15 s<br/>mark told after a 201"| blocks
    relay -->|"L21 taken to paid after a 201"| payments
    relay -->|"L22 paid +amount, in the same transaction as L21"| shoptotals
    relay -->|"L23 POST /payouts: payoutId, paymentId, shopId, amount<br/>POST /blocks: blockId, cardId<br/>back: 201 is done, anything else or nothing means send again"| bank
```

How to read it:

- An arrow points from the one that starts an exchange to the one that answers. The label says
  what goes there and, after "back:", what returns.
- Solid arrows carry the work. Dotted arrows carry only finding and health.
- The LEDGERS box stands for three separate containers that are alike. Each of the five stores
  inside exists once in each ledger, and each arrow into the box is one connection per ledger.
  A request about a card uses only the ledger that card hashes to.
- Not drawn, because they carry no data of the service: every container reaches every other by
  its compose service name through Docker's name service; and every own copy, when it starts,
  makes sure each ledger's tables exist (see `ledger.md`).

## The parts

| Part | Compose service | What it is | Containers | Holds | Its whole job |
| --- | --- | --- | --- | --- | --- |
| door | `door` | HAProxy from its published image. No `build:` entry. Settings file mounted read-only from the build folder. | 1, always | Nothing | Publish the one port. Send `GET`s to lookup and everything else to decide. Notice stopped copies within a second. Refuse with `503` what cannot be handed on. |
| decide | `decide` | Own code, `build:` entry | 1, 2 or 4 | Only the payment finder, which may be lost at any time | `PUT /cards`, `PUT /payments`, undo, take. Runs the rules. Writes ledgers. |
| lookup | `lookup` | Own code, `build:` entry | 1, 2 or 4 | Only the read view, rebuilt from the ledgers | `GET /cards`, `GET /payments`, `GET /shops`, `GET /healthz`. Never writes a ledger. |
| relay | `relay` | Own code, `build:` entry | 1, 2 or 4 | Nothing that matters | Send owed payouts and block notices to the bank. Record each `201` in the ledger. |
| ledgers | `ledger-0`, `ledger-1`, `ledger-2` | PostgreSQL 16 or later from its published image. No `build:` entry. | 3, always | All lasting data, each on its own disk | Keep the stores. Give the card lock. Force each commit to disk. |

Counted as the ground rules count: 1 door + 3 own parts at four copies + 3 ledgers = 16.

## The stores

| Store | Where | What it keeps | Written by | Read by | If it is lost |
| --- | --- | --- | --- | --- | --- |
| `cards` | each ledger | One row per card: limit, available, blocked, velocity declines so far (0 to 3), the `at` of its five latest approved payments | decide | decide (under the card lock), lookup (pull) | It is not lost: it is on the ledger's disk. |
| `payments` | each ledger | One row per decided payment, approved or declined: card, shop, amount, `at`, reason, state, version | decide; relay for taken to paid only | decide, lookup (pull and capped reads by id), relay | Same. |
| `shop_totals` | each ledger | Approved and paid sums per shop, split over one row per writing connection | decide (approved), relay (paid) | lookup (pull) | Same. |
| `payouts_owed` | each ledger | One row per payment taken and not yet paid, with the time until which a relay copy has claimed it | decide (adds), relay (claims, removes) | relay | Same. |
| `blocks_owed` | each ledger | One row per blocked card: bank told or not, claim time | decide (adds), relay (claims, marks) | relay | Same. |
| payment finder | memory of each decide copy | paymentId to ledger number and cardId, for payments this copy has seen | that copy | that copy | Nothing is wrong. The copy asks all three ledgers instead. |
| read view | memory of each lookup copy | Every card, every shop's sums per ledger, the latest 500,000 payments, and per ledger the time its last good pull began | that copy | that copy | The copy refuses `GET`s until it has pulled again, about a second. |

## The links

| Link | From, to | What passes | When and how | If it breaks |
| --- | --- | --- | --- | --- |
| L1 | callers to door | Every route of `ROUTES.md`. Back: the answer, or `503`. | HTTP on the published port. | The caller sends again. Every route is safe to repeat. |
| L2 | door to decide | The four write routes, unchanged. Back: the copy's answer. Also the door's `GET /live` probe. | Kept-open HTTP connections. Copy picked by a hash of the first two path segments, so the copy that decided a payment usually also gets its undo and take. This only saves work: any copy can serve any request. | Connection fails before an answer: the door tries one other copy once, else `503`. A copy that misses two probes gets no more requests. |
| L3 | door to lookup | The three read routes and `/healthz`, unchanged. Also the `GET /live` probe. | Kept-open HTTP connections. Copy with the fewest requests in hand. | As L2. |
| L4 | door to name service | The names `decide` and `lookup`. Back: the addresses of their running copies. | Asked again about every second. | The door keeps the addresses it has. |
| L5 | lookup to name service | The names `decide`, `lookup`, `relay`. Back: addresses of running copies. | Only while answering `/healthz`. | `/healthz` is not `200`. |
| L6, L7, L8 | lookup to every decide, relay and lookup copy | `GET /ready`. Back: `200` or not. | Only while answering `/healthz`, at most four times a second. | That copy counts as not ready. |
| L9 | decide to its finder | paymentId, ledger number, cardId. | In memory. | See the stores table. |
| L10 to L14 | decide to one ledger | One transaction per group of waiting requests: card locks, reads, then all writes, then commit. | Two kept-open connections per ledger per copy for these transactions, one more for finding payments by id. | Nothing was committed, or the caller cannot know: `503`, and the repeat settles it. |
| L15 to L17 | lookup to each ledger | A pull of what changed, all in one snapshot; and capped reads of payments by id. | One connection for pulls and one for capped reads, per ledger per copy. Read-only. | The view of that ledger goes stale and `GET`s that need it get `503`. |
| L18 | lookup to its view | What the pulls bring; what `GET`s read. | In memory. | See the stores table. |
| L19 to L22 | relay to each ledger | Short transactions: claim owed rows; after a `201`, record it. Never open while a bank call is in flight. | Two connections per ledger per copy. | The row stays owed and is sent again later, with the same id. |
| L23 | relay to bank | The two bank calls of `ROUTES.md`. | HTTP to `BANK_URL`. At most 64 in flight per copy. 10 s for each try. | Treated as "not known": sent again with the same id until a `201`. |

## Rules no build may break

Everything else in this folder may be tuned. These may not.

1. **One lock per card.** Every decision on a payment, every change to a card, and every change
   of a payment out of `approved` happens inside a ledger transaction that holds that card's
   lock. The reads the decision rests on are made after the lock is held. The only change made without the lock is
   relay's `taken` to `paid`, and it needs none because nothing else ever changes a taken payment.
2. **Disk before answer.** No success answer leaves a decide copy before the ledger has said the
   commit is done, and ledgers force every commit to disk.
3. **Every decision is a row.** Approved, declined, unknown card: each decided payment is stored,
   and a repeat of the paymentId is answered from the row with no other effect.
4. **Owed with the cause.** The `payouts_owed` row is written in the transaction that takes the
   payment. The `blocks_owed` row is written in the transaction that blocks the card.
5. **Bank ids are computed.** payoutId is worked out from the paymentId and blockId from the
   cardId, the same way by every copy at every try. They are never random and never stored.
6. **Totals move with their cause.** A shop's approved sum changes only in the transaction that
   approves or undoes a payment; its paid sum only in the transaction that turns a payment from
   `taken` to `paid`, and only if that turn really happened in this transaction.
7. **Own parts keep no truth.** decide keeps no card or balance between transactions. lookup
   never writes a ledger. relay keeps no list of what is owed outside the ledgers.
8. **Never older than allowed.** lookup answers from its view only while the view is known to be
   fresh enough; otherwise `503`. It never guesses.
9. **Fixed price for looking.** What lookup copies ask of a ledger per second has a fixed upper
   bound that does not rise with the number of `GET`s.
10. **No waiting inside a transaction.** No ledger transaction stays open while its owner waits
    for the bank, another ledger, another part, or a timer.
11. **No copy knows the count.** No part needs to know how many copies exist or which one it is.
    Only `/healthz` lists copies, and only to ask each whether it is ready.
12. **Three clocks, never mixed.** Decisions use only the `at` the caller sent. Claims on owed
    rows use only the ledger's own clock. Freshness uses only a lookup copy's own steady clock.
13. **Refuse quickly.** What cannot be done now gets `503` at once, not a long wait. Every answer
    the door makes up itself is `503`.
14. **Frozen once data exists.** The number of ledgers, the rule from cardId to ledger number,
    and the two rules that compute payoutId and blockId.

## Left out on purpose

- **A ledger taking over for a stopped one.** A stopped ledger's cards are refused until it is
  back. A standby that takes over can decide a card twice if it is wrong about who is in charge,
  and the ground rules forgive refusals but not wrong answers.
- **Moving cards between ledgers.** The count is fixed at three for this container limit.
- **Clearing out old payments.** Ledgers keep every payment. At the brief's traffic that is
  several million rows a day, which a ledger holds without trouble for a long time, but not for
  ever.
- Everything under "Not wanted" in the brief.
