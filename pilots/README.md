# Pilots

Experiments that ask one question: does a design drawn in Munkee, handed over with generic
guardrails, lead agents to a measurably better build than a design an agent draws without Munkee?
The owner may delete this folder later. It is kept here as context.

**Status (2026-11-28): ride dispatch is in progress. Card payments and social feed are paused until
its results are in.**

## How one pilot runs

1. A one-page brief, a fixed list of routes and the ground rules say what to build, never how.
2. Two architects who never see each other design it from those files. One draws in Munkee. The
   other draws a Mermaid diagram and writes whatever else it wants.
3. The Munkee design is exported as a picture, its text version and its blueprint. A script adds
   the guardrails that match its pieces.
4. A fresh planner and fresh builders build each design. They never see the other one.
5. An agent that never sees a build or the guardrails writes one hidden test suite. The owner
   approves its metrics page. The suite is then run against both builds, twice each.

## What is here

| Path | What it is | Builders and architects see it |
| --- | --- | --- |
| `GROUND_RULES.md` | How a build runs and what every build must cope with | Yes |
| `<pilot>/BRIEF.md`, `ROUTES.md`, `practice/` | What to build, its fixed interface, a practice stand-in for outside parties | Yes |
| `<pilot>/CHECKS.md`, `METRICS.md`, `TESTING.md`, `REVIEW.md` | What is counted and measured, and the rules for doing it fairly | **No** |
| `designs/<pilot>/munkee/` | The Munkee architect's export, its decisions, the changes it made to Munkee, and the guardrails for it | The Munkee lane's builders only |
| `designs/<pilot>/mermaid/` | The other architect's drawing and notes | The Mermaid lane's builders only |
| `guardrails/` | Generic rules keyed to Munkee's catalogue (`rules.json`), and `apply.mjs`, which writes out the ones that match a blueprint | Through the export only |
| `tools/` | The scripts and prompts the agents were run with | No |

Builds and the test suite's code are not here. They are in
`/home/ash/github/munkee-pilot-lanes/<pilot>/` (`builds/munkee`, `builds/mermaid`, `test-suite`,
`results`), each build its own repository. Ride dispatch has been built and tested:
[results](ride-dispatch/RESULTS.md).

## Rules

- **A number is a result only if a build's design or code explains it** (`TESTING.md`).
- **Blind roles stay blind.** An architect or builder never reads the hidden files or the other
  lane. Because the hidden files now sit in this repository, an architect that draws in Munkee
  must work in a copy of the repository without `pilots/`.
- **Guardrails are generic.** Their author sees Munkee's catalogue and no pilot. They are not shown
  in the Studio: that waits until the metrics show they are worth it.
- **Models (owner, 2026-11-28).** Builders are always Opus. Fable is used only for design roles:
  the architects and the guardrail author.
