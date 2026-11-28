# A card payments service: brief

Build the back end that decides, for a card company, whether each card payment goes through. Shops
ask it to approve payments, it watches for misuse, and it pays the shops through a bank. This page
says what it must do. It does not say how to build it: that is yours to decide.

## What people can do

- **A shop asks to approve a payment** on a card. The service answers "approved" or "declined"
  almost at once, with the reason for a decline.
- **A payment is declined when** the card is unknown, the card is blocked, the card already has
  five approved payments in the last minute, or the amount is more than the card has left.
  Otherwise it is approved, and the card has that much less left.
- **A shop can undo an approved payment** before taking the money. The card gets the amount back.
- **A shop takes the money.** The service then pays the shop through the bank, an outside party,
  once for each payment taken.
- **Misuse blocks a card.** The third time a card is declined for being used too often, it is
  blocked for good, and the bank is told once.
- **Everyone can see where things stand.** A card shows what it has left and whether it is
  blocked. A payment shows its state. A shop shows the total approved for it and the total it
  has been paid.

## What it must cope with

- **The usual traffic.** About 100 payments a second on 20,000 cards, and ten times as many
  lookups of cards, payments and shop totals. A burst is ten times the payments.
- **Decisions are fast and right.** Each answer comes within a tenth of a second and is the one
  the rules give. The same request sent twice gets the same answer and counts once.
- **Money always adds up.** A card never goes over its limit, even when many payments on it
  arrive at the same instant. A shop's totals match its payments, and what it has been paid
  equals what the bank paid out for it.
- **Looking never slows deciding.** What a lookup shows may be a few seconds old. However many
  lookups there are, decisions stay as fast.
- **Busy shops.** One shop can receive half of all payments. Its totals stay as fresh as any
  shop's, and payments at it are decided as fast as any.
- **A slow bank.** The bank can be slow, fail or be away. Decisions stay fast meanwhile, and
  every payment taken is still paid once when the bank is back.
- Everything in `GROUND_RULES.md`: small containers, copies, parts stopping while in use, bursts.

## Not wanted

Card numbers and their protection, currencies, fees, refunds after the money is taken, disputes,
statements, sign-in, unblocking a card, and any other misuse rule than the two above.
