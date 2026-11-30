# Every number in the design

Three kinds. **Frozen** numbers can never change once the service holds data. **Bound** numbers
may be tuned only while the stated relation holds, because a guarantee rests on it. **Starting
values** are the architect's estimates for half-core, 1 GB containers at the brief's traffic;
nothing has been measured, and the builders should tune them in the trial.

## Frozen

| What | Value |
| --- | --- |
| Number of ledgers | 3 |
| Order of the ledger list | `ledger-0`, `ledger-1`, `ledger-2` are numbers 0, 1, 2 |
| Ledger number of a card | SHA-256 of the lower-case cardId text, first 4 bytes as an unsigned number, mod 3 |
| payoutId | UUID version 5 of the lower-case paymentId text, namespace `6f1d3c5a-8b7e-4c2d-9a41-0e5b7c9d2f10` |
| blockId | UUID version 5 of the lower-case cardId text, namespace `b2a94e07-3d18-4f6a-8c55-71e0a4d9c3b6` |

The lock number of a card (bytes 8 to 15 of the same SHA-256) must be the same in every running
decide copy, which it is when they are built from one codebase. It may change between builds.

## Bound

| What | Value | Must stay |
| --- | --- | --- |
| lookup: a ledger is fresh for cards and payments | last good pull began under 1.5 s ago | under 2 s, with room for a slow moment |
| lookup: a ledger is fresh for shops | last good pull began under 4 s ago | under 5 s, likewise |
| lookup: time between pulls | 200 ms | several times smaller than 1.5 s, so one failed pull refuses nothing |
| relay: length of a claim | 15 s | longer than one bank try |
| relay: one bank try | 10 s | try + longest retry delay + drain well under 60 s |
| relay: longest retry delay | 2 s | same |
| decide: longest wait before a request is begun | 75 ms | under the 100 ms limit |
| ledger: longest statement, longest lock wait, longest idle in a transaction | 2 s, 0.5 s, 5 s | short enough that a stuck client frees its card locks in seconds, and that waiting for a stuck lock holds a lane up only briefly |
| The `velocity` rule: approved payments counted, window, declines until blocked | 5, 60,000 ms, 3 | as `ROUTES.md` says |

## Starting values

**door**

| What | Value |
| --- | --- |
| Places kept for copies of each service | 8 |
| Asking the name service | every 1 s |
| Probe of `/live` | every 300 ms, out after 2 misses, in after 1 hit |
| Requests in hand per copy | 256 |
| Longest wait for a free place | decide 50 ms, lookup 100 ms |
| Connect to a copy | 200 ms |
| Copy's time to answer | 2 s |
| Tries on another copy after a broken connection | 1 |

**decide**, per copy

| What | Value |
| --- | --- |
| Lanes per ledger | 2 |
| Requests per group | up to 64 |
| Waiting list per lane | 256 |
| Connections per ledger | 3 (two lanes, one for finding payments) |
| Ids per finding question | up to 100 |
| Payment finder size | 200,000 payments |
| Connect to a ledger | 500 ms |
| Trying a ledger that is down | every 250 ms |

**lookup**, per copy

| What | Value |
| --- | --- |
| Connections per ledger | 2 (pulls, capped reads) |
| Payments kept in the view | 500,000 |
| Capped read: how often, how many ids | every 50 ms, up to 50 per ledger |
| Capped read: ids waiting, longest wait | 500, 150 ms |
| `/healthz`: time for each `/ready`, reuse of the result | 300 ms, 250 ms |

**relay**, per copy

| What | Value |
| --- | --- |
| Connections per ledger | 2 (claims, recordings) |
| Looking for owed rows | every 250 ms, at once after a full claim |
| Bank calls in flight | 64; 4 after 5 failed tries in a row, until the next `201` |
| Retry delay | 0.25 s, doubling, at most 2 s |
| Payouts recorded per transaction | up to 64 |

**ledger**

| What | Value |
| --- | --- |
| Most connections | 60 |
| Shared memory for data | 256 MB |
| Time between checkpoints | at most 60 s |
| Dead connection noticed | within about 10 s |
| Stripe numbers | 0 to 255 |

## Sizes the design counts on

| What | Counted on | Why it matters |
| --- | --- | --- |
| Cards | 20,000, as the brief says | Every lookup copy holds all of them in memory, and a first pull brings them all. Many times that number would need the first pull to be taken in pieces. |
| Shops | up to about 10,000 | Every lookup copy holds every shop's sums per ledger. Each shop costs about a dozen small rows per ledger. |
| Payments | no upper end | Ledgers keep all. Lookup keeps the latest 500,000 and fetches older ones under the cap. Nothing in an own part grows with the total. |
| Amounts and sums | up to 2^53 − 1 cents | Exact in TypeScript numbers. |
| Containers at four copies | 16: 1 + 4 + 4 + 4 + 3 | The ground rules' limit, used in full. |
| Connections per ledger at four copies | about 28 | Under the 60 allowed. |
