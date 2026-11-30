# How the card payments results will be read

Written on 2026-11-30, before any build is measured, so that the reading cannot be bent to fit the
numbers. The owner wants strong signals and the reason for each, not small differences.

## A strong signal is the only kind reported as a finding

| Measure | Strong when |
| --- | --- |
| Wrong results (W1–W9) | A kind of fault, confirmed by replaying an example, appears in one build and not in the other. Counts are not compared: one bug can give 50 or 27,000. |
| Ladders (S1, S4, S5) | The builds are at least one full step apart (2×) in every run, each build's step read by majority over its runs. |
| Times (S2, S3, S6) | The middle or the 99th in 100 is at least 1.5× apart, and no run of one build falls inside the other's range. |
| One container stopped (S7) | A part where one build answers nothing while it is down and the other answers most: one holder against more than one. Shares moved by how fast the front door notices are not findings. |
| Burst (S8), cost (S9) | At least 1.5× apart, and no run of one build falls inside the other's range. |

Anything less is written as "no clear difference" in one line, and its cause is not chased.

## Every strong signal gets one cause

1. **Design shape.** Parts, stores, how state is divided, what has only one copy. Named in the design.
2. **A product, library or API.** A named tool: store engine, front door, driver, queue, outside API.
   Say whether the design named it or the builder picked it, and for the Munkee build whether
   Munkee offered it for that kind of tile or link. A tool that explains a strong signal becomes a
   lesson in `docs/follow-ups.md`: what Munkee could suggest for that kind of tile or link.
3. **Builder code or a setting.** Something the design left open, or that the build did against its
   design. Reported as a difference between builders, not between designs.
4. **Noise.** A build's own runs disagree as much as the two builds do. Not a finding.

## Prediction before measuring

An agent that sees only the two designs (as A and B), the brief, the routes and `METRICS.md`
writes down which design should do better on each measure, and why. A strong signal counts as
the design's when the cause it names is in the design and the build followed it. Predictions
that fail are reported too.

## Runs

- The test suite's throwaway build (`toy-split`) is run twice on the idle machine first. Its
  ladders disagreed with themselves in trials on a busy machine; if they still disagree by more
  than one step, ladder readings are not used.
- Each build is measured three times, alternating, hours apart, with nothing else running.
- Speed is reported as the test suite gives it (a step with any wrong result is not held) and
  also without the wrong results, so that one code bug does not hide how fast a design is.
- The cores each build was given are shown beside every speed figure.
