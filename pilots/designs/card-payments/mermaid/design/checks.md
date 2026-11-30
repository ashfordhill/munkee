# How to know a build is right

For whoever writes the build plan: these are the things a finished build must show, and the
situations it must be tried in. The stand-in bank in `practice/outside.mjs` never fails, so the
build needs its own stand-in that can be slow, fail, do the work without answering, and go away,
and that records every payoutId and blockId it is sent.

## Always true once traffic has stopped and everything owed has gone out

Each can be checked by reading the three ledgers directly and comparing with what the routes
show and what the stand-in bank recorded.

1. **Cards.** For every card, `available` = `limit` − the amounts of its payments in state
   `approved`, `taken` or `paid`. It is never below zero.
2. **Blocks.** A card is blocked exactly when it has three payments declined for `velocity`, and
   exactly then it has one `blocks_owed` row. No card has more than three such declines.
3. **Shops.** For every shop, the approved sums over all its rows in all ledgers = the amounts of
   its payments in state `approved`, `taken` or `paid`. The paid sums = the amounts of its
   payments in state `paid`.
4. **Owed.** The payments in state `taken` are exactly the payments with a `payouts_owed` row.
   When all is quiet and the bank is well, there are none.
5. **The bank.** Every payoutId the bank saw is the computed id of a payment that was taken. No
   payment has two payoutIds. The amounts the bank answered `201` for, per shop, equal what
   `GET /shops` shows as paid. The same for blocks and blockIds.
6. **Answers.** Every paymentId has one row, and every answer ever given for it matches that
   row. A state never moved backwards.
7. **Reads.** Every lookup copy, asked directly, shows what the ledgers hold.

## Situations to try

Each at one, two and four copies of the own parts.

**The rules**

- Each decline reason in its turn, in the order of the routes page, on cards set up for it.
- The sixth payment inside a minute is declined `velocity`; the same payment with an `at` just
  past the minute is approved. Undone payments still count toward the five.
- The third `velocity` decline answers `velocity`; the next payment answers `blocked`; the bank
  gets one block.
- Undo and take of a payment on a card that has since been blocked still work.
- Undo twice, take twice, undo after take, take after undo, both on a declined payment, both on
  a paymentId never sent.

**At the same instant**

- Fifty payments on one card at once, summing to more than the limit: the approved ones never
  sum to more than the limit, and the answers fit some order.
- The same payment sent ten times at once, and again later: one row, one effect, one answer.
- Undo and take of one payment at once, many times over: always one success and one `409`.
- The same card made twice at once: one `201`, one `200`.
- A payment and the making of its card at once: either `unknown_card` or decided on the new
  card, and repeats of that payment keep the first answer.

**Speed and load**

- Usual traffic for some minutes: 99 in 100 decisions inside 100 ms, other routes inside 200 ms.
- Usual traffic with half the payments at one shop: its payments are as fast as the rest, and
  its totals are as fresh.
- Usual payments with lookups raised until lookups are refused: decision times do not move.
- A burst of ten times the payments for 20 s: no wrong answer, nothing counted twice, refused
  requests succeed when repeated, times back to normal within a second or two of its end.
- A `GET` straight after a write is never more than 2 s behind (shops 5 s), and a `GET` is
  refused rather than older.

**Stops**, each under usual traffic, 30 s down, then started

- The door (started at once).
- One decide copy; the only decide copy.
- One lookup copy; the only lookup copy.
- One relay copy, while it has payouts in flight; the only relay copy.
- Each ledger in turn: during the stop, cards of the other two ledgers are served within their
  limits and nothing is answered wrongly; afterwards the seven checks above hold.
- After each: `/healthz` is `200` within 90 s of the start, and within 60 s more every request
  that was answered with success shows in the routes, once.

**The bank**

- Slow by several seconds; answering errors; doing the work without answering; away for a
  minute; each during usual traffic. Decision times do not move. Afterwards every taken payment
  is `paid`, the bank saw one payoutId per payment, and paid totals match.
- The bank comes back: everything owed is paid within 60 s.
- A relay copy stopped between the bank's `201` and the recording: the payment still ends
  `paid`, once.

**Copies**

- The count changed from one to two to four and back while traffic runs, with no restart of the
  ledgers: results stay right throughout.
- More copies carry more: the share of a burst that is refused falls as the count rises.

## Mistakes this design is easy to break with

A reviewer of the build should look for each of these by name.

- Reading the card before the lock is held, or in the same statement that takes it, or at a
  stricter transaction level than read committed.
- Answering before the commit has returned. Turning off forcing commits to disk.
- Not storing declined payments, or unknown-card payments.
- A random payoutId, or one made at send time and stored afterwards.
- One row per shop for totals, or totals added up from `payments` when asked.
- lookup reading a ledger to answer a card or shop `GET`, or answering from a view it has not
  just refreshed.
- lookup asking for "rows changed after the last one I saw" by a counter or a time, instead of
  by the stamp and the mark.
- Not starting afresh when a ledger's start time changes.
- relay holding a transaction open across a bank call, or keeping its to-do list in memory.
- relay adding to a shop's paid sum without the "was still `taken`" test.
- The door taking a copy out because a ledger is down, by probing `/ready` instead of `/live`.
- The door letting a 502 or 504 through to the caller.
- Any own part using the number of copies, a copy's name or address, or its own disk.
- Picking a ledger from the leading characters of a UUID.
