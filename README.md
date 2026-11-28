# Munkee

Munkee is a diagram studio for designing a web application's backend. You draw the system on a
lane canvas, from the user's actions to the services, modules and stores that handle them, and
edit each tile in an inspector or by talking to a chat agent that uses the same commands as the
mouse. Each project keeps its design with full undo history, and a read-only blueprint API serves
the design to other tools. Munkee starts empty: make a project and draw.

## Running it

Needs Node 24, pnpm 12.16.1 and Docker (for Postgres).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Then open http://127.0.0.1:4400/. `pnpm dev` starts Postgres in Docker (`studio/compose.yaml`,
project `munkee`), the API server and the web dev server. Chat needs a model provider: add a key
or sign in under Settings.

## Ports

Everything listens on 127.0.0.1 only, on ports chosen to run beside Jeeves.

| What | Port |
| --- | --- |
| Web dev server | 4400 |
| API server | 4410 |
| Web / API during Playwright | 4401 / 4411 |
| Postgres (Docker) | 54339, databases `munkee` and `munkee_e2e` |
