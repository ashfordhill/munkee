# Changes made to Munkee

One change, one local commit (not pushed).

## Gateway tiles can be added, with their routing and product

- **Commit:** `02a5430` in `/home/ash/github/munkee`, "Gateway tiles can be added, with their routing and product".
- **What changed.** The catalogue already had a Gateway kind ("Routes incoming requests to the right service", with a Routing and a Gateway product setting), but refused every new one: only tiles saved before could be gateways, and their settings could not be edited. Now:
  - Gateway is the twelfth kind in the link fan, last in the edge row, so the mouse and chat's `addTile` can add one from a lane or after a service.
  - A new Gateway is public and gets no "Front door: Required" of its own, since it is the front door.
  - Its two own settings, Routing (Path prefix, Host name) and Gateway product (Envoy, Kong, NGINX, Traefik, Amazon API Gateway, External, Unspecified), are normal settings: the inspector shows them and chat's `setSetting` takes them.
  - Nothing else about settings changed. Other kinds' engines, providers and replica counts are refused as before.
- **Why the design needed it.** The ground rules make one container, the front door, publish the only port, with the copies of every other part behind it. In this design that container is a ready-made Envoy proxy that sends position reports to one part and everything else to another. Without a Gateway tile the front door could only have been left out (Munkee's advice was to link the action straight to the services) or drawn as a Service, which would have said it is TypeScript code of ours. A Gateway that could be added but not set would have said Traefik, the kind's default, which is not the product chosen.
- **Why it is generic.** Any system with a reverse proxy or API gateway in front of its services has this tile.
- **Tests.** `studio/packages/spec/src/gateway-tile.test.ts` (new), a chat test in `studio/apps/server/src/chat/tools.test.ts`, the fan tests updated from eleven kinds to twelve, and `studio/apps/web/e2e/spawn.spec.ts`, which adds a Gateway by mouse and picks Envoy in its inspector. `pnpm check`, `pnpm test:e2e` and `pnpm --filter @munkee/web build` pass.

## Considered and left as notes in the design instead

- Setting a database's and a cache's Engine and Provider, a part's replica counts, an External API's Category, and a link's timeout and retry: the catalogue has these settings and refuses to set them. Opening them is the owner's open question in `docs/follow-ups.md` ("Installed support"), and a larger change than this design needed. They are in the tile texts and in "What Munkee could not show" in `design/design.md`.
- A worker that takes its work from a database rather than a queue: drawn with the catalogue's Queue tile and explained in its text.
