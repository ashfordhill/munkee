# Ground rules (the same for every pilot and every build)

Builders get this page with their pilot's `BRIEF.md` and `ROUTES.md`.

## How a build runs

- It starts with `docker compose up -d --build` and needs nothing outside its containers, except
  the outside parties its routes page names. Their addresses arrive in environment variables.
- Its own interface is the HTTP routes in `ROUTES.md`, on one port. One container, the front
  door, publishes it as `${PORT:-8080}:<the inside port>`. No other port is published, and no
  `container_name` is set.
- `GET /healthz` answers `200` once every part is ready to work, and not `200` before that.
- Write it in TypeScript on Node 24. Use any libraries and any ready-made software you like.
  Ready-made software runs from its published image. Only your own code has a `build:` entry.
- Do not look up how real companies build systems like this. Work without the web.

## What every build must cope with

- **Small containers.** When it is tested, each container gets at most half a processor core and
  1 GB of memory, the front door included. A build has at most 16 containers, counted with its
  own parts at four copies. (These figures, and the usual traffic in each brief, will be settled
  in a trial and told to every builder.) More work can only be done by more copies.
- **Copies.** The tester runs one, two or four copies of every part that has a `build:` entry.
  The front door alone stays at one. Ready-made software stays at the number you gave it.
  Results must stay right at every count, and more copies should mean more work done.
- **Parts stopping while in use.** Any one container may be stopped dead under the usual traffic,
  with no warning. It stays down for 30 seconds and starts again with its disk as it was. The
  front door is not held down: it is stopped and started again at once. The more of the service
  that keeps working meanwhile, the better. Requests may be refused or late while it is down,
  and afterwards for as long as the routes page allows. Nothing accepted may be lost and nothing
  may happen twice.
- **Slow outside parties.** An outside party may take seconds to answer, answer with an error,
  do what was asked and never answer, or be away for a minute. Your own routes must keep their
  time limits meanwhile, and what was owed to the outside party must still happen, once, when it
  is back.
- **Bursts.** Each brief gives its usual traffic and says what can burst: ten times as much for
  20 seconds. Requests may be refused or late in a burst. None may be lost or answered wrongly,
  and the sooner all is normal afterwards, the better.
- **Checked answers.** The tester knows the right result of everything it sends, and counts every
  wrong one. A request is accepted once it gets the success answer its route gives. A request
  the service cannot take gets `503`. The caller sends it again, as it does when no answer
  comes, and it must still count once.
- **Time limits.** The caller holds the clock. A limit is met when 99 results in 100 come within
  it.

## Outside parties

- Each outside party's address arrives in the environment variable that `ROUTES.md` names. It is
  set in the environment that `docker compose up` runs in. Pass it on to the services that need it.
- The outside parties run on the machine that runs Docker, not in your containers. Their
  addresses look like `http://host.docker.internal:<port>`, so every service that calls one needs
  `extra_hosts: ["host.docker.internal:host-gateway"]` in the compose file.
- `practice/outside.mjs` stands in for all of them while you build: `node practice/outside.mjs <port>`.
  It answers at once and never fails. The real ones are slow, fail and go away.
