# Working on Munkee

Munkee is the diagram studio and its chat agent (see the [README](README.md)). The code lives in
`studio/`: `apps/web` (the Studio), `apps/server` (projects, chat and the blueprint API),
`packages/board` (the canvas), `packages/spec` (the design format and catalogue) and
`packages/providers` (chat model adapters). Open questions are in
[docs/follow-ups.md](docs/follow-ups.md); what was done is in [docs/handoff.md](docs/handoff.md).

## Pilots

`pilots/` holds experiments that compare builds made from a Munkee design with builds made without
one (see [pilots/README.md](pilots/README.md)). It is not part of the Studio and nothing in `studio/`
may depend on it. If you are an agent asked to design or build a system for a pilot, do not read
`pilots/`: you will be given the files you may see.

## Rules

- **The root README belongs to the owner.** Agents never edit it.
- **Node 24 on PATH:** `export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH`, then use
  pnpm (12.16.1) for everything.
- **Biome** does lint and formatting: `pnpm format` fixes, `pnpm lint` checks. No ESLint or
  Prettier.
- **Commit locally** when the checks below pass. **Never push.**
- **Leave Jeeves alone.** Munkee has its own ports, Docker project and databases; never stop,
  change or connect to Jeeves's database or containers.
- When you finish a piece of work, add a short entry to [docs/handoff.md](docs/handoff.md): what
  changed and how it was checked. Don't edit earlier entries.

## Checks

1. `pnpm check` (lint, type checks, unit tests).
2. `pnpm test:e2e` (or `pnpm test:e2e:docker` when Chromium's system libraries are missing).
3. `pnpm --filter @munkee/web build`.
4. For anything visible, look at the running Studio in a browser and try the change by mouse.

Unit tests need no Docker, Postgres or network (the server's tests use PGlite). E2E tests live in
`studio/apps/web/e2e/`, use the `munkee_e2e` database and a scripted chat model, bring their own
designs (from `studio/packages/spec/src/fixtures/`) and delete the projects they create.

## Conventions

- TypeScript (strict) and ESM everywhere. Workspace packages export their source directly; there
  is no build step for internal packages. Relative imports include the `.ts`/`.tsx` extension.
- `studio/packages/board` imports no other Munkee code.
- Settings are a finite allowlist: add each with its schema, form, validation and blueprint output
  together, and describe it in [docs/studio-settings.md](docs/studio-settings.md). What the canvas
  shows (its marks) is described in [docs/studio-guide.md](docs/studio-guide.md).
- Pin dependency versions exactly.
- Every action in the Studio works by mouse alone; keyboard shortcuts are extras.
- The server binds to 127.0.0.1 only. Never put API keys in the repository.
- Munkee ships no sample designs: a new install shows an empty Studio.
