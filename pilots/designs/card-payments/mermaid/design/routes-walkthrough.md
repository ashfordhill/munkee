# Every route, step by step

Link numbers (L1 and so on) are those of the diagram in `architecture.md`. The rules applied
inside the ledger transaction are the tables in `ledger.md`. "The transaction" always means the
one shape described there.

In every write route below, a `503` can come instead of the answer shown, from the door (no copy
free in time) or from decide (lane full, waited 75 ms, ledger down, commit outcome not known).
The caller sends the request again, and because of rule 3 it counts once.

## `PUT /cards/{cardId}`

1. Caller to door (L1). Door picks a decide copy by the path (L2).
2. decide works out the card's ledger number and lock number, and puts the request in that
   ledger's lane for that card.
3. The lane's next transaction (L10) takes the card's lock, reads the card, and writes it if it
   is not there.
4. After the commit: `201` if it was written, `200` if it was there.
5. Within about 200 ms each lookup copy's next pull (L15) brings the card into its view. Until
   then `GET /cards/{cardId}` may still say `404`, which the routes page allows.

## `PUT /payments/{paymentId}`

1. Caller to door (L1), door to a decide copy (L2).
2. decide works out ledger and lock number from the `cardId` in the body, and puts the request
   in that ledger's lane for that card.
3. The lane's next transaction, for the whole group:
   - takes the card locks (L10);
   - reads the cards (L10) and any existing rows for the group's paymentIds (L11);
   - for this request: a row exists, so the answer is the stored one and nothing is written; or
     no row, so the rules decide: `unknown_card`, `blocked`, `velocity`, `insufficient_funds`,
     approved;
   - writes the payment row (L11); for an approval the card's new `available` and recent `at`s
     (L10) and the shop's approved sum (L12); for a `velocity` decline the card's count, and on
     the third the block and its owed row (L10, L14);
   - commits.
4. After the commit: `200` with decision and reason. decide puts the payment in its finder (L9).
5. Two payments on one card that cross: if they reach one copy they share a lane and are decided
   in arrival order, in one group or in two. If they reach two copies, the card lock puts one
   transaction first. Either way each is decided on the card as the one before left it.

Expected time at usual traffic: a few milliseconds in the door and in decide, two or three round
trips to the ledger and one disk flush. Ten to twenty milliseconds in all against a limit of 100.

## `POST /payments/{paymentId}/undo`

1. Caller to door (L1), door to a decide copy (L2), usually the one that decided the payment.
2. decide finds ledger and card: from its finder (L9), else by asking all three ledgers (L11).
   Found nowhere: `404`, or `503` if a ledger could not be asked.
3. The request goes into that ledger's lane for that card. The transaction takes the card lock
   and reads the payment and the card.
4. `approved`: state to `undone` (L11), `available` up (L10), shop's approved sum down (L12),
   commit, `200`. Already `undone`: `200`. `declined`, `taken` or `paid`: `409`.

## `POST /payments/{paymentId}/take`, and paying the shop

1. As undo, steps 1 to 3.
2. `approved`: state to `taken` (L11) and a `payouts_owed` row (L13) in the same transaction,
   commit, `202`. Already `taken` or `paid`: `202`. `declined` or `undone`: `409`.
3. Within 250 ms a relay copy claims the owed row (L19) and sends the payout to the bank (L23)
   with the payoutId computed from the paymentId.
4. Bank answers `201`: relay records it (L21, L22, L19): payment to `paid`, shop's paid sum up
   by the amount, owed row removed, one transaction.
5. Anything else: the row is freed and tried again with the same payoutId, by this copy or
   another, until a `201`.
6. Within about 200 ms of step 4 the lookup copies' pulls (L16, L17) bring the new state and the
   new shop sums into their views.

## A card is blocked, and the bank is told

1. The third `velocity` decline of a card, in its deciding transaction: `blocked` is set (L10)
   and a `blocks_owed` row written (L14). The answer to that payment is still `velocity`.
2. Every later payment on the card is declined `blocked`.
3. A relay copy claims the row (L20), sends the block to the bank (L23) with the blockId
   computed from the cardId, and on `201` marks the row told (L20). Other answers: as a payout.

A card is blocked once, under its lock, so there is one owed row and one blockId per card.

## `GET /cards/{cardId}`, `GET /payments/{paymentId}`, `GET /shops/{shopId}`

1. Caller to door (L1), door to the lookup copy with the fewest requests in hand (L3).
2. lookup answers from its view (L18) if the ledgers that the answer rests on are fresh enough:
   the card's ledger for a card, the payment's ledger for a payment, all three for a shop.
   Otherwise `503`.
3. A payment not in the view goes through the capped read (L17): `200` if a ledger has it,
   `404` if all three say no, `503` if that cannot be known or the cap is reached.

No ledger is touched in step 2. That is why the number of `GET`s cannot slow a decision.

## `GET /healthz`

1. Caller to door (L1), door to a lookup copy (L3).
2. The copy lists the running copies of the three own services (L5) and asks each `/ready`
   (L6, L7, L8).
3. `200` if every service has a copy and every copy said `200`. Otherwise `503`.
