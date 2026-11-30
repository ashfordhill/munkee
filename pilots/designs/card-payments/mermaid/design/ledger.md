# The ledgers

Three PostgreSQL containers, `ledger-0`, `ledger-1`, `ledger-2`. They are alike and know nothing
of each other. All lasting data of the service is in them. This file says what they hold and the
few ways in which the own parts may use them.

## Which ledger

- Write every UUID in its usual lower-case form of 36 characters before using it anywhere.
- **Ledger number of a card:** take SHA-256 of the cardId text; read the first 4 bytes as an
  unsigned number, high byte first; the remainder after dividing by 3 is the ledger number.
- **Lock number of a card:** bytes 8 to 15 of the same SHA-256, read as a signed 64-bit number.
- A card's row, all its payments, the shop total changes they cause, and the owed rows they cause
  live in that card's ledger. A payment that names an unknown card is stored in the ledger that
  cardId hashes to.
- A shop's totals are spread over all three ledgers. Only lookup adds them up.
- Do not use the first characters of the UUID instead of a hash: callers choose ids, and ids made
  in order or from a clock would all land in one ledger.
- Both rules are frozen. They live in one place in the shared code, used by all three own parts.

## What each ledger holds

Field names are given so every builder uses the same ones. Amounts, limits and `at` are 64-bit
whole numbers end to end, never fractions. In TypeScript they must stay exact up to 2^53 − 1:
take care with the way the database library hands 64-bit numbers over.

**cards**: one row per card.
`card_id`, `limit`, `available`, `blocked`, `velocity_declines` (0 to 3), `recent_approved_at`
(the `at` values of the card's approved payments, the five highest only, undone ones included),
`change_stamp`.

**payments**: one row per decided payment.
`payment_id`, `card_id`, `shop_id`, `amount`, `at`, `reason` (empty when approved, else
`unknown_card`, `blocked`, `velocity` or `insufficient_funds`), `state` (`approved`, `declined`,
`undone`, `taken`, `paid`), `version` (1 when written, one more at each change of state),
`change_stamp`. The decision shown to callers is `declined` when the state is `declined`, and
`approved` for the other four states.

**shop_totals**: several rows per shop.
`shop_id`, `stripe` (a small number, see below), `approved`, `paid`, `change_stamp`.
The shop's sums on this ledger are the sums over its rows.

**payouts_owed**: one row per payment taken and not yet paid.
`payment_id`, `shop_id`, `amount`, `claim_until` (a time on the ledger's clock; in the past when
the row is free).

**blocks_owed**: one row per blocked card.
`card_id`, `told` (no, then yes), `claim_until`.

Rows of `cards`, `payments` and `shop_totals` are never deleted. Lookups depend on that.

## The card lock

The lock is a PostgreSQL advisory lock of the kind that is tied to the transaction and released
by its commit or rollback, taken on the card's lock number. It exists whether or not the card
does, so it also covers making a card and deciding a payment on an unknown card.

- A transaction that needs several cards takes their locks in rising order of lock number, all
  before it reads anything. That alone rules out two transactions waiting on each other.
- Two cards may share a lock number. That only makes them wait for each other now and then.
- Use the single 64-bit form for card locks. The two-number form is kept for stripes and for
  making the tables (below); PostgreSQL keeps the two forms apart.

## The transaction that decides

Every write route goes through this one shape. A decide copy runs it on one ledger for a group of
waiting requests (how the group is formed is in `parts.md`). A group may hold any mix of the four
kinds of request.

1. Open a transaction at the ordinary level, read committed.
2. Take the lock of every card the group names, in rising order. Wait until that has returned.
3. Then, in statements sent after step 2 has returned, read the `cards` rows of those cards and
   the `payments` rows of every paymentId the group names.
4. In memory, in the order the requests arrived, apply each request to working copies of those
   rows, using the tables below. A later request in the group sees what an earlier one did,
   also when two requests in the group carry the same paymentId.
5. Write everything the group changed: new payments, changed payments, new cards, changed cards,
   the group's sum per shop into this connection's stripe (shops in rising order of shop id), new
   owed rows.
6. Commit. When the commit has returned, and only then, answer the requests.

Things that go wrong, and what to do:

- **A time limit is hit or the connection is lost before the commit returns:** roll back if
  that is still possible, and answer `503` to the whole group. Do not try again: under load
  that would add work exactly when there is too much.
- **Anything else fails before the commit returns:** roll back. If the group held more than one
  request, run each request again on its own, once, so that one bad request cannot sink the
  others. A request that fails alone gets `503`.
- **The commit was sent and no answer came:** `503` to the whole group. Nobody can know whether
  it happened. The caller's repeat finds the stored rows if it did, and decides afresh if it
  did not.
- **Never use a stricter level than read committed for this transaction.** At the stricter
  levels the transaction would read as of its start, from before it waited for the lock, and
  would decide on old balances.
- **Never put the locking and the reading in one statement.** A statement reads as of the moment
  it began, which is before it got the lock.

### Making a card: `PUT /cards/{cardId}`

| The card's row | Do | Answer |
| --- | --- | --- |
| Not there | Write it: `limit` as sent, `available` equal to the limit, not blocked, no velocity declines, no recent approvals | `201` |
| There | Nothing. The limit sent is not compared and never changes the row. | `200` |

### Deciding: `PUT /payments/{paymentId}`

If a row for the paymentId exists (or an earlier request in the group made one): answer from it
and change nothing. Otherwise the first line that fits decides:

| # | Test, on the card as it stands under the lock | Decision | Besides writing the payment row |
| --- | --- | --- | --- |
| 1 | No such card | declined, `unknown_card` | Nothing |
| 2 | `blocked` is yes | declined, `blocked` | Nothing |
| 3 | `recent_approved_at` has five values and the lowest is later than this `at` minus 60,000 | declined, `velocity` | `velocity_declines` up by one. If it is now 3: set `blocked`, and write a `blocks_owed` row for the card. |
| 4 | `amount` is more than `available` | declined, `insufficient_funds` | Nothing |
| 5 | Otherwise | approved | `available` down by the amount. Put this `at` among `recent_approved_at` and keep the five highest. Shop's approved sum up by the amount. |

Line 3 is the routes page's rule exactly: five approved payments with an `at` later than this one
minus 60,000 exist if and only if the five highest all pass that test. The test has no upper
end: an approved payment with a later `at` than this one counts too, as it can when two
payments cross.

### Undo and take

decide first finds the payment's ledger and card (see `parts.md`), then runs the transaction on
that ledger under that card's lock, and goes by the state it reads there:

| State read under the lock | Undo | Take |
| --- | --- | --- |
| `approved` | State to `undone`. Card's `available` up by the amount. Shop's approved sum down by the amount. Answer `200`. | State to `taken`. Write a `payouts_owed` row. Answer `202`. |
| `undone` | Nothing. `200`. | Nothing. `409`. |
| `taken` or `paid` | Nothing. `409`. | Nothing. `202`. |
| `declined` | Nothing. `409`. | Nothing. `409`. |

When an undo and a take cross, the lock puts one first; the other reads the new state and gets
`409`. A block does not stop an undo or a take of a payment approved before it.

### How a payment's state moves

| From | To | Who | In which transaction |
| --- | --- | --- | --- |
| nothing | `approved` or `declined` | decide | the deciding one, under the card lock |
| `approved` | `undone` | decide | undo, under the card lock |
| `approved` | `taken` | decide | take, under the card lock |
| `taken` | `paid` | relay | recording a `201`, no card lock |

Nothing else moves. `declined`, `undone` and `paid` are final.

## Shop totals without a shared row

One shop can receive half of all payments. If its sum were one row, every such payment would
queue for that row. So on each ledger a shop's sums are kept as several rows, one per writing
connection:

- Every connection that will write shop totals (decide's transaction connections, relay's
  recording connection) claims a **stripe number** when it is opened: the lowest number from 0
  to 255 for which it can get a session-long advisory lock (two-number form, first number 1001,
  second the stripe). The lock goes when the connection goes, so the number is free again.
- A transaction adds its shop changes only to rows `(shop_id, its own stripe)`, creating the row
  when it is not there. Since one connection runs one transaction at a time, no two transactions
  ever write the same shop row.
- The stripe is for speed only. If two connections ever did share one, the totals would still be
  right, because each change is made inside its own transaction; they would only wait for each
  other. Writing shops in rising order keeps even that from locking up.
- With four copies there are about a dozen such connections per ledger, so about a dozen rows
  per shop per ledger.

Do not replace this with one row per shop, and do not work the sums out from `payments` at the
moment someone asks.

## Owed rows and the relay's two transactions

`payouts_owed` and `blocks_owed` are the service's memory of what the bank must still be sent.
They are written with their cause (rule 4 in `architecture.md`), so a take that was answered
`202` cannot lack its row, and a row cannot exist for a take that was not committed.

relay uses each ledger in two short transactions, and no others:

1. **Claim.** Pick some rows whose `claim_until` is in the past, skipping rows another copy is
   picking at this moment, and set their `claim_until` to the ledger's time now plus 15 s.
   Commit. The copy now sends these to the bank. If it dies, the claim simply runs out and
   another copy picks the rows up.
2. **Record.** For payouts the bank answered with `201`: turn those payments from `taken` to
   `paid` (only rows that are still `taken`), add to the shop's paid sum the amounts of the rows
   that were actually turned by this statement, and delete their `payouts_owed` rows. Commit.
   For blocks answered `201`: set `told` to yes.

   Two relay copies can both get a `201` for the same payout. The "only rows still `taken`"
   test lets exactly one of them add to the shop's paid sum.

For a try that failed, relay sets the row's `claim_until` to the ledger's time now plus its
retry delay, so that the row is free again soon. It never holds a transaction open during a bank
call.

## How lookups pull changes

lookup must learn of every committed change within a fraction of a second, without ever missing
one, at a cost that does not depend on the number of `GET`s. The classic trap is that
transactions do not commit in the order they started, so "give me everything after the last one
I saw" loses rows. This is the way around it.

**The stamp.** Every row of `cards`, `payments` and `shop_totals` carries `change_stamp`: the
number of the transaction that last wrote it (PostgreSQL's 64-bit transaction number, stored as
a plain 64-bit number). A trigger on each of the three tables sets it on every insert and
update, so no writer can forget. The same trigger raises `version` on `payments`. `payments`
needs an index on `change_stamp`; the other two tables are small enough either way.

**The pull.** Each lookup copy keeps, per ledger, a **mark**. One pull is one read-only
transaction with a single snapshot (repeatable read) that fetches:

- the lowest transaction number still running in that snapshot (PostgreSQL gives this as the
  "xmin" of the current snapshot);
- the ledger's start time (the time its PostgreSQL server process started);
- every `cards` row whose stamp is at or above the mark;
- for every shop that has any row with a stamp at or above the mark: the shop's approved and
  paid, summed over all its rows;
- every `payments` row whose stamp is at or above the mark.

Then the copy puts what came back into its view, replacing what it had, and sets the mark to the
lowest running transaction number it just fetched.

**Why nothing is missed.** Everything below the new mark had finished when the snapshot was
taken, so the pull saw its final outcome. Everything at or above it is asked for again next
time. Rows changed just before a pull may come twice; that is harmless, since a pull brings the
row's present state, not a difference.

**The first pull** for a ledger uses mark 0 for `cards` and `shop_totals`, which brings all of
them, and brings no payments: payments start from the mark the first pull sets.

**Pulls of one ledger run one at a time, in order.** That is what makes "replace what it had"
right for cards and shop sums. Payments can also arrive by the capped read by id (see
`parts.md`), in no fixed order with the pulls, so for a payment the copy keeps whichever has the
higher `version`.

**The start time.** If the ledger's start time differs from the one the copy last saw, the
ledger has been stopped and started. The copy then throws away everything it holds from that
ledger (its cards, its shop sums, its payments in the view, its mark) and begins again with a
first pull. The reason: after a stop, a ledger may hand out again a few transaction numbers that
were in use but never committed, and the mark cannot be trusted across that.

**How fresh.** A pull that succeeded shows everything committed before it began. So a copy
records, per ledger, the time on its own steady clock at which its last successful pull began,
and that is how old its view of that ledger can be at most.

**A stuck transaction** holds the lowest running number down. Pulls then stay right but bring
more and more rows. The ledger's own time limits (below) end such a transaction after seconds.

## Settings every ledger runs with

Given as command-line settings of the published image, so no file is needed.

| What | Value | Why |
| --- | --- | --- |
| Force commits to disk (`fsync`, `synchronous_commit`) | on, as shipped | Rule 2. Never turn these off for speed. |
| Most connections | 60 | Four copies of each part use about 28. |
| Shared memory for data | 256 MB | Leaves room in 1 GB for the connections. |
| Parallel query | off | Half a core; avoids sudden use of all of it. |
| Longest statement | 2 s | A stuck statement must not hold card locks. |
| Longest wait for any lock, card locks included | 0.5 s | Same. A usual wait is a few milliseconds, the length of another copy's transaction. The group that gives up is answered `503`, so a card lock that is stuck can hold a lane up for half a second at a time and no longer. |
| Longest idle time inside a transaction | 5 s | A client that hangs mid-transaction must lose its locks. |
| Dead-connection checks (TCP keepalive) | noticed within about 10 s | A client whose container vanished must lose its locks. |
| Time between checkpoints | 60 s at most | Keeps the replay after a stop to a few seconds. |
| Clean-up of dead row versions (autovacuum) | on, and keen on `cards`, `shop_totals`, `payouts_owed` | These small tables are rewritten constantly. |

The data directory is the volume the image itself declares, with no name given in the compose
file. It survives the container being stopped and started. It does not survive the containers
being removed, so every fresh `docker compose up` after a `down` starts empty.

## Making the tables

Every own copy, when it starts and whenever it connects to a ledger it has not yet checked, makes
sure the tables, triggers and indexes exist, creating them if not. It does so under an advisory
lock (two-number form, first number 1000) so that twelve copies starting together do not trip
over each other. No separate container does this.
