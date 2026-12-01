# Munkee

Successor to [Jeeves](https://www.github.com/ashfordhill).

## Updates

## Under Evaluation

![](.docs/build-planner.svg)

- Another lane will likely be experimented with in order to see what happens when Munkee diagrams are also provided with additional guardrails/specs to help formulate a generated build plan. And compare metrics of:
  - Munkee generated spec -> builder 
  - Munkee generated spec -> planner -> builder

### Questions

- Can we squeeze additional value out of diagrams for code accuracy/quality when prompting agents?
- Can we streamline [certain types of] language-agnostic testing if we know what the system looks like via diagram?

### AI Tool Usage Notes

Claude Code (CLI) is still king compared to Codex (CLI). I love Fable 5.2 but obviously I have to use it sparingly. I use Opus 5.5 at work within a proprietary agent but it's still not as good as Opus 5.5 with Claude Code, which I use for my projects here.

Especially for UI work, Claude is *extremely* superior, which is unfortunate because I have extra credits for OpenAI models. Maybe there is a way to make Codex better with proper tool enhancements.

### Limitations

I run out of Claude 5-hr and even 7-day usage caps quite often and I'm already on the Max subscription plan. Additionally, running these experimental builds (which are simpler than real builds), takes a while so I usually have to set up agents in the morning to run and again before I get to bed, when it comes to executing experiments.

Because of that, I'm not able to realistically repeatedly run builds over and over to shake out any 'this builder got lucky with its implementation' occurences, though I do plan on repeating builds at a later point in the project.

## Evaluations

Planned evals:

- ride dispatching (Uber-ish)
- quick card payments (Stripe-ish)
- social media posting/feeds

**Models:** the architect agents, which do the first of the two planning steps, were Fable 5.2. Everything else was Opus 5.5: builders at xhigh effort; the build planners, test suite authors and reviewers at high.

**Are the lessons converging?** Every lesson from a pilot is filed under a class of failure, such as growth, losing a part or overload ([the list](pilots/LESSONS.md)). The metric is how many new classes each pilot needs. Few means Munkee's questions are closing in on a finite set; many means whack-a-mole. So far: ride dispatch 4 (the first pilot, so all new), card payments 1, Version Z 0 (provisional). A design review added 2 more that no test has measured yet.

### Ride dispatch pilot (Uber): first results (2026-11-29)

> Human comments in quote notation like this

> Compiled by Fable 5.2, Claude Code. Some of these metrics are not great indicators for "is this a good system design?". I'm more curious why some metrics are performing better than others. Sometimes the reasons are trivial.

One [brief](pilots/ride-dispatch/BRIEF.md) for a ride dispatch back end went to two architect agents who could not see each other's work. Fresh builder agents built each design, and one hidden test suite ran on both builds, twice each.

- **Munkee build:** built from a Munkee diagram, its text version and generated guardrails. Guardrails are generic rules attached to the kinds of tile in the diagram, such as what a service does when it is full.
  - [The full Munkee output with the guardrails](pilots/designs/ride-dispatch/munkee/design/): the [text version of the diagram](pilots/designs/ride-dispatch/munkee/design/design.md) and the [guardrails](pilots/designs/ride-dispatch/munkee/design/guardrails.md).
- **Mermaid build:** built from a Mermaid drawing and whatever notes its architect chose to write.
  - [The Mermaid drawing](pilots/designs/ride-dispatch/mermaid/design/architecture.md) and [the architect's notes](pilots/designs/ride-dispatch/mermaid/design/).

**The Munkee design**

[![The Munkee diagram of ride dispatch](.docs/ride-dispatch-munkee.png)](.docs/ride-dispatch-munkee.png)

**The Mermaid design**

<a href=".docs/ride-dispatch-mermaid.png"><img src=".docs/ride-dispatch-mermaid.png" alt="The Mermaid drawing of ride dispatch" width="760"></a>

> This diagram is obviously very difficult to read for humans

### Results

The Mermaid build did better on most measures.

| Measure | Mermaid build | Munkee build |
| --- | --- | --- |
| Rule checks passed | 31 of 31 | 31 of 31 |
| Usual traffic answered in time | yes | yes |
| Position reports a second held | 8,000 | 2,000 to 4,000 |
| Ride requests a second held | 80 | 40 |
| Same, with every ride in one zone | 80 | none |
| Processor seconds per 1,000 rides | 33 | 47 |
| Position reports in time during a burst of ride requests | 100% | 26–34% |
| Median time from drop-off to charge | 61–108 ms | 29 ms |
| Requests late or failed while one copy is down | 0.3–3% | under 0.2% |
| Confirmed wrong results | 0 | 0 |

- **Conditions:** every container had half a processor core and 1 GB, and each service of a build's own code ran as 2 copies. Usual traffic was 2,000 drivers reporting their position once a second plus 20 ride requests a second.
- **One build per design:** this shows these two builds, not yet a pattern.
- **Everything measured:** [the full results](pilots/ride-dispatch/RESULTS.md).

### Why each differs

- **Position reports and the burst (from the designs):**
  - The Munkee design names Envoy as the front door. On half a core it runs out near 3,750 requests a second; the Mermaid design's HAProxy carried 8,000. HAProxy is not in Munkee's list of gateway products.
  - The Mermaid architect's notes told the front door to cap position reports and ride requests separately and to refuse the excess itself.
  - The Munkee guardrail `refuse-when-full` puts refusal in the services, so every excess request still crosses the front door.
- **Ride requests (part design, part builder):** both builds are limited by their one database. The Munkee build sends about 40 statements per ride and the Mermaid build makes about 8 calls.
  - The Mermaid architect's notes asked for one database call per step of a ride.
  - The Munkee design asked for one transaction per request plus wake-up notices, and the builder sent the statements one at a time.
- **Every ride in one zone (a builder's fault, not the design):** the Munkee build's matcher lets the busy zone take every place for outgoing offers, so rides in other zones wait 8 seconds or more. The Mermaid notes set a limit of 32 pairs per call, which prevents this.
- **Cost:** of the 14 extra processor seconds, about 7 are Envoy, 5 the database and 2 the handling of position reports.
- **Charge speed (from the designs):** the Munkee design wakes the charger as the drop-off is saved. The Mermaid design checks every 200 ms.
- **A copy killed:** Envoy, as the Munkee builder set it up, drops a dead copy after 2 failed connections and sends the request to another copy. The builder's plan ties this to two guardrails. HAProxy, as set up in the Mermaid build, takes about 1.4 seconds to notice.

### The flagged wrong results

The test suite flagged 27 wrong results, all on the Munkee build and all after it had been overloaded.

- **22 are mistakes of the test suite's checker:** it treats a request whose early tries timed out as not done.
- **5 cannot be decided** from what was recorded.

The checker gets fixed before the test suite is used again.

### What this suggests

The Mermaid architect was free to write notes with exact numbers and mechanisms, and its builders followed them. Munkee's tiles could not hold those, so its builders had to decide 52 things themselves against 43. The generic guardrails helped in one place (dead copies) and hurt in one (where requests are refused).

> This is a common problem - if someone overprescribes a builder, sometimes it can result in a worse build than letting the builder (or planner agent) making decisions on its own. On the other hand, too much freedom can lead to disorganization and opportunity for blind spots. Finding that balance is difficult.
>
> If Munkee can provide guardrails from lessons learned while offering benefits in test suite generation capabilities, then I think it would be more valuable than having an agent prompt. 
>
> First I would like to make sure Munkee diagrams are additive to build quality and not pigeonholing planners/builders into inferior designs. And from there explore test suite generation behaviors.

### Next stage

Munkee changes first, then a second pilot on a different system.

- **Munkee changes:**
  - Free notes on the design and on any tile, module or link.
  - Product settings that accept any name.
  - **Questions**: each tile and link comes with questions that depend on what it is and what it connects to, taken from the guardrails. The designer or a planner answers them before the design is exported.


- **Card payments pilot:** two blind architects again, both free to write notes. The Munkee architect also gets Munkee's questions. Each architect may put questions to the owner once, and a blind agent answers in the owner's place. The test is whether Munkee's questions leave the builders less to decide and give a better build.
- **Why not ride dispatch again?** changes learned from ride dispatch would pass a ride dispatch retest by construction. It's not out of the cards but it'd be good to get a variety of design plans with the new goal of 

### Card payments pilot (Stripe): first results (2026-11-30)

One [brief](pilots/card-payments/BRIEF.md) for a card payments back end went to two blind architect agents (Fable): one drew it in Munkee, with notes and Munkee's new questions, and one in Mermaid with free notes. Neither asked the owner anything. A fresh planner and five fresh builders (Opus) built each design, and one hidden test suite measured each build three times, taking turns. Only differences repeated in every run count.

- [The Munkee design](pilots/designs/card-payments/munkee/design/) and [the Mermaid design](pilots/designs/card-payments/mermaid/design/).
- [Everything measured](pilots/card-payments/RESULTS.md), the [reading rules set before measuring](pilots/card-payments/ANALYSIS.md), and [what the designs alone predicted](pilots/card-payments/PREDICTIONS.md) (8 of 11 calls held).

**The Munkee design** (drawn before Munkee 2.0, so nothing marks its one Ledger as a growth ceiling)

[![The Munkee diagram of card payments](.docs/card-payments-munkee.png)](.docs/card-payments-munkee.png)

**The Mermaid design**

<a href=".docs/card-payments-mermaid.png"><img src=".docs/card-payments-mermaid.png" alt="The Mermaid drawing of card payments" width="760"></a>

| Measure | Mermaid build | Munkee build |
| --- | --- | --- |
| Payments a second held | 1,600 every run (the top step) | 400–800 |
| Same, with half the payments at one shop | 1,600 | 800 |
| Held at 1 / 2 / 4 copies | 800 / 1,600 / 1,600 | 400 / 800 / 400 |
| One database stopped: decisions answered | 67% | 0.5% |
| One database stopped: lookups answered | 62% | 99.7% |
| Decision time, middle (limit 100 ms) | 10.6 ms | 16 ms |
| Slow, failing or absent bank | no effect | no effect |
| Confirmed wrong results | 0 | 0 |
| Things the planner and builders had to decide | 41 | 37 |

- **Conditions:** every container had half a processor core and 1 GB. Both builds use the same front door (HAProxy 3.0) and database (PostgreSQL 17, crash-safe settings), so no product choice differs.

#### Why Munkee performed worse

- **One database for every write.** The Munkee design sends every decision, payout and shop total through one PostgreSQL primary; its replica only serves reads. The Mermaid design splits the cards across three databases. At usual traffic Munkee's database already used a third of its half core, and each Mermaid database 15%. More copies of the Munkee build's services only added connections to that one database: at 4 copies it held less than at 2, and collapsed.
- **The architect saw the risk and left it.** It sized for the brief's stated traffic and wrote "the first to check is how many decisions a second the primary carries on half a core". The ground rules said more copies should mean more work done; the Mermaid architect designed for that.
- **Nothing in Munkee caught it.** Its guardrails and questions are about correctness. A database tile's only scaling setting is Read replicas, which spreads reads, not writes. Nothing asked what carries more writes when copies grow, or what happens to writes when the primary stops.
- **Not a tool choice:** both builds use the same products. It is design shape.
- **Where the Munkee design did better:** with its database stopped it kept lookups going from the replica. Neither design fails over; in both, a stopped database stops its writes.
- **Munkee's questions left the builders a little less to decide** (37 against 41; in ride dispatch it was 52 against 43), but one design decision outweighed that.
- **The 8 wrong results flagged on the Munkee build were all the checker's mistakes:** a payout late during a stop, and a final read compared with a bank ledger taken after it.

#### Next

- **Version Z:** the same brief with no architect and no diagram, only a planner and builders. It shows whether either diagram adds anything over a plain brief.
- **Munkee 2.0:** every database link asks whether its scaling is right and what happens to writes when the primary stops, and the canvas shows growth ceilings. Then this pilot's Munkee lane runs again.
- **The Mermaid design under a Stripe-like future:** where the winning design falls short once new features are added.
