# Routes: card payments (the same for every build)

Bodies are JSON. Ids are UUIDs chosen by the caller. Amounts are whole cents above zero. Callers
send only what this page describes, so a build need not guard against anything else. The bank,
an outside party, is reached at `BANK_URL`.

Every route answers within 200 ms unless it gives a shorter time. A `GET` may show things as they
were up to 2 seconds ago, and answers `404` for a card or payment never sent. Every other request
goes by things as they are: a request that has been answered counts for every request sent after
it.

## Cards

- `PUT /cards/{cardId}` `{"limit": <cents>}` → `201`. The same again → `200`.
- `GET /cards/{cardId}` → `200 {"limit": <cents>, "available": <cents>, "blocked": <bool>}`.
  `available` is the limit less every approved payment that was not undone.

## Payments

- `PUT /payments/{paymentId}` `{"cardId": "...", "shopId": "...", "amount": <cents>, "at": <ms>}`
  → `200 {"decision": "approved"|"declined", "reason": <null or the reason>}` within 100 ms.
  `at` is the caller's clock in milliseconds. It rises with each new payment on a card. The same
  `paymentId` again gets the same answer and counts once. The first rule that applies decides:
  1. `unknown_card`: there is no such card.
  2. `blocked`: the card is blocked.
  3. `velocity`: the card already has 5 approved payments with an `at` later than this `at`
     minus 60,000 ms. Payments undone later still count.
  4. `insufficient_funds`: the amount is more than `available`.
  5. Otherwise it is approved and `available` falls by the amount.
- The third `velocity` decline on a card blocks it, for good.
- Payments on one card that cross, one sent before the other is answered, may be decided in
  either order. The answers must be the ones the rules give for the order taken.
- `POST /payments/{paymentId}/undo` → `200` for an approved payment not taken: `available` rises
  by the amount. Again → `200`, nothing changes. `409` for a declined or taken payment.
- `POST /payments/{paymentId}/take` → `202` for an approved payment not undone. Again → `202`,
  nothing changes. `409` for a declined or undone payment.
- When an undo and a take cross, one gets its success and the other `409`.
- `GET /payments/{paymentId}` → `200 {"decision": "...", "reason": <null or the reason>, "state": "..."}`.
  States: `approved`, `declined`, `undone`, `taken`, `paid`.

## Paying the shop

- After a payment is taken, the service sends `POST {BANK_URL}/payouts`
  `{"payoutId": "<a UUID the service chooses>", "paymentId": "...", "shopId": "...", "amount": <cents>}`.
  `201` means paid. Any other answer, or none, means not known: send it again. The same
  `payoutId` again is safe, however often. A second `payoutId` for one payment pays the shop
  twice.
- The payment is `paid` only after a `201`: within 10 seconds of being taken while the bank
  answers at once, and within 60 seconds of the bank answering at once again after it was slow,
  failing or away.
- `GET /shops/{shopId}` → `200 {"approved": <cents>, "paid": <cents>}`. `approved` is the sum of
  the shop's approved payments that were not undone. `paid` is the sum of its payouts the bank
  answered with `201`. Each may be up to 5 seconds behind, not 2. A shop never named shows zeros.

## Blocking

- When a card is blocked, the service tells the bank with `POST {BANK_URL}/blocks`
  `{"blockId": "<a UUID the service chooses>", "cardId": "..."}`. `201` means told. Answers,
  repeats and time limits are as for a payout. A second `blockId` for one card tells the bank
  twice.

## After a part stops and starts again

`GET /healthz` is `200` within 90 seconds of the container starting again. Within 60 seconds
after that, everything accepted before and during the stop has happened, once, and every read
is right again.
