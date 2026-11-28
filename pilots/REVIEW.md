# Review of the drafts (hidden from builders)

A review on paper, 2026-11-28. Nothing was built or run, so every figure is untested. The changes
are in the files. This page says what changed, why, and what is left for the owner.

## All three pilots (`GROUND_RULES.md`, `TESTING.md`, the top of each routes page)

**Changed**

- **The front door was a hiding place.** It was never copied and never stopped, so a build with
  everything inside it lost nothing and collided with nothing. It is now restarted without
  warning, though not held down, and has the same small limit as every container.
- **Which containers are copied is now a rule:** every part with a `build:` entry. "Every part
  you made" could be read two ways, and four copies of a store would break it.
- **"Stopped" is now a kill, disk kept.** A polite stop lets a part save what it holds. The
  runner also overrides restart settings.
- **Wrong and late are apart.** `503` means "send it again". In a stop or a burst a build may
  refuse or be late, never be wrong or lose. The drafts counted late as wrong, so no build could
  score zero during a stop. A time limit is met by 99 results in 100; one slow answer is the
  machine's doing.
- **Each brief states its usual traffic** and what bursts. "Usual", "a fixed rate" and "steady
  use" were figures the tests would have invented. Ladders are fixed steps of it. Chance is
  gone: a fixed seed, "every fifth call" for "one in five", a fresh start for each test.
- **Stop tests** run at two copies and name the worst container. An average rewards a build for
  having more containers. A cap of 16 containers keeps the machine from being the limit.
- **"Seconds to clear" and "seconds until normal" are gone.** How often a build retries decides
  them, and that is a setting. Recovery is judged against the limits in the routes instead.
- **Outside parties may do the work and never answer.** Without that, a new id on each retry
  passes.
- **Hints removed.** The ground rules named "database, message broker, cache".
- **Fixed waits: none found.** The offer and ride time limits are rules, not stand-ins for work.
  The hidden rule now also forbids a test that sleeps before it looks.
- **Each routes page** gives 200 ms to routes that had no limit, says how far behind a read may
  be, and says callers send only what the page describes, so no build is judged on bad input.

**Left for the owner**

- Every figure: half a core, 1 GB, 16 containers, the usual traffic, the ladder steps.
- The front door: the builder's own, as now, or one the tester brings. And its limit, if the
  trial shows it caps the ladders.
- A fresh start for each test is slow where loading is slow, the social feed most of all.

## Ride dispatch

**Changed**

- **Who gets an offer, and the 1-second offer limit, are now in the routes.** Both were only in
  the brief, where no test may take a limit from.
- **The picture of drivers may be 2 seconds old** for position and online, never for busy or an
  open offer. Before, a right offer and a wrong one differed by a race.
- **Position reports may be lost in a stop.** Nothing said so, and it is the pilot's main choice.
- **Offers made exact:** a failed send closes the offer; no driver is offered one ride twice;
  `no_driver` falls between 60 and 65 seconds; a crossing accept may go either way.
- **Repeats** of cancel, pickup, drop-off and accept answer `200` again, so a caller can resend.
- **Cut:** `dropoffZone` and the `driverId` body of pickup and drop-off. Nothing shows them.
- **Checks:** added offer time while reports climb, the brief's first demand, which was not
  measured. The slow gateway answers in 1.5 seconds: at 3, every offer fails for every build.

**Left for the owner**

- Whether reports may be lost. If not, expect far lower rates from every build.
- Whether 2,000 reports a second pass one front door at half a core.

## Card payments

**This was the pilot where one process and one database would do well on every check.** A card's
history is five payments, nothing is read in volume, and the busy shop touched only payouts,
which come after the decision. A lock on the card's row gives every right answer.

**Changed**

- **Lookups outnumber payments ten to one** and must not slow decisions. No new route.
- **The busy shop now touches the decision.** A shop shows its approved total beside its paid
  total, so half of all decisions change one number. The count of payouts is cut.
- **Many payments on one card at the same instant,** not two. Either order is allowed, and the
  "five in a minute" rule is worded so the tester still knows how many of each answer to expect.
- **A decision counts everything answered before it was sent.** That makes "right" checkable
  from outside when there are copies.
- **Blocking is at once and for good,** on the third decline. "Within 5 seconds" left payments
  that could go either way. The five-minute window and unblocking are cut: they pressed on
  nothing.
- **Checks:** added decision time, decisions while lookups climb, and the busy shop on the
  decision ladder.

**Left for the owner**

- Whether it now presses enough. It is still the weakest of the three. If the trial shows one
  store still does well, add approvals that lapse when not taken: a time limit on every payment.
- Whether to bring back the five-minute window or unblocking.

## Social feed

**Changed**

- **A few people now follow two thousand.** With only big authors, putting a feed together on
  each read stays cheap at this size. Now each simple design fails one way.
- **Likes include take-backs, a thousand a second.** A person likes a post once, so 20,000 people
  cannot like one post thousands of times a second for more than a few seconds.
- **One rule for freshness:** a read may be 5 seconds behind, each change on its own. It covers
  feeds, `404` after a deletion and like counts, and says that older posts move up.
- **Cut sign-up.** `PUT /users` took a name that nothing ever showed.
- **Made exact:** ties in a feed go by id, lowest first; a mention is notified even if its post
  is deleted meanwhile.
- **Checks:** starting data is fixed. Added read time by number followed, and clean-up time
  after a deletion or an unfollow. Spread is read in the same 200 feeds for every build.

**Left for the owner**

- Loading is about 530,000 requests. If that is too slow in the trial, halve the people.
- Whether a thousand likes a second suits half-core containers.
