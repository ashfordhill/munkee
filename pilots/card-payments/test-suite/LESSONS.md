# Lessons from the last test suite

An earlier test suite of this kind, for another system, was run on two builds. Its measurements held up. Its checker of wrong results did not: it flagged 27, and 22 of them were its own mistakes. All came after a build had been overloaded. Do not repeat them.

1. **A request that got no answer may have been carried out.** When the suite sends a request again after a time-out, each try has its own outcome. The checker read only the last one, so a try that timed out and a later `503` or `409` counted as "did not happen", when the build had in fact done it. For every kind of request, a try with no answer means "may or may not have happened", and both are accepted. Keep every try's time and outcome.
2. **Judge only by what ROUTES.md says.** The checker applied an age limit to one read that the routes never stated. If a rule is not in ROUTES.md, it is not a rule.
3. **Name the clock.** Where ROUTES.md gives a time limit without saying whose clock or which moment (sent, received, answered), a result is wrong only if it is wrong under every reading the page allows. Say in METRICS.md which readings you allow.
4. **Record enough to decide later.** Five flagged results could never be judged, because the suite had not written the requests concerned to its event file. Write every request with each try, and every call the stand-ins received, with times.
5. **Say when a wrong result happened.** Each one is counted in the step or phase where it happened, or under "after the last step". The total equals the sum.
6. **A build that collapses can take the machine with it.** When one build stopped coping, connections piled up and the host ran out of processor time, so the suite could not judge the next steps. It marked them "not judged", which was right. Also keep the reason, and what the build did in that step, in the result.
7. **A build may stay overloaded after a ladder ends.** Give each test its own fresh start, as the rules already say, and never let one test's leftovers be counted in the next.
