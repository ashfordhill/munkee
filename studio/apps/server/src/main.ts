import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { buildApp } from "./app.ts";
import { fakeModels, providerModels } from "./chat/models.ts";
import { failInterruptedTurns } from "./chat/service.ts";
import { createCodexLogin } from "./codex-login.ts";
import { loadConfig } from "./config.ts";
import { connectDb, ensureDatabase } from "./db/client.ts";
import { createModelCatalog } from "./model-catalog.ts";
import { munkeeHome, Settings } from "./settings.ts";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const config = loadConfig();
// e2e tests use their own database, so a dev server and a test server never share projects.
await ensureDatabase(config.databaseUrl);
const db = connectDb(config.databaseUrl);
// Local single-user app: bring the schema up to date on every start.
await db.migrate();
await failInterruptedTurns(db.db);
// e2e tests replay a scripted model instead of calling a provider.
const fakeScript = process.env.MUNKEE_FAKE_MODEL_SCRIPT;
const settings = new Settings(munkeeHome(), process.env, !!fakeScript);
// Chat's Codex provider and Settings' Sign in with ChatGPT run the same Codex executable.
const codexPath = process.env.MUNKEE_CODEX_PATH;
const app = buildApp({
  db: db.db,
  pingDb: db.ping,
  version,
  settings,
  models: fakeScript ? fakeModels(fakeScript) : providerModels(settings, codexPath),
  codexLogin: createCodexLogin({ ...(codexPath ? { codexPath } : {}), spawn, env: process.env }),
  // The model picker's catalogue never fetches models.dev while a scripted model is replayed.
  modelCatalog: createModelCatalog({
    home: munkeeHome(),
    fetch: fakeScript ? null : fetch,
    now: Date.now,
  }),
  logger: true,
});

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ host: config.host, port: config.port });
