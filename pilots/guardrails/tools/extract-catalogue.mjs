#!/usr/bin/env node
// Regenerates ../catalogue.json from Munkee's own definitions, so the snapshot apply.mjs reads is
// never typed by hand. Reads the Munkee repository; writes only catalogue.json in this folder.
//
//   node --experimental-transform-types tools/extract-catalogue.mjs [path-to-munkee]   (Node 24)
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const munkee = resolve(process.argv[2] ?? join(here, "../../../munkee"));
const spec = (file) => import(join(munkee, "studio/packages/spec/src", file));

const model = await spec("studio-model.ts");
const components = await spec("studio-components.ts");
const blueprint = await spec("studio-blueprint.ts");
const definitions = await spec("studio-definitions.ts");

// Read-only git calls: which commit this was read from, and whether the spec had unsaved edits.
const git = (...args) => {
  try {
    return execFileSync("git", ["--no-optional-locks", "-C", munkee, ...args], { encoding: "utf8" });
  } catch {
    return undefined;
  }
};

const catalogue = {
  note: "Snapshot of Munkee's catalogue, written by tools/extract-catalogue.mjs. Do not edit by hand.",
  munkeeCommit: git("rev-parse", "HEAD")?.trim() ?? "unknown",
  uncommittedSpecFiles: (git("status", "--porcelain", "--", "studio/packages/spec/src") ?? "")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3)),
  source: [
    "studio/packages/spec/src/studio-model.ts",
    "studio/packages/spec/src/studio-components.ts",
    "studio/packages/spec/src/studio-blueprint.ts",
    "studio/packages/spec/src/studio-definitions.ts",
  ],
  blueprintVersions: [blueprint.blueprintVersion, 3],
  // Where each tile kind sits in a blueprint, and the name the Studio shows for it.
  tiles: {
    services: blueprint.blueprintServiceSchema.shape.kind.options.map((kind) => ({
      kind,
      name: definitions.studioDefinitions[kind].name,
    })),
    resources: blueprint.blueprintResourceSchema.shape.kind.options.map((kind) => ({
      kind,
      name: definitions.studioDefinitions[kind].name,
    })),
    externals: [{ kind: "external-api", name: definitions.studioDefinitions["external-api"].name }],
  },
  // What a module link may point at: a tile's kind as a module sees it (studioComponentTargetKind).
  targetKinds: ["identity", "database", "cache", "queue", "search", "object-store", "cdn", "external-api"],
  // Each module kind's slots, in catalogue order: slot inference depends on that order.
  modules: Object.fromEntries(
    components.studioComponentKinds.map((kind) => {
      const definition = components.studioComponentDefinitions[kind];
      return [
        kind,
        {
          name: definition.name,
          hosts: [...definition.hosts],
          slots: definition.slots.map((slot) => ({
            id: slot.id,
            use: slot.use,
            ...(slot.module ? { module: slot.module } : { targets: [...slot.targets] }),
            ...(slot.many && { many: true }),
          })),
        },
      ];
    }),
  ),
  // Sanity: every tile kind the model knows is placed above.
  allTileKinds: [...model.studioKinds],
};

const out = join(here, "../catalogue.json");
writeFileSync(out, `${JSON.stringify(catalogue, null, 2)}\n`);
console.log(`wrote ${out}: ${catalogue.allTileKinds.length} tile kinds, ${Object.keys(catalogue.modules).length} module kinds`);
