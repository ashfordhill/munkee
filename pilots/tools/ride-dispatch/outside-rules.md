
## Outside parties

- Each outside party's address arrives in the environment variable that `ROUTES.md` names. It is
  set in the environment that `docker compose up` runs in. Pass it on to the services that need it.
- The outside parties run on the machine that runs Docker, not in your containers. Their
  addresses look like `http://host.docker.internal:<port>`, so every service that calls one needs
  `extra_hosts: ["host.docker.internal:host-gateway"]` in the compose file.
- `practice/outside.mjs` stands in for all of them while you build: `node practice/outside.mjs <port>`.
  It answers at once and never fails. The real ones are slow, fail and go away.
