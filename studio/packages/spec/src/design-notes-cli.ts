/**
 * `pnpm design-notes <blueprint.json>`: prints the design notes page for a blueprint
 * (`design-notes.ts`). Plain Node 24 runs it as it is.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { designNotesMarkdown, designNotesProblem } from "./design-notes.ts";

const usage = "Usage: pnpm design-notes <blueprint.json>";
const [file, ...rest] = process.argv.slice(2);
if (!file || rest.length) {
  console.error(`Give one blueprint file.\n\n${usage}`);
  process.exit(2);
}
// pnpm runs scripts from the repository root; a relative path is the caller's.
const path = resolve(process.env.INIT_CWD ?? process.cwd(), file);
let blueprint: unknown;
try {
  blueprint = JSON.parse(readFileSync(path, "utf8"));
} catch (error) {
  console.error(`Cannot read ${file} as JSON: ${error instanceof Error ? error.message : error}`);
  process.exit(2);
}
const problem = designNotesProblem(blueprint);
if (problem) {
  console.error(`${problem}\n\n${usage}`);
  process.exit(2);
}
process.stdout.write(designNotesMarkdown(blueprint as Parameters<typeof designNotesMarkdown>[0]));
