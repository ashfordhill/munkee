# How the pilots are tested (hidden from builders)

These rules come from the YouTube run, where one reported number turned out to be decided by a
setting a builder happened to pick.

1. **A number is a result only if a build's design or code explains it.** Each pilot's
   `CHECKS.md` names that cause for every number. A number without one is not reported.
2. **The tester knows the right answers.** Every test counts wrong results while it measures
   speed. A fast build that is wrong has failed.
3. **Wrong and late are counted apart.** Wrong is a result the rules never allow, however long
   one waits: a thing lost, a thing done twice, a state the answers given cannot explain. Late is
   a right result after its time limit, or a `503`. A result still missing 60 seconds after its
   limit, with every part running and every outside party answering at once, counts as lost.
   Where the routes allow more than one answer (two requests that cross, a read inside its
   allowed lag), each allowed answer is right, and the test goes on from the answer the build
   gave.
4. **Real work only.** No route has a fixed wait standing in for work, and no test sleeps a fixed
   time before it looks: it asks until the result is there or the limit has passed. Waiting
   happens only where an outside party is slow, or where a time limit in the routes is the thing
   under test. The people the tester plays answer at once.
5. **The same conditions for every build.** The runner sets the processor and memory limit of
   every container and the number of copies of every part with a `build:` entry (the front door
   stays at one). It keeps a stopped container down whatever restart setting the build has. A
   builder's own settings for these are overridden.
6. **The same load for every build.** The usual traffic is the one the brief states. A ladder is
   the same fixed steps for every build, each a multiple of the usual traffic and each held for
   the same time. A step is held when nothing is wrong and 99 results in 100 are in time. The
   whole ladder is reported. A time limit used to judge a build is one its routes page states.
   Time to recover is judged against those limits and not ranked: inside the limit it is decided
   by how often a build happens to retry.
7. **No chance.** Every build gets the same requests in the same order, drawn once from a fixed
   seed. An outside party fails every fifth call, not one call in five by chance. Where only some
   results are read, they are the same ones for every build.
8. **No test leans on another.** Each test starts from a build started afresh and loaded with the
   same data. Where loading takes too long for that, tests that only read may share one start,
   and the trial shows that their order moves no number.
9. **The machine must not be the limit.** Container limits and the cap on containers are low
   enough that a build at full use, the load generator and the outside parties fit inside the
   machine. A trial on a throwaway build settles the figures before any build is measured. The
   trial also shows that the load generator can send the top step of every ladder, and that a
   front door which only passes requests on carries that step inside its limit. If not, the
   ladder is cut short or the front door's limit is raised, for every build alike.
10. **Stops.** Run at two copies under the usual traffic. Each container in turn is killed, kept
    down 30 seconds and started again. The front door is killed and started at once. Reported for
    each container, with the worst one named: the share of requests answered rightly and in time
    while it was down, and whether the limits its routes page gives for afterwards were met. No
    average over containers is reported: a build with more containers would look better for
    nothing.
11. **Each build is measured twice,** hours apart, one build at a time, on a machine doing nothing
    else. A difference between builds smaller than the difference between a build's own two runs
    is not a finding.
12. **Each suite is written by an agent that never sees a build.** It gets the brief, the routes,
    the ground rules and the checks page, and a throwaway build to try things on.
13. **Builders never see a suite or a checks page,** and work without the web.

## What one machine cannot show

Whether a build would spread across several machines, how it behaves with far more data than can
be put in through its routes in a few minutes, and anything about networks between machines. Nor
what a power cut would lose: what a killed container had already written still reaches its disk.
