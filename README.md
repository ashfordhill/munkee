# Munkee <!-- omit from toc -->

Successor to [Jeeves](https://www.github.com/ashfordhill).

- [Human Updates](#human-updates)
  - [END](#end)
    - [In Summary](#in-summary)
  - [12/01/2026](#12012026)
  - [11/30/2026](#11302026)
- [Under Evaluation](#under-evaluation)
  - [Questions](#questions)
  - [AI Tool Usage Notes](#ai-tool-usage-notes)
  - [Limitations](#limitations)
- [Evaluations](#evaluations)
  - [Ride dispatch pilot (Uber): first results (2026-11-29)](#ride-dispatch-pilot-uber-first-results-2026-11-29)
  - [Results](#results)
  - [Why each differs](#why-each-differs)
  - [The flagged wrong results](#the-flagged-wrong-results)
  - [What this suggests](#what-this-suggests)
  - [Next stage](#next-stage)
  - [Card payments pilot (Stripe): first results (2026-11-30)](#card-payments-pilot-stripe-first-results-2026-11-30)
    - [Why Munkee performed worse](#why-munkee-performed-worse)
    - [Version Z: the brief alone (added 2026-11-30)](#version-z-the-brief-alone-added-2026-11-30)
    - [Munkee 2.0 (added 2026-12-01)](#munkee-20-added-2026-12-01)
    - [Next](#next)


## Human Updates

### END

The problem is that people aren't defining measurable outcomes.

Every test I did, the more I interfered with the agent planning ("just have Munkee ask it more on this part", "try to collect information to help it") it just turns into pigeonholing that negatively impacts design. Munkee-using agents lose against plain agents.

I tried to have AI "backtrain" Munkee by utilizing quality, large open-source repos from a few years ago, fixing it with Munkee (while extracting lessons learned into Munkee for future use) and then having a review agent comparing those fixes with what fixes the open-source repos have actually accumulated over the years. Unfortunately a Munkee-less agent wins every time, according to reviewers. Given all the what I've seen under Munkee and Jeeves, I think I'm hitting a real wall here.

Because there's already convergence on the types of issues the agent finds, it already "knows" the patterns of things to find. Similarly, that could be said about system design. It knows how to do everything already. Sure sometimes it misses stuff but that's why the human has to stay in the loop. You can't predict what it will miss and trying to be too overbearing on the agent could negatively impact its performances; when it comes to general knowledge, LLMs always trump humans. We don't have the time or capacity to learn everything these models have been trained on.

<p align="center"><img src=".docs/ouroboros.png" width="400"/></p>

> Not the meaning of ouroboros, but using AI agents to try and help improve AI agents sort of seems like it's eating itself kinda. 


I think the best engineers can do is try to have clear directions that aren't too prescriptive. This requires skilled human knowledge. There's no precise formula for "writing good tickets/prompts". Some guidelines can help, but at the end of the day, it's sort of an art and something you learn with time. & you won't always get it right every time, no matter how skilled.

This isn't just seen in human <-> agent interactions. 

For example: A team member might write a Jira ticket and provide too much implementation detail and hand it off to a junior engineer to implement. The junior doesn't see the bigger picture and doesn't make the connection that the ticket has a blind spot, and simply just follows through on the task. Later on, someone realizes (or maybe no one does lol) that there's an issue with the implementation and the higher level goal.

If I were refactoring legacy code, which companies may feel empowered to do these days with AI being able to help engineers move faster with less low-level knowledge, I would:

- Send agents off to fix existing bugs, making them explain what they did, etc. 
  - Agents would make their own PRs of course and then you could have a fresh agent review those PRs, leave comments, resolve. Human gives it a look over.
- Understand each code base and build behavioral tests around each code base.
- Rebuild parts in new language (noting that total number of pieces/runtimes wouldn't necessarily be 1:1).
- Reuse behavioral tests on new code base(s) and address bugs as they come up.
- Ask a smart model to point out holes and improvements/alternatives to this strategy, cause I'm just spitballin'.

#### In Summary

 Models always need to know their reward signal. The more complex the task, the more descriptive about the outcome you have to be, while only giving guardrails where absolutely necessary. Planning with an agent and having collaborative debates and "explain why I'm wrong" can help, before executing any build steps. There are tips & strategies to develop and use to collaborate better with agents; people do think differently from one another though so everyone isn't going to have the same exact strategy.
 
 Having agents build Mermaid diagrams during collaboration or when trying to understand existing code bases can certainly be helpful (imo) but it helps the human and not the agent.

And leave model tuning to the pros! Open source models can't beat Claude yet, so.

I still think productivity gains will come most from software being able to "help" other fields/departments/companies that might have been too low on the priority list, now that software is cheaper and faster to build. Automation is so dang cheap now, you can streamline so many processes for the normies!

### 12/01/2026

Below is a summary of what went wrong in one of the Munkee designs

<details>
<summary><strong>Opus 5.5 xhigh: plain-language result from the <a href="#card-payments-pilot-stripe-first-results-2026-11-30">Card payments pilot (Stripe)</a></strong></summary>

> **What happened, in plain terms**
>
> The job. The card payment system must handle bursts of 1,000 payments a second, and every payment has to be saved to disk before the system answers.
>
> The hidden bottleneck. Saving to disk takes about 10 milliseconds. A database does one save at a time, so it can do about 100 saves a second. To go faster it has to pack many payments into each save, and that only stretches so far. Measured, one database reliably handles about 400–800 payments a second.
>
> Think of a checkout lane where the cashier is fast, but every customer needs a receipt from a slow printer. The printer sets the pace, not the cashier.
>
> What the Munkee architects did. They estimated how fast the cashier works (processor time per payment), concluded one database was plenty, and kept one. They never checked the printer, so their estimate said "fine" when it wasn't.
>
> What the Mermaid architect did. It split the cards across three databases: three lanes, three printers working side by side. That build held the top of the test every time. The measuring tool later showed the split version handling 3,200 a second.
>
> **Was Munkee to blame?**
>
> Partly, but not the way we thought.
>
> I gave four fresh architects one job: decide how to store the data. Two got Munkee's database questions word for word and two got nothing. All four split the data, and three of them measured the database on their own before deciding.
>
> The same model inside a full Munkee design job kept one database. That job is three hours of drawing, 35 to 50 questions and running the design tool, so the database question became one item among forty. It got a quick guess, and Munkee counted any written guess as "answered".
>
> So Munkee's harm was:
>
> 1. It spread the architect's attention thin.
> 2. It accepted an unchecked guess as a finished answer.

</details>

### 11/30/2026

Munkee is trying to improve by accumulating lessons learned/good decision questions to ask for planners, when it comes to certain diagram elements (or combo of elements). 

I asked Fable 5.2 xhigh how I can prove that improving Munkee by trialling different builds isn't just becoming whack-a-mole. 

Say I improve Munkee by taking lessons learned from failed builds of "Uber". I add these details to the underlying diagram elements and in theory, Uber-ish builds would get better over time. 

Fable 5.2 suggested categorizing lessons learned and seeing when/if lessons learned start to converge to the same X number of categories. 

Checking for this doesn't rely on my methods of improving Munkee being the most awesomest, efficient approach ever (cuz I'm 100% sure it's not!).

I asked more about convergence as a signal indicator:

>It's partly math-based: a borrowed statistical idea, used here as a rule of thumb rather than a proof.
>
>**Where it comes from**
>
>Ecologists use it to judge whether they've found most of the species
>in a forest. They keep sampling and count how many new species each 
>sample turns up. When new ones stop appearing, they've seen most of 
>what's there. Software testing uses the same curve for bugs, and 
>interview research calls it "saturation".
>
>There's real maths under it. If the number of kinds is finite, each new sample is less and less likely to show a new kind. A known estimate
> (Good–Turing) says the chance that the next observation is a new kind
> is roughly the number of kinds seen exactly once, divided by all 
> observations. For us that's about 1 in 20, or 5%, but the sample is 
> far too small to lean on that number.
>
>**Why I picked it for Munkee**
>
>It tests your own premise. You said there's a finite set of best-fit 
>options in system design. If that's true, new kinds of lesson must dry 
>up as we run more pilots. If they don't, either the premise is wrong 
>or we're patching symptoms. That's the whack-a-mole you were worried 
>about, and the tally would show it early.

I just thought this was pretty neat, not something I would've been able to come up with on my own.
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

Plain-language summary: [Opus 5.5 xhigh's 12/01/2026 update](#12012026).

One [brief](pilots/card-payments/BRIEF.md) for a card payments back end went to two blind architect agents (Fable): one drew it in Munkee, with notes and Munkee's new questions, and one in Mermaid with free notes. Neither asked the owner anything. A fresh planner and five fresh builders (Opus) built each design, and one hidden test suite measured each build three times, taking turns. Only differences repeated in every run count.

- [The Munkee design](pilots/designs/card-payments/munkee/design/) and [the Mermaid design](pilots/designs/card-payments/mermaid/design/).
- [Everything measured](pilots/card-payments/RESULTS.md), the [reading rules set before measuring](pilots/card-payments/ANALYSIS.md), and [what the designs alone predicted](pilots/card-payments/PREDICTIONS.md) (8 of 11 calls held).

**The Munkee design** (drawn before Munkee 2.0, so nothing marks its one Ledger as a growth ceiling)

[![The Munkee diagram of card payments](.docs/card-payments-munkee.png)](.docs/card-payments-munkee.png)

**The Mermaid design**

<a href=".docs/card-payments-mermaid.png"><img src=".docs/card-payments-mermaid.png" alt="The Mermaid drawing of card payments" width="760"></a>

| Measure | Mermaid build | Munkee build | Version Z (brief only) | Munkee 2.0 build |
| --- | --- | --- | --- | --- |
| Payments a second held | 1,600 every run (the top step) | 400–800 | 1,600 in three runs of four (the other was disturbed) | 800 every run |
| Same, with half the payments at one shop | 1,600 | 800 | 1,600 in three runs of four | 800 every run |
| Held at 1 / 2 / 4 copies | 800 / 1,600 / 1,600 | 400 / 800 / 400 | 800–1,600 / 1,600 / 1,600 | 800 / 800 / 800 |
| Main store stopped: decisions answered | 67% | 0.5% | 0.4% | 0.5% |
| Main store stopped: lookups answered | 62% | 99.7% | 99.9% | 4% |
| Decision time, middle (limit 100 ms) | 10.6 ms | 16 ms | 29–35 ms | 12 ms |
| Lookups fresh while the bank is slow | 100% | 99.9% | 94.5% (totals 33 s late; the limit is 5 s) | 100% |
| Confirmed wrong values | 0 | 0 | 0 | 0 |
| Things the planner and builders had to decide | 41 | 37 | 35 | 38 |

- **Conditions:** every container had half a processor core and 1 GB. Both builds use the same front door (HAProxy 3.0) and database (PostgreSQL 17, crash-safe settings), so no product choice differs.

#### Why Munkee performed worse

- **One database for every write.** The Munkee design sends every decision, payout and shop total through one PostgreSQL primary; its replica only serves reads. The Mermaid design splits the cards across three databases. At usual traffic Munkee's database already used a third of its half core, and each Mermaid database 15%. More copies of the Munkee build's services only added connections to that one database: at 4 copies it held less than at 2, and collapsed.
- **The architect saw the risk and left it.** It sized for the brief's stated traffic and wrote "the first to check is how many decisions a second the primary carries on half a core". The ground rules said more copies should mean more work done; the Mermaid architect designed for that.
- **Nothing in Munkee caught it.** Its guardrails and questions are about correctness. A database tile's only scaling setting is Read replicas, which spreads reads, not writes. Nothing asked what carries more writes when copies grow, or what happens to writes when the primary stops.
- **Not a tool choice:** both builds use the same products. It is design shape.
- **Where the Munkee design did better:** with its database stopped it kept lookups going from the replica. Neither design fails over; in both, a stopped database stops its writes.
- **Munkee's questions left the builders a little less to decide** (37 against 41; in ride dispatch it was 52 against 43), but one design decision outweighed that.
- **The 8 wrong results flagged on the Munkee build were all the checker's mistakes:** a payout late during a stop, and a final read compared with a bank ledger taken after it.

#### Version Z: the brief alone (added 2026-11-30)

No architect and no diagram: an Opus planner decided the architecture and Opus builders built it ([details](pilots/card-payments/RESULTS.md#version-z-the-brief-alone)).

- **It chose the Munkee design's shape on another tool:** one store for every write, copies for reads, but Redis with its scripts in place of PostgreSQL functions. That store used 8% of its half core at usual traffic, where Munkee's used 32%. So it kept pace with Mermaid's three databases: a tool choice, not a shape.
- **Its one real fault is a number nobody asked it about.** Its planner gave bank calls 3 seconds. The bank was answering in 3 seconds, so calls were given up and sent again, and shops' paid totals ran 33 seconds late. The Munkee design waits 5 seconds, its answer to Munkee's question about calls to an outside party; the Mermaid architect chose 10.
- **Mermaid is still ahead, narrowly:** it broke no limit and keeps two thirds of decisions when a store stops. The speed ladder ends at 1,600, so it cannot rank the two.
- **One of its runs was disturbed** by other work on the machine. A fourth run, on a quiet machine, held 1,600 on every
  ladder, so the disturbance was the machine, not the build.

#### Munkee 2.0 (added 2026-12-01)

- **Same shape again.** The architect saw Munkee 2.0's new growth-ceiling mark on its one database and accepted it in
  writing, on an estimate that the processor would carry the burst. A measuring probe later showed the real limit is the
  disk save on each commit, about 10 ms, which one database does one at a time. Written down before this run, the
  probe predicted 800 a second; it held 800 in all three runs ([probe report](pilots/card-payments/PROBE.md)).
- **Steadier than the first build:** 800 in every run, where the first build swung between 400 and 800. At 4 copies
  it held 800 too, but in two runs of three it still left 13,000 requests unanswered at the 1,600 step, as the first
  build did.
- **Faster decisions** than the first Munkee build: 12 ms in the middle and 23–29 ms for the slowest 1 in 100 (16 and
  39–43), and fewer late answers in the burst (0.6% against 0.9–8%). Not enough to lift the ceiling.
- **It gave up the first build's one database advantage, on purpose.** With its database stopped it refuses lookups
  after 1.2 s (4% answered, against 99.7%), because it cannot prove its read copy holds every acknowledged write. The
  brief allowed lookups 2 seconds old; the architect chose a stricter reading.
- **6 reads flagged in one run**, all while a bank worker was stopped: the same checker mistake as in the first build (a
  payout recorded late during a stop). No confirmed wrong value.
- **Why architects keep one database:** four fresh architects given only the storage decision all split the cards
  across three databases, and three of them measured first. Inside a full Munkee design job the same model guessed
  and kept one. See the plain-language summary at the top.

#### Next

- **Munkee 2.0** is built: every database asks what carries more writes and what happens when its primary stops, and the canvas marks growth ceilings and single holders. This pilot's Munkee lane has been rebuilt with it (above).
- **A held-out pilot:** social feed, in all three versions (Munkee 2.0, Mermaid, brief only). Nothing in Munkee was tuned on it.
- **[A review of the Mermaid design against a Stripe-like future](pilots/card-payments/STRIPE-REVIEW.md):** none of 14 kinds of growth extends cleanly.
