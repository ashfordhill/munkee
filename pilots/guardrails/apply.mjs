#!/usr/bin/env node
// Picks the guardrails in rules.json that apply to one Munkee blueprint.
//
//   node apply.mjs <blueprint.json>              the guardrails for that design, as Markdown
//   node apply.mjs <blueprint.json> --unmatched  the kinds in the design that no guardrail matched
//   node apply.mjs <blueprint.json> --questions  what a designer must answer before it is built
//   node apply.mjs --check                       checks rules.json against catalogue.json
//
// It needs only Node and the two JSON files beside it. README.md explains the match language.
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const ruleBook = readJson(join(here, "rules.json"));
const catalogue = readJson(join(here, "catalogue.json"));

class UsageError extends Error {}
const fail = (message) => {
  throw new UsageError(message);
};

// ---------------------------------------------------------------------------------------------
// The blueprint, indexed. Fields starting with "$" are computed here; every other field is the
// blueprint's own. The collections are what a rule's "from" may name.
// ---------------------------------------------------------------------------------------------

/** A tile's kind as a module link sees it (Munkee's studioComponentTargetKind). */
function targetKind(tile) {
  if (tile.$type === "external") return "external-api";
  return catalogue.targetKinds.includes(tile.kind) ? tile.kind : "application";
}

/**
 * The slot a module link fills. The blueprint names it only for "workload", so the rest is
 * worked out as Munkee does (moduleLinkSlot): the in-process slot that takes the target module's
 * kind, else the first slot, in catalogue order, that accepts the target tile's kind.
 */
function inferSlot(moduleKind, link, target) {
  const slots = catalogue.modules[moduleKind]?.slots ?? [];
  if (!target) return undefined;
  if (link.to.kind === "component") return slots.find((slot) => slot.module === target.kind)?.id;
  const kind = targetKind(target);
  const accepts = (slot) => slot.targets?.includes(kind);
  if (link.slot) return slots.find((slot) => slot.id === link.slot && accepts(slot))?.id;
  return slots.find((slot) => slot.id !== "workload" && accepts(slot))?.id;
}

function indexBlueprint(blueprint) {
  if (blueprint?.code === "UNSUPPORTED_BLUEPRINT_CONTENT")
    fail("This file is Munkee's refusal to serve blueprint version 2 for this design. Fetch it again with ?version=3.");
  if (!catalogue.blueprintVersions.includes(blueprint?.blueprint))
    fail(`Not a Munkee blueprint this script knows: "blueprint" is ${JSON.stringify(blueprint?.blueprint)}, expected ${catalogue.blueprintVersions.join(" or ")}.`);
  for (const key of ["services", "resources", "externals", "connections", "componentLinks", "entries", "actions"])
    if (!Array.isArray(blueprint[key])) fail(`Not a Munkee blueprint: "${key}" is missing.`);

  const tiles = new Map();
  const services = blueprint.services.map((row) => ({ ...row, $type: "service", $kind: row.kind }));
  const resources = blueprint.resources.map((row) => ({ ...row, $type: "resource", $kind: row.kind }));
  const externals = blueprint.externals.map((row) => ({
    ...row,
    $type: "external",
    $kind: row.source === "element" ? "external-api" : "external-system",
  }));
  for (const tile of [...services, ...resources, ...externals]) tiles.set(tile.id, tile);

  const modules = [];
  const moduleById = new Map();
  for (const service of services)
    for (const component of service.components ?? []) {
      const module = { ...component, $type: "module", $kind: component.kind, $host: service };
      modules.push(module);
      moduleById.set(module.id, module);
    }

  const connectionById = new Map();
  const connections = blueprint.connections.map((row) => {
    const connection = { ...row, $type: "connection", $from: tiles.get(row.from.id), $to: tiles.get(row.to.id) };
    connectionById.set(row.id, connection);
    return connection;
  });

  const moduleLinks = blueprint.componentLinks.map((row) => {
    const module = moduleById.get(row.from);
    const target = row.to.kind === "component" ? moduleById.get(row.to.id) : tiles.get(row.to.id);
    return {
      ...row,
      $type: "moduleLink",
      $module: module,
      $host: tiles.get(row.service),
      $target: target,
      $via: row.to.kind === "element" ? connectionById.get(row.to.via) : undefined,
      $slot: module ? inferSlot(module.kind, row, target) : undefined,
    };
  });

  // Flows. A lane's action enters at its entries and reaches every tile downstream of them, along
  // the links in their own direction (a queue's consume link runs from the queue to its consumer).
  const lanes = blueprint.actions.map((action) => action.lane);
  const entries = blueprint.entries.map((row) => ({ ...row, $type: "entry", $element: tiles.get(row.element) }));
  const outgoing = new Map();
  for (const connection of connections) {
    if (!connection.$from || !connection.$to) continue;
    if (!outgoing.has(connection.from.id)) outgoing.set(connection.from.id, []);
    outgoing.get(connection.from.id).push(connection.to.id);
  }
  const order = [];
  const placed = new Set();
  for (const tile of tiles.values()) tile.$lanes = [];
  for (const lane of lanes) {
    const reached = new Set();
    const queue = entries.filter((entry) => entry.lane === lane && entry.$element).map((entry) => entry.element);
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (reached.has(id)) continue;
      reached.add(id);
      if (!placed.has(id)) order.push(id);
      placed.add(id);
      queue.push(...(outgoing.get(id) ?? []));
    }
    for (const id of reached) tiles.get(id).$lanes.push(lane);
  }
  for (const id of tiles.keys()) if (!placed.has(id)) order.push(id);
  order.forEach((id, position) => {
    tiles.get(id).$order = position;
  });

  return {
    blueprint,
    tiles,
    order,
    hasFlows: blueprint.actions.length > 0 && entries.length > 0,
    collections: { services, resources, externals, tiles: [...tiles.values()], modules, connections, moduleLinks, entries },
  };
}

// ---------------------------------------------------------------------------------------------
// The match language: a list of steps, each binding one variable, joined by references.
// ---------------------------------------------------------------------------------------------

const at = (value, path) =>
  path.split(".").reduce((item, key) => (item === null || item === undefined ? undefined : item[key]), value);
const fromEnv = (env, path) => {
  const [name, ...rest] = path.split(".");
  return rest.length ? at(env[name], rest.join(".")) : env[name];
};
const expand = (list) =>
  list.flatMap((item) => {
    if (typeof item !== "string" || !item.startsWith("@")) return [item];
    const set = ruleBook.sets[item.slice(1)];
    if (!set) throw new Error(`rules.json names an unknown set ${item}`);
    return set;
  });

function holds(value, condition, env) {
  if (condition === null || typeof condition !== "object") return value === condition;
  if ("in" in condition) return expand(Array.isArray(condition.in) ? condition.in : [condition.in]).includes(value);
  if ("exists" in condition) return (value !== undefined && value !== null) === condition.exists;
  if ("gt" in condition) return typeof value === "number" && value > condition.gt;
  if ("ref" in condition) {
    const other = fromEnv(env, condition.ref);
    return other !== undefined && other !== null && value === other;
  }
  if ("neRef" in condition) {
    const other = fromEnv(env, condition.neRef);
    return value !== undefined && other !== undefined && value !== other;
  }
  throw new Error(`rules.json has an unknown condition ${JSON.stringify(condition)}`);
}
const passes = (row, where, env) =>
  Object.entries(where ?? {}).every(([path, condition]) =>
    path === "$or" ? condition.some((option) => passes(row, option, env)) : holds(at(row, path), condition, env),
  );

function* solve(steps, env, collections) {
  const [step, ...rest] = steps;
  if (!step) {
    yield env;
    return;
  }
  if (step.none) {
    if (solve(step.none, env, collections).next().done) yield* solve(rest, env, collections);
    return;
  }
  const candidates = step.is
    ? [fromEnv(env, step.is)].filter((row) => row !== undefined && row !== null)
    : collections[step.from];
  if (!candidates) throw new Error(`rules.json names an unknown collection "${step.from}"`);
  const rows = candidates.filter((row) => passes(row, step.where, env));
  if (!rows.length && step.optional) yield* solve(rest, { ...env, [step.bind]: null }, collections);
  for (const row of rows) yield* solve(rest, { ...env, [step.bind]: row }, collections);
}

// ---------------------------------------------------------------------------------------------
// Instances: one for each place a rule applies.
// ---------------------------------------------------------------------------------------------

const isPiece = (value) => value && ["service", "resource", "external", "module"].includes(value.$type);
const tileOf = (piece) => (piece.$type === "module" ? piece.$host : piece);
const kindsOf = (rule) => ({
  tiles: expand(rule.attachesTo.kinds.tiles),
  modules: expand(rule.attachesTo.kinds.modules),
});

function nameOf(value) {
  if (value.$type === "connection") return `${value.$from?.name ?? value.from.id} → ${value.$to?.name ?? value.to.id}`;
  if (typeof value.name === "string") return value.name;
  throw new Error("a placeholder names something that has no name");
}

/** "{var}", "{var.path}", "{var.path[ unit]|other.path|[words used when nothing is set]}". */
function render(template, env, ruleId) {
  return template.replace(/\{([^{}]+)\}/g, (_, body) => {
    for (const option of body.split("|")) {
      const literal = /^\[(.*)\]$/.exec(option.trim());
      if (literal) return literal[1];
      const parts = /^([A-Za-z][\w$.-]*)(?:\[(.*)\])?$/.exec(option.trim());
      if (!parts) throw new Error(`${ruleId}: cannot read placeholder {${body}}`);
      const value = fromEnv(env, parts[1]);
      if (value === undefined || value === null) continue;
      return `${typeof value === "object" ? nameOf(value) : value}${parts[2] ?? ""}`;
    }
    throw new Error(`${ruleId}: placeholder {${body}} has no value in this design and no fallback`);
  });
}

function instancesOf(rule, index) {
  const { attach, anchor, flowOf = [anchor], match } = rule.attachesTo;
  const allowed = kindsOf(rule);
  const seen = new Set();
  const found = [];
  for (const env of solve(match, {}, index.collections)) {
    const pieces = attach.map((name) => env[name]).filter(Boolean);
    const key = attach.map((name) => `${env[name]?.$type ?? "-"}:${env[name]?.id ?? "-"}`).join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    for (const piece of pieces) {
      if (!isPiece(piece)) throw new Error(`${rule.id}: "attach" names something that is neither a tile nor a module`);
      const declared = piece.$type === "module" ? allowed.modules : allowed.tiles;
      if (!declared.includes(piece.$kind))
        throw new Error(`${rule.id}: attached to a ${piece.$kind}, which its "kinds" do not list`);
    }
    const lanes = new Set(flowOf.flatMap((name) => (env[name] ? tileOf(env[name]).$lanes : [])));
    found.push({
      rule,
      anchor: env[anchor],
      pieces,
      lanes: index.blueprint.actions.map((action) => action.lane).filter((lane) => lanes.has(lane)),
      text: render(rule.text, env, rule.id),
      why: render(rule.why, env, rule.id),
      observe: render(rule.observe, env, rule.id),
    });
  }
  return found;
}
const allInstances = (index) => ruleBook.rules.flatMap((rule) => instancesOf(rule, index));

// ---------------------------------------------------------------------------------------------
// Output.
// ---------------------------------------------------------------------------------------------

const kindLabel = (piece) =>
  piece.$type === "module" ? `${piece.kind} module` : piece.$kind === "queue" ? `queue, ${piece.settings.mode}` : piece.$kind;
const pieceLabel = (piece) => (piece.$type === "module" ? `${piece.$host.name} › ${piece.name}` : piece.name);
const list = (items) =>
  items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

function markdown(index) {
  const { blueprint } = index;
  const instances = allInstances(index);
  const actionName = new Map(blueprint.actions.map((action) => [action.lane, action.name]));
  const flowName = (lane) => `${actionName.get(lane)} (${lane} lane)`;
  const out = [];
  const title = blueprint.system?.name || "this design";
  out.push(`# Guardrails for ${title}`, "");
  out.push(
    `Picked from ${ruleBook.rules.length} generic guardrails for the design at revision ${blueprint.revision} ` +
      `(blueprint version ${blueprint.blueprint}): ${new Set(instances.map((item) => item.rule.id)).size} of them apply here, ` +
      `at ${instances.length} places. Each is listed once, under the piece whose builder has to act on it; ` +
      `"with" names the other pieces it is about. "Check" is what a tester can do from outside.`,
    "",
  );
  if (index.hasFlows) {
    out.push("Flows in this design:", "");
    for (const action of blueprint.actions) {
      const entered = blueprint.entries.filter((entry) => entry.lane === action.lane).map((entry) => index.tiles.get(entry.element).name);
      const reached = index.order
        .map((id) => index.tiles.get(id))
        .filter((tile) => tile.$lanes.includes(action.lane) && !entered.includes(tile.name))
        .map((tile) => tile.name);
      out.push(
        `- **${flowName(action.lane)}** ` +
          (entered.length ? `enters at ${list(entered)}` : "has no entry yet") +
          (reached.length ? ` and reaches ${list(reached)}.` : "."),
      );
    }
    out.push("");
  }

  // Pieces in flow order: each tile, then its modules as the blueprint lists them.
  const position = (piece) =>
    piece.$type === "module"
      ? [piece.$host.$order, 1 + piece.$host.components.findIndex((item) => item.id === piece.id)]
      : [piece.$order, 0];
  const groups = new Map();
  for (const item of instances) {
    const key = `${item.anchor.$type}:${item.anchor.id}`;
    if (!groups.has(key)) groups.set(key, { piece: item.anchor, items: [] });
    groups.get(key).items.push(item);
  }
  const ordered = [...groups.values()].sort((a, b) => {
    const [x, y] = [position(a.piece), position(b.piece)];
    return x[0] - y[0] || x[1] - y[1];
  });
  // Flows in Munkee's band order: only the first lane, both, only the second, none.
  const band = (lanes) => {
    const all = blueprint.actions.map((action) => action.lane);
    if (!lanes.length) return all.length + 1;
    return lanes.length > 1 ? 0.5 : all.indexOf(lanes[0]);
  };
  for (const group of ordered) {
    out.push(`## ${pieceLabel(group.piece)} (${kindLabel(group.piece)})`, "");
    const byFlow = new Map();
    for (const item of group.items) {
      const key = item.lanes.join("+");
      if (!byFlow.has(key)) byFlow.set(key, { lanes: item.lanes, items: [] });
      byFlow.get(key).items.push(item);
    }
    for (const flow of [...byFlow.values()].sort((a, b) => band(a.lanes) - band(b.lanes))) {
      if (index.hasFlows)
        out.push(
          flow.lanes.length
            ? `### ${flow.lanes.length > 1 ? "Flows" : "Flow"}: ${list(flow.lanes.map(flowName))}`
            : "### Outside the flows (no action reaches it)",
          "",
        );
      for (const item of flow.items) {
        // A module of the piece's own service is named plainly; any other module with its service.
        const home = tileOf(item.anchor);
        const others = item.pieces
          .filter((piece) => piece !== item.anchor)
          .map((piece) =>
            piece.$type === "module" && piece.$host === home
              ? `${item.anchor.$type === "module" ? "the" : "its"} module ${piece.name}`
              : pieceLabel(piece),
          );
        out.push(`- **\`${item.rule.id}\`**${others.length ? ` (with ${list(others)})` : ""}`);
        out.push(`  - ${item.text}`, `  - Why: ${item.why}`, `  - Check: ${item.observe}`);
      }
      out.push("");
    }
  }
  if (!instances.length) out.push("No guardrail matched this design.", "");
  return out.join("\n");
}

function unmatched(index) {
  const instances = allInstances(index);
  const reached = new Set(instances.flatMap((item) => item.pieces.map((piece) => `${piece.$type}:${piece.id}`)));
  const pieces = [
    ...index.order.map((id) => index.tiles.get(id)),
    ...index.collections.modules,
  ];
  const byKind = new Map();
  for (const piece of pieces) {
    const key = `${piece.$type === "module" ? "module" : "tile"} kind \`${piece.$kind}\``;
    if (!byKind.has(key)) byKind.set(key, { key, kind: piece.$kind, module: piece.$type === "module", all: [], missed: [] });
    byKind.get(key).all.push(piece);
    if (!reached.has(`${piece.$type}:${piece.id}`)) byKind.get(key).missed.push(piece);
  }
  const out = [`# Kinds in ${index.blueprint.system?.name || "this design"} that no guardrail matched`, ""];
  const whole = [...byKind.values()].filter((entry) => entry.missed.length === entry.all.length);
  for (const entry of whole) {
    const reason = ruleBook.uncovered.find(
      (item) => item.kind === entry.kind && (item.type === "module") === entry.module,
    );
    const rules = ruleBook.rules.filter((rule) => kindsOf(rule)[entry.module ? "modules" : "tiles"].includes(entry.kind));
    out.push(
      `- ${entry.key}: ${list(entry.all.map(pieceLabel))}. ` +
        (reason
          ? `Left without a guardrail on purpose. ${reason.why}`
          : `It has guardrails (${rules.map((rule) => rule.id).join(", ")}), but none of their patterns is drawn here.`),
    );
  }
  if (!whole.length) out.push("None: every kind in this design is matched by at least one guardrail.");
  const partial = [...byKind.values()].filter((entry) => entry.missed.length && entry.missed.length < entry.all.length);
  if (partial.length) {
    out.push("", "Pieces that no guardrail reached, although their kind is matched elsewhere in this design:", "");
    for (const entry of partial) out.push(`- ${entry.key}: ${list(entry.missed.map(pieceLabel))}.`);
  }
  out.push("");
  return out.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Questions: what a designer must answer before the rules can be built without guessing. A rule
// names its questions and raises them wherever it matches, with its own binding; a question may
// also have a match of its own. Each is asked once for its scope: the design, a piece, or a link.
// ---------------------------------------------------------------------------------------------

const questionBook = ruleBook.questions ?? [];
/** A setting Munkee writes as "unspecified" says nothing. */
const blank = (value) => value === undefined || value === null || value === "unspecified";
const rootsIn = (text) =>
  [...text.matchAll(/\{([^{}]+)\}/g)].flatMap(([, body]) =>
    body
      .split("|")
      .map((option) => option.trim())
      .filter((option) => !/^\[.*\]$/.test(option))
      .map((option) => option.split(/[.[]/)[0]),
  );
const wordsOf = (question) => [
  question.ask,
  question.why,
  question.answer,
  ...(question.choices ?? []).flatMap((item) => [item.choice, item.when]),
];
/** Every variable a question reads: the pieces it is about, and whatever its notes quote. */
const variablesOf = (question) =>
  new Set([
    ...question.about,
    ...(question.concerns ?? []),
    ...(question.settledBy ?? []).map((path) => path.split(".")[0]),
    ...(question.known ?? []).flatMap((fact) => [fact.path.split(".")[0], ...rootsIn(fact.says)]),
    ...wordsOf(question).flatMap(rootsIn),
  ]);

function raisedQuestions(index) {
  const byId = new Map(questionBook.map((question) => [question.id, question]));
  const found = new Map();
  const raise = (question, env, as, ruleId) => {
    // The question's own variables, read from the binding of whatever raises it.
    const own = {};
    for (const name of variablesOf(question)) own[name] = fromEnv(env, as?.[name] ?? name);
    const about = question.about.map((name) => own[name]);
    if (!about.every(isPiece)) return;
    const key = [question.id, ...about.map((piece) => `${piece.$type}:${piece.id}`)].join("|");
    if (!found.has(key))
      found.set(key, {
        question,
        about,
        rules: [],
        known: [],
        concerns: [],
        settled:
          (question.settledBy ?? []).length > 0 && question.settledBy.every((path) => !blank(fromEnv(own, path))),
        ask: render(question.ask, own, question.id),
        why: render(question.why, own, question.id),
        answer: render(question.answer, own, question.id),
        choices: (question.choices ?? []).map((item) => ({
          choice: render(item.choice, own, question.id),
          when: render(item.when, own, question.id),
        })),
      });
    const item = found.get(key);
    if (ruleId && !item.rules.includes(ruleId)) item.rules.push(ruleId);
    for (const fact of question.known ?? []) {
      if (blank(fromEnv(own, fact.path))) continue;
      const says = render(fact.says, own, question.id);
      if (!item.known.includes(says)) item.known.push(says);
    }
    for (const name of question.concerns ?? [])
      if (isPiece(own[name]) && !item.concerns.includes(own[name])) item.concerns.push(own[name]);
  };
  for (const rule of ruleBook.rules) {
    if (!rule.questions?.length) continue;
    for (const env of solve(rule.attachesTo.match, {}, index.collections))
      for (const ref of rule.questions) raise(byId.get(ref.id ?? ref), env, ref.as, rule.id);
  }
  for (const question of questionBook)
    if (question.attachesTo)
      for (const env of solve(question.attachesTo.match, {}, index.collections)) raise(question, env);
  // In the order of rules.json, so that the list reads the same from run to run.
  const rank = new Map(questionBook.map((question, position) => [question.id, position]));
  return [...found.values()].sort((a, b) => rank.get(a.question.id) - rank.get(b.question.id));
}

function questionsMarkdown(index) {
  const { blueprint } = index;
  const all = raisedQuestions(index);
  const open = all.filter((item) => !item.settled);
  const settled = all.filter((item) => item.settled);
  const count = (scope) => open.filter((item) => item.question.scope === scope).length;
  const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  const out = [`# Questions for ${blueprint.system?.name || "this design"}`, ""];
  out.push(
    `The design at revision ${blueprint.revision} (blueprint version ${blueprint.blueprint}) leaves ${open.length} ` +
      `${open.length === 1 ? "question" : "questions"} open that a builder would otherwise have to guess: ` +
      `${count("design")} for the whole design, ${count("piece")} for single pieces and ${count("link")} for links. ` +
      `Each is asked once, under the piece it is about; "with" names the other end of a link. ` +
      (settled.length
        ? `${settled.length} more ${settled.length === 1 ? "is" : "are"} answered by settings in the design and listed at the end to be confirmed.`
        : "None is answered by a setting already in the design."),
    "",
  );
  const lines = (item) => {
    const others = item.about.slice(1).map(pieceLabel);
    const text = [`- **\`${item.question.id}\`**${others.length ? ` (with ${list(others)})` : ""} ${item.ask}`];
    text.push(`  - Why it matters: ${item.why}`, `  - A complete answer: ${item.answer}`);
    if (item.choices.length) {
      text.push("  - Choices:");
      for (const each of item.choices) text.push(`    - ${each.choice}. ${each.when}`);
    }
    if (item.known.length) text.push(`  - The design already says: ${item.known.join("; ")}.`);
    if (item.concerns.length) text.push(`  - Concerns: ${list(item.concerns.map(pieceLabel))}.`);
    if (item.rules.length) text.push(`  - Needed by: ${item.rules.map((id) => `\`${id}\``).join(", ")}.`);
    return text;
  };
  const whole = open.filter((item) => !item.about.length);
  if (whole.length) {
    out.push("## The whole design", "");
    for (const item of whole) out.push(...lines(item));
    out.push("");
  }
  // Pieces in the same order as the guardrails: each tile in flow order, then its modules.
  const place = (piece) =>
    piece.$type === "module"
      ? [piece.$host.$order, 1 + piece.$host.components.findIndex((each) => each.id === piece.id)]
      : [piece.$order, 0];
  const groups = new Map();
  for (const item of open.filter((each) => each.about.length)) {
    const piece = item.about[0];
    const key = `${piece.$type}:${piece.id}`;
    if (!groups.has(key)) groups.set(key, { piece, items: [] });
    groups.get(key).items.push(item);
  }
  const ordered = [...groups.values()].sort((a, b) => {
    const [x, y] = [place(a.piece), place(b.piece)];
    return x[0] - y[0] || x[1] - y[1];
  });
  for (const group of ordered) {
    out.push(`## ${pieceLabel(group.piece)} (${kindLabel(group.piece)})`, "");
    for (const item of group.items) out.push(...lines(item));
    out.push("");
  }
  if (!open.length) out.push("No question is open for this design.", "");
  if (settled.length) {
    out.push(
      "## Answered by settings already in the design",
      "",
      "Confirm that each value was chosen: Munkee fills some settings in by itself when a module is added.",
      "",
    );
    for (const item of settled) {
      const about = item.about.length ? ` for ${list(item.about.map(pieceLabel))}` : "";
      out.push(`- **\`${item.question.id}\`**${about}: ${sentence(item.known.join("; "))}.`);
    }
    out.push("");
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------------------------
// --check: rules.json against itself and against the catalogue snapshot.
// ---------------------------------------------------------------------------------------------

function check() {
  const problems = [];
  const report = (id, message) => problems.push(`${id}: ${message}`);
  const tileKinds = [...catalogue.allTileKinds, "external-system"];
  const moduleKinds = Object.keys(catalogue.modules);
  const collections = ["services", "resources", "externals", "tiles", "modules", "connections", "moduleLinks", "entries"];
  const topics = Object.keys(ruleBook.topics);
  // Words a guardrail may not use: products, hosting, and the lines of business in the catalogue.
  const banned =
    /\b(redis|valkey|memcached|postgres\w*|mysql|sqlite|mongo\w*|kafka|rabbit\w*|sqs|s3|aws|google|cloudflare|stripe|auth0|keycloak|oidc|docker|kubernetes|pod|container|video|payment\w*|shop\w*|email)\b/i;
  const ids = new Set();
  const covered = { tiles: new Set(), modules: new Set() };
  const questions = new Map(questionBook.map((question) => [question.id, question]));
  const asked = new Set();
  // Words by which a rule leaves something for the designer to decide.
  const leavesOpen = /chosen and written|written down|in writing|written choice|the design (sets|allows|says|names)/;
  for (const rule of ruleBook.rules) {
    const id = rule.id ?? "(no id)";
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id)) report(id, "the id is not lowercase words joined by hyphens");
    if (ids.has(id)) report(id, "the id is used twice");
    ids.add(id);
    for (const field of ["text", "why", "observe"])
      if (typeof rule[field] !== "string" || !rule[field].trim()) report(id, `"${field}" is missing`);
    if (!Array.isArray(rule.covers) || !rule.covers.length) report(id, '"covers" is empty');
    for (const topic of rule.covers ?? []) if (!topics.includes(topic)) report(id, `unknown topic "${topic}"`);
    const attaches = rule.attachesTo ?? {};
    for (const field of ["summary", "kinds", "match", "attach", "anchor"])
      if (attaches[field] === undefined) report(id, `"attachesTo.${field}" is missing`);
    if (problems.some((line) => line.startsWith(`${id}:`))) continue;

    if (!/^(When|Because) /.test(rule.text)) report(id, 'the text starts with neither "When" nor "Because"');
    if (rule.text.startsWith("Because ") && !/ must /.test(rule.text.split(",")[0]))
      report(id, 'a "Because" guardrail says in its first clause what must be coordinated');
    for (const field of ["text", "why", "observe"]) {
      const plain = rule[field].replace(/\{[^{}]*\}/g, "X");
      if (/\d/.test(plain)) report(id, `"${field}" contains a number the designer did not choose`);
      if (banned.test(rule[field])) report(id, `"${field}" names a product, a host or a line of business: ${banned.exec(rule[field])[0]}`);
      if (!/[.]$/.test(plain.trim())) report(id, `"${field}" does not end with a full stop`);
      if (field !== "text" && /[.!?]\s+\S/.test(plain)) report(id, `"${field}" is more than one sentence`);
    }
    const bound = new Set();
    const walk = (steps, inner) => {
      for (const step of steps) {
        if (step.none) {
          walk(step.none, true);
          continue;
        }
        if (!step.bind) report(id, "a match step binds nothing");
        if (!step.is && !collections.includes(step.from)) report(id, `unknown collection "${step.from}"`);
        if (step.is && !bound.has(step.is.split(".")[0])) report(id, `"is": "${step.is}" uses a variable that is not bound yet`);
        const refs = JSON.stringify(step.where ?? {}).matchAll(/"(?:ref|neRef)":"([^".]+)/g);
        for (const [, name] of refs) if (!bound.has(name)) report(id, `a reference uses "${name}" before it is bound`);
        if (!inner || step.bind) bound.add(step.bind);
      }
    };
    walk(attaches.match, false);
    for (const name of [...attaches.attach, attaches.anchor, ...(attaches.flowOf ?? [])])
      if (!bound.has(name)) report(id, `"${name}" is not bound by the match`);
    if (leavesOpen.test(rule.text) && !rule.questions?.length) report(id, "leaves something to be chosen and asks no question about it");
    for (const ref of rule.questions ?? []) {
      const question = questions.get(ref.id ?? ref);
      if (!question) {
        report(id, `asks an unknown question "${ref.id ?? ref}"`);
        continue;
      }
      asked.add(question.id);
      for (const [name, path] of Object.entries(ref.as ?? {})) {
        if (!variablesOf(question).has(name)) report(id, `maps "${name}", which question ${question.id} does not use`);
        if (!bound.has(path.split(".")[0])) report(id, `maps "${name}" to "${path}", which the match does not bind`);
      }
      for (const name of question.about ?? [])
        if (!bound.has((ref.as?.[name] ?? name).split(".")[0]))
          report(id, `asks ${question.id} but binds nothing for "${name}", which the question is about`);
    }
    if (!attaches.attach.includes(attaches.anchor)) report(id, "the anchor is not among the attached pieces");
    for (const field of ["text", "why", "observe"])
      for (const [, body] of rule[field].matchAll(/\{([^{}]+)\}/g))
        for (const option of body.split("|")) {
          if (/^\[.*\]$/.test(option.trim())) continue;
          const name = option.trim().split(/[.[]/)[0];
          if (!bound.has(name)) report(id, `placeholder {${body}} uses "${name}", which the match does not bind`);
        }
    let kinds;
    try {
      kinds = kindsOf(rule);
    } catch (error) {
      report(id, error.message);
      continue;
    }
    for (const kind of kinds.tiles) tileKinds.includes(kind) ? covered.tiles.add(kind) : report(id, `unknown tile kind "${kind}"`);
    for (const kind of kinds.modules)
      moduleKinds.includes(kind) ? covered.modules.add(kind) : report(id, `unknown module kind "${kind}"`);
  }
  for (const item of ruleBook.uncovered) {
    const known = item.type === "module" ? moduleKinds : tileKinds;
    if (!known.includes(item.kind)) report("uncovered", `unknown ${item.type} kind "${item.kind}"`);
    if (covered[item.type === "module" ? "modules" : "tiles"].has(item.kind))
      report("uncovered", `${item.kind} is listed as left out, but a rule attaches to it`);
  }
  const leftOut = (type) => ruleBook.uncovered.filter((item) => item.type === type).map((item) => item.kind);
  for (const kind of tileKinds)
    if (!covered.tiles.has(kind) && !leftOut("tile").includes(kind)) report("coverage", `tile kind "${kind}" has no rule and no reason`);
  for (const kind of moduleKinds)
    if (!covered.modules.has(kind) && !leftOut("module").includes(kind)) report("coverage", `module kind "${kind}" has no rule and no reason`);

  // The questions themselves.
  const scopes = { design: (about) => about.length === 0, piece: (about) => about.length === 1, link: (about) => about.length > 1 };
  const seen = new Set();
  for (const question of questionBook) {
    const id = `question ${question.id ?? "(no id)"}`;
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(question.id ?? "")) report(id, "the id is not lowercase words joined by hyphens");
    if (seen.has(question.id)) report(id, "the id is used twice");
    seen.add(question.id);
    for (const field of ["ask", "why", "answer"])
      if (typeof question[field] !== "string" || !question[field].trim()) report(id, `"${field}" is missing`);
    if (!scopes[question.scope]) report(id, `"scope" is none of design, piece and link`);
    if (!Array.isArray(question.about)) report(id, '"about" is missing');
    if (problems.some((line) => line.startsWith(`${id}:`))) continue;
    if (!scopes[question.scope](question.about))
      report(id, `a question for ${question.scope === "design" ? "the whole design is about no piece" : question.scope === "piece" ? "a piece is about one piece" : "a link is about two pieces or more"}`);
    if (!/\?$/.test(question.ask)) report(id, '"ask" does not end with a question mark');
    for (const field of ["why", "answer"]) if (!/[.]$/.test(question[field])) report(id, `"${field}" does not end with a full stop`);
    for (const field of ["ask", "why"])
      if (/[.!?]\s+\S/.test(question[field].replace(/\{[^{}]*\}/g, "X"))) report(id, `"${field}" is more than one sentence`);
    for (const text of [...wordsOf(question), ...(question.known ?? []).map((fact) => fact.says)]) {
      if (typeof text !== "string" || !text.trim()) {
        report(id, "a choice or a note has no words");
        continue;
      }
      if (/\d/.test(text.replace(/\{[^{}]*\}/g, "X"))) report(id, `contains a number the designer did not choose: "${text.slice(0, 40)}"`);
      if (banned.test(text)) report(id, `names a product, a host or a line of business: ${banned.exec(text)[0]}`);
    }
    // What is printed must read the same wherever the question is raised: only the pieces it is about.
    for (const name of wordsOf(question).flatMap(rootsIn))
      if (!question.about.includes(name)) report(id, `its words use "${name}", which it is not about`);
    for (const path of question.settledBy ?? [])
      if (!question.about.includes(path.split(".")[0])) report(id, `"settledBy" reads "${path}", which it is not about`);
    for (const path of question.settledBy ?? [])
      if (!(question.known ?? []).some((fact) => fact.path === path)) report(id, `"settledBy" names "${path}" but no note says what it holds`);
    if (question.attachesTo) {
      const names = new Set((question.attachesTo.match ?? []).map((step) => step.bind));
      for (const name of question.about) if (!names.has(name)) report(id, `its own match does not bind "${name}"`);
    } else if (!asked.has(question.id)) report(id, "no rule asks it and it has no match of its own");
  }

  const lines = [`${ruleBook.rules.length} guardrails.`, "", "By topic:"];
  for (const topic of topics)
    lines.push(`  ${String(ruleBook.rules.filter((rule) => rule.covers.includes(topic)).length).padStart(3)}  ${ruleBook.topics[topic]}`);
  const count = (kind, type) => ruleBook.rules.filter((rule) => kindsOf(rule)[type].includes(kind)).length;
  lines.push("", "Guardrails that can attach to each tile kind:");
  for (const kind of tileKinds) lines.push(`  ${String(count(kind, "tiles")).padStart(3)}  ${kind}`);
  lines.push("", "Guardrails that can attach to each module kind:");
  for (const kind of moduleKinds) lines.push(`  ${String(count(kind, "modules")).padStart(3)}  ${kind}`);
  const asking = ruleBook.rules.filter((rule) => rule.questions?.length).length;
  lines.push("", `${questionBook.length} questions, asked by ${asking} of the guardrails:`);
  for (const scope of Object.keys(scopes))
    lines.push(`  ${String(questionBook.filter((question) => question.scope === scope).length).padStart(3)}  once for ${scope === "design" ? "the whole design" : `each ${scope}`}`);
  lines.push("", problems.length ? `${problems.length} problems:` : "No problems found.", ...problems.map((line) => `  ${line}`));
  return { text: lines.join("\n"), ok: !problems.length };
}

// ---------------------------------------------------------------------------------------------

function main(argv) {
  const flags = argv.filter((arg) => arg.startsWith("--"));
  const files = argv.filter((arg) => !arg.startsWith("--"));
  const unknown = flags.find((flag) => !["--unmatched", "--questions", "--check"].includes(flag));
  if (unknown) fail(`Unknown option ${unknown}.`);
  if (flags.includes("--check")) {
    const result = check();
    console.log(result.text);
    return result.ok ? 0 : 1;
  }
  if (files.length !== 1) fail("Give one blueprint file.");
  let blueprint;
  try {
    blueprint = readJson(files[0]);
  } catch (error) {
    fail(`Cannot read ${files[0]} as JSON: ${error.message}`);
  }
  const index = indexBlueprint(blueprint);
  if (flags.includes("--questions")) console.log(questionsMarkdown(index));
  else console.log(flags.includes("--unmatched") ? unmatched(index) : markdown(index));
  return 0;
}

/** For tests: the same steps the command line takes, on a blueprint already read. */
export const guardrailsFor = (blueprint) => {
  const index = indexBlueprint(blueprint);
  return {
    instances: allInstances(index),
    markdown: markdown(index),
    unmatched: unmatched(index),
    questions: raisedQuestions(index),
    questionsMarkdown: questionsMarkdown(index),
  };
};
export { check, ruleBook };

// Run only as a command, not when a test imports this file.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\n\nUsage: node apply.mjs <blueprint.json> [--unmatched | --questions]\n       node apply.mjs --check`);
    process.exitCode = 2;
  }
}
