# Decisions made while drawing

Each line settles something the three files do not settle.

- DRAW | NEEDED: what undo or take answers for a payment id that was never sent | MISSING FROM: ROUTES.md | CHOSE: 404
- DRAW | NEEDED: what PUT /cards answers when the same card comes again with another limit | MISSING FROM: ROUTES.md | CHOSE: 200, and the first limit stays
- DRAW | NEEDED: whether the third velocity decline is answered `velocity` or `blocked` | MISSING FROM: ROUTES.md | CHOSE: `velocity`; `blocked` starts with the card's next payment
- DRAW | NEEDED: whether a payment declined for an unknown card keeps that answer once the card exists | MISSING FROM: ROUTES.md | CHOSE: yes; every decision is stored under its payment id, unknown cards included
- DRAW | NEEDED: whether blocking a card stops undo or take of its approved payments | MISSING FROM: ROUTES.md | CHOSE: no; a block changes later decisions only
- DRAW | NEEDED: for how long a repeated request must still get its first answer | MISSING FROM: BRIEF.md | CHOSE: for good; the payment or card row is the memory and no row is deleted
- DRAW | NEEDED: how long payments and cards are kept at all | MISSING FROM: BRIEF.md | CHOSE: for good (about 2.5 GB a day at 100 payments a second)
- DRAW | NEEDED: whether a burst multiplies undo and take as well as decisions, and whether lookups rise with it | MISSING FROM: BRIEF.md | CHOSE: sized for 1,000 decisions and up to 1,000 undo or take a second for 20 s, lookups staying at 1,000 a second
- DRAW | NEEDED: how lookups are split between cards, payments and shops | MISSING FROM: BRIEF.md | CHOSE: any mix; every lookup is one single-row read, and a shop's answer is cached 1 s
- DRAW | NEEDED: whether an overloaded service should answer late or refuse | MISSING FROM: GROUND_RULES.md | CHOSE: wait at most 100 ms for a place at the front door, then 503
- DRAW | NEEDED: what "every part is ready" means for /healthz when a part has several copies | MISSING FROM: GROUND_RULES.md | CHOSE: every copy that Docker's DNS lists for each own part answers ready, and both PostgreSQL containers are up; a stopped copy that is gone from DNS does not count against it
- DRAW | NEEDED: whether /healthz is not-200 while the bank is away | MISSING FROM: GROUND_RULES.md | CHOSE: no; the bank is not a part, and the service keeps its promises without it
- DRAW | NEEDED: how the tester makes copies and how the front door finds them | MISSING FROM: GROUND_RULES.md | CHOSE: compose scaling of one service name; the front door reads all addresses of that name from Docker's DNS and holds up to 4 places
- DRAW | NEEDED: whether Docker should restart a stopped container by itself | MISSING FROM: GROUND_RULES.md | CHOSE: no restart policy; the tester starts it again, and own parts never exit because a store or the bank is away
- DRAW | NEEDED: how long a part may take to finish what it has when told to stop | MISSING FROM: GROUND_RULES.md | CHOSE: 5 s (stop_grace_period), with nothing depending on it
- DRAW | NEEDED: how slow a "slow" bank may be before a call is given up | MISSING FROM: ROUTES.md | CHOSE: 5,000 ms for one call, then the same id is sent again
- DRAW | NEEDED: whether any answer from the bank other than 201 ever ends a payout or notice | MISSING FROM: ROUTES.md | CHOSE: never; it is sent again without end, and nothing is set aside
- DRAW | NEEDED: whether lookups are answered or refused while the primary database is down | MISSING FROM: ROUTES.md | CHOSE: answered from the replica, which holds everything but the last instants before the stop
- DRAW | NEEDED: whether lookups are answered or refused while the replica is down or behind | MISSING FROM: BRIEF.md | CHOSE: answered from the primary through 2 connections for each copy; beyond that refused with 503, so that looking cannot slow deciding
- DRAW | NEEDED: the processor and memory of a container, which the rules say a trial will settle | MISSING FROM: GROUND_RULES.md | CHOSE: sized for the stated half core and 1 GB; every pool and limit is given as a number so it can be changed in one place
- DRAW | NEEDED: what a malformed body gets | MISSING FROM: ROUTES.md | CHOSE: 400, with no further guarding, since callers send only what the routes describe
