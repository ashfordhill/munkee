# Changes made to Munkee

Two, each one local commit in the copy at `munkee-studio`. Both lift a refusal on settings the
catalogue already defines; neither adds a tile kind, a module or a link.

## 1. A tile's optional numbers and choices are design settings

- **Commit:** `993a8c6` "A tile's optional numbers and choices are design settings"
- **What:** the optional settings each tile kind already lists (Minimum and Maximum replicas,
  Autoscale on, Request timeout and Concurrency limit on a service or gateway; Concurrency and
  replicas on a worker; Read replicas on a database; Cache lifetime, Topology and Eviction on a
  cache; Retention and Partitions on a queue; Cache redirects on a CDN) are normal settings in the
  inspector and in chat wherever no template or process consumes them. They are unset until chosen
  and can be cleared.
- **Why the design needed it:** the Ledger has one read replica, which is a container of its own
  and what keeps lookups from slowing decisions. Munkee refused "Read replicas", so the replica
  could only have been a sentence in a note. The same refusal covered the copies of each own part
  (1 to 4), each service's request time limit and requests at once, and the worker's 32 calls at
  once, which Munkee's own question about a service's limits asks for as settings.

## 2. The options of a module you write are design settings

- **Commit:** `5811e04` "The options of a module you write are design settings"
- **What:** a module that is declared as a Stub and cannot lead a template in its tile (a Data
  access, Event publisher or Event consumer that nothing generated uses, an External call) offers
  its own Options as normal settings: Pool size, Read routing, Statement timeout, Transactional
  outbox, Concurrency, Batch size, Retry limit, Circuit breaker. Modules a template covers, modules
  that lead a template, and the historical designs are unchanged.
- **Why the design needed it:** three facts of this design are exactly such settings, and Munkee
  refused all three: the Payments API's publisher has a transactional outbox, the Bank worker's
  call has a circuit breaker, and the Lookups API's reads are routed to the replica. Munkee's
  questions depend on them: without "outbox enabled" it asked what happens when the queue is away
  (a question that does not arise here) and never asked how long a saved message may wait; without
  "circuit breaker enabled" it never asked for the breaker's numbers. The pool sizes and statement
  time limits that its database question quotes are settings of the same kind.

## Checks

- `pnpm check` (lint, type checks, unit tests: 721 at the first commit, 724 at the second) and
  `pnpm --filter @munkee/web build` pass at each of the two commits.
- `pnpm test:e2e`, change 1: the full run had 84 of 87 pass; the 3 that failed pinned the old
  refusals (two page outlines, one "no such field" check), were updated, and passed when run
  again. They were not rerun as one full suite at that commit.
- `pnpm test:e2e`, change 2 (which contains change 1): the full run of 89 had 88 pass. The one
  failure, `connect.spec.ts` "removes a line from its menu", is a test this work does not touch;
  it failed waiting for the page to load, as `docs/follow-ups.md` describes for WSL, and passed
  when its file was run again.
- New tests: `optional-settings.test.ts`, `module-settings.test.ts`, `optional-settings.spec.ts`
  and one test in `module-authoring.spec.ts`. `docs/handoff.md` has an entry for each change.
