# Handoff

## 2026-11-28: Munkee set up from Jeeves

**Done.** Took Jeeves at commit `41109e13` and kept the Studio (lane canvas, inspector, projects),
the chat agent, the read-only blueprint API and their tests. Removed the code generator, every
route, panel and button that generated or exported code (Generate project, the preview and ZIP
routes, archive building), the chat evals, field projects, the old documents and the Docker image.
Removed the built-in studies and the New project chooser: a new install shows "No projects yet"
and New project makes an empty design. The inspector and chat read a fixed copy of the generator's
installed support (`installed-support.json`) so the catalogue behaves as before. Renamed Jeeves to
Munkee (packages, interface, chat instructions, `~/.munkee`, `MUNKEE_*` variables, folder
`studio/`), moved to ports 4400/4410 (4401/4411 in Playwright) and Postgres 54339 with databases
`munkee` and `munkee_e2e`, and squashed the database migrations into one. Tests that used the
studies or field-project designs now seed copies of those designs from the spec package's
fixtures; tests that drove Generate project keep their mouse steps and lose their export steps.
Where they switched Runnable processes on in its dialog, they now save chat's
`setRunnableProcesses` command through the API (`setRunnableProcesses` in `e2e/studio.ts`, which
waits for the mouse's edits to be saved first).

**Checked.** `pnpm install`, `pnpm check`, `pnpm test:e2e`, `pnpm --filter @munkee/web build`,
and `first-run.spec.ts` in a browser: the Studio loads with no projects, New project makes one, a
tile is added by mouse and the chat panel opens.

**Next.** See [follow-ups](follow-ups.md).
