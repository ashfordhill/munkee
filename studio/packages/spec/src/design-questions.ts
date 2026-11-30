/**
 * The questions a design raises: what a builder would otherwise have to decide alone (a time
 * limit, a choice between two ways, the name of a store), put to the designer while the design is
 * drawn. `design-questions.json` holds them as data:
 *
 * - `questions`: each question, with a stable `id`, the words to ask (`ask`), why it matters
 *   (`why`), what a complete answer says (`answer`), the sensible `choices` where there are few,
 *   the settings that bear on it (`known`), that hold every value it asks for but may be Munkee's
 *   own (`settledBy`: the question stays open until someone confirms them), or that answer it
 *   outright because only the designer ever sets them (`answeredBy`), the pieces it is
 *   about (`about`: none for the whole design, one for a piece, two or more for a link), and where
 *   a design often lacks what it asks about, the usual reason it does not apply (`notHere`), which
 *   the inspector offers as one click. A question may also have matches of its own (`attachesTo`:
 *   one, or a list), which raise it as a situation does; the questions written for Munkee itself
 *   rather than taken from a guardrail are raised that way.
 * - `situations`: the patterns of pieces that raise questions. Each has the id of the guardrail it
 *   comes from (`pilots/guardrails/rules.json` reads its places from here), a `summary` in words, a
 *   `match` and the questions it `asks`, with `as` naming which of its variables stands for a
 *   question's variable where the names differ.
 * - `sets`: named lists of kinds that matches use as `@name`.
 *
 * A match runs over a blueprint (`studio-blueprint.ts`, version 2 or 3) read into eight
 * collections; fields starting with `$` are worked out here. A question is raised once for its id
 * and the pieces it is about, whatever raises it, and is not raised where a piece it is about is
 * not drawn. If every `settledBy` setting has a value, the settings may answer it once confirmed.
 * If an `answeredBy` entry holds for every match that raises it, the settings answer it in that
 * entry's words; an answer written in words comes first.
 *
 * This file imports nothing but its data, so plain Node can load it (`pilots/guardrails/apply.mjs`
 * does). The studio layer is `studio-questions.ts`.
 */
import data from "./design-questions.json" with { type: "json" };

/** A blueprint row, or a worked-out piece of one: blueprint fields by their own names, plus `$` fields. */
export type QuestionRow = { readonly [field: string]: unknown };
/** What a match step's `from` may name. */
export type QuestionCollections = Readonly<Record<string, readonly QuestionRow[]>>;

type Condition =
  | string
  | number
  | boolean
  | null
  | { in: string | readonly string[] }
  | { exists: boolean }
  | { gt: number }
  | { ref: string }
  | { neRef: string };
export type QuestionWhere = { readonly [path: string]: Condition | readonly QuestionWhere[] };
export type QuestionMatchStep =
  | {
      bind: string;
      from?: string;
      is?: string;
      where?: QuestionWhere;
      optional?: boolean;
    }
  | { none: readonly QuestionMatchStep[] };
export type QuestionChoice = { choice: string; when: string };
/** A match of a question's own, with what it matches in words. */
export type QuestionAttachment = { summary: string; match: readonly QuestionMatchStep[] };
export type QuestionDefinition = {
  id: string;
  scope: "design" | "piece" | "link";
  about: readonly string[];
  ask: string;
  why: string;
  /** What a complete answer says. */
  answer: string;
  choices?: readonly QuestionChoice[];
  known?: readonly { path: string; says: string }[];
  settledBy?: readonly string[];
  /**
   * Settings that answer it outright, because only the designer sets them (a database's Split or
   * Copies, never written by Munkee): the first entry whose `where` holds (paths from the
   * question's variables, such as "database.settings.split") gives the answer in its words
   * (`says`).
   */
  answeredBy?: readonly { where: QuestionWhere; says: string }[];
  concerns?: readonly string[];
  /** The usual reason it does not apply, for designs that lack what it asks about. */
  notHere?: string;
  attachesTo?: QuestionAttachment | readonly QuestionAttachment[];
};
export type QuestionAsk = string | { id: string; as: Readonly<Record<string, string>> };
export type QuestionSituation = {
  id: string;
  summary: string;
  match: readonly QuestionMatchStep[];
  asks: readonly QuestionAsk[];
};
export type QuestionBook = {
  version: number;
  about: string;
  sets: Readonly<Record<string, readonly string[]>>;
  questions: readonly QuestionDefinition[];
  situations: readonly QuestionSituation[];
};

export const questionBook = data as unknown as QuestionBook;

/** A question's own matches (`attachesTo`), as a list. */
export const questionAttachments = (question: QuestionDefinition): readonly QuestionAttachment[] =>
  question.attachesTo === undefined
    ? []
    : "match" in question.attachesTo
      ? [question.attachesTo as QuestionAttachment]
      : (question.attachesTo as readonly QuestionAttachment[]);

/** What a module link's slot is worked out from: each module kind's slots, in catalogue order. */
export type QuestionCatalogue = {
  /** The tile kinds a module link sees by their own kind; any other tile is an "application". */
  targetKinds: readonly string[];
  slots: (
    moduleKind: string,
  ) => readonly { id: string; module?: string; targets?: readonly string[] }[] | undefined;
  /**
   * A setting's value in the words the inspector shows for it ("Traefik" for `traefik`), for a
   * tile or a module row and a path such as "settings.provider"; undefined keeps the value.
   */
  label?: (piece: QuestionRow, path: string, value: unknown) => string | undefined;
};

/** The parts of a blueprint the questions read. */
export type QuestionBlueprint = {
  services: readonly QuestionRow[];
  resources: readonly QuestionRow[];
  externals: readonly QuestionRow[];
  connections: readonly QuestionRow[];
  componentLinks: readonly QuestionRow[];
  entries: readonly QuestionRow[];
};

const at = (value: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (item, key) =>
        item === null || item === undefined ? undefined : (item as Record<string, unknown>)[key],
      value,
    );
type Env = Readonly<Record<string, unknown>>;
const fromEnv = (env: Env, path: string) => {
  const [name = "", ...rest] = path.split(".");
  return rest.length ? at(env[name], rest.join(".")) : env[name];
};
const field = (row: unknown, name: string) => at(row, name);

/**
 * The blueprint read into the eight collections a match may name: `services`, `resources`,
 * `externals`, `tiles` (the three together), `modules`, `connections`, `moduleLinks` and
 * `entries`, each row with its `$` fields.
 */
export function questionCollections(
  blueprint: QuestionBlueprint,
  catalogue: QuestionCatalogue,
): QuestionCollections {
  const tiles = new Map<string, QuestionRow>();
  // `$labels`: each setting's value in the inspector's words, by path, where they differ.
  const labelled = (row: QuestionRow): QuestionRow => {
    const settings = row.settings;
    if (!catalogue.label || !settings || typeof settings !== "object") return row;
    const labels: Record<string, string> = {};
    for (const [key, value] of Object.entries(settings)) {
      const words = catalogue.label(row, `settings.${key}`, value);
      if (words !== undefined && words !== String(value)) labels[`settings.${key}`] = words;
    }
    return Object.keys(labels).length ? { ...row, $labels: labels } : row;
  };
  const services = blueprint.services.map(
    (row): QuestionRow =>
      labelled({
        ...row,
        $type: "service",
        $kind: row.kind,
      }),
  );
  const resources = blueprint.resources.map(
    (row): QuestionRow =>
      labelled({
        ...row,
        $type: "resource",
        $kind: row.kind,
      }),
  );
  const externals = blueprint.externals.map(
    (row): QuestionRow =>
      labelled({
        ...row,
        $type: "external",
        $kind: row.source === "element" ? "external-api" : "external-system",
      }),
  );
  for (const tile of [...services, ...resources, ...externals]) tiles.set(String(tile.id), tile);

  const modules: QuestionRow[] = [];
  const moduleById = new Map<string, QuestionRow>();
  for (const service of services)
    for (const component of (service.components as readonly QuestionRow[] | undefined) ?? []) {
      const module: QuestionRow = labelled({
        ...component,
        $type: "module",
        $kind: component.kind,
        $host: service,
      });
      modules.push(module);
      moduleById.set(String(module.id), module);
    }

  const connectionById = new Map<string, QuestionRow>();
  const connections = blueprint.connections.map((row) => {
    const connection: QuestionRow = {
      ...row,
      $type: "connection",
      $from: tiles.get(String(field(row, "from.id"))),
      $to: tiles.get(String(field(row, "to.id"))),
    };
    connectionById.set(String(row.id), connection);
    return connection;
  });

  // The slot a module link fills. The blueprint names it only for "workload", so the rest is
  // worked out as `moduleLinkSlot` does: the in-process slot that takes the target module's kind,
  // else the first slot, in catalogue order, that accepts the target tile's kind.
  const targetKind = (tile: QuestionRow) =>
    tile.$type === "external"
      ? "external-api"
      : catalogue.targetKinds.includes(String(tile.kind))
        ? String(tile.kind)
        : "application";
  const slotOf = (moduleKind: string, link: QuestionRow, target: QuestionRow | undefined) => {
    const slots = catalogue.slots(moduleKind) ?? [];
    if (!target) return undefined;
    if (field(link, "to.kind") === "component")
      return slots.find((slot) => slot.module === target.kind)?.id;
    const kind = targetKind(target);
    const accepts = (slot: (typeof slots)[number]) => !!slot.targets?.includes(kind);
    if (link.slot) return slots.find((slot) => slot.id === link.slot && accepts(slot))?.id;
    return slots.find((slot) => slot.id !== "workload" && accepts(slot))?.id;
  };
  const moduleLinks = blueprint.componentLinks.map((row): QuestionRow => {
    const module = moduleById.get(String(row.from));
    const toId = String(field(row, "to.id"));
    const target = field(row, "to.kind") === "component" ? moduleById.get(toId) : tiles.get(toId);
    return {
      ...row,
      $type: "moduleLink",
      $module: module,
      $host: tiles.get(String(row.service)),
      $target: target,
      $via:
        field(row, "to.kind") === "element"
          ? connectionById.get(String(field(row, "to.via")))
          : undefined,
      $slot: module ? slotOf(String(module.kind), row, target) : undefined,
    };
  });
  const entries = blueprint.entries.map(
    (row): QuestionRow => ({
      ...row,
      $type: "entry",
      $element: tiles.get(String(row.element)),
    }),
  );
  return {
    services,
    resources,
    externals,
    tiles: [...tiles.values()],
    modules,
    connections,
    moduleLinks,
    entries,
  };
}

const expand = (list: readonly string[]) =>
  list.flatMap((item) => {
    if (!item.startsWith("@")) return [item];
    const set = questionBook.sets[item.slice(1)];
    if (!set) throw new Error(`design-questions.json names an unknown set ${item}`);
    return set;
  });

function holds(value: unknown, condition: Condition, env: Env): boolean {
  if (condition === null || typeof condition !== "object") return value === condition;
  if ("in" in condition)
    return expand(typeof condition.in === "string" ? [condition.in] : condition.in).includes(
      value as string,
    );
  if ("exists" in condition) return (value !== undefined && value !== null) === condition.exists;
  if ("gt" in condition) return typeof value === "number" && value > condition.gt;
  if ("ref" in condition) {
    const other = fromEnv(env, condition.ref);
    return other !== undefined && other !== null && value === other;
  }
  const other = fromEnv(env, condition.neRef);
  return value !== undefined && other !== undefined && value !== other;
}
const passes = (row: unknown, where: QuestionWhere | undefined, env: Env): boolean =>
  Object.entries(where ?? {}).every(([path, condition]) =>
    path === "$or"
      ? (condition as readonly QuestionWhere[]).some((option) => passes(row, option, env))
      : holds(at(row, path), condition as Condition, env),
  );

/** Every binding of the steps' variables in the collections. */
export function* solveQuestionMatch(
  steps: readonly QuestionMatchStep[],
  env: Env,
  collections: QuestionCollections,
): Generator<Env> {
  const [step, ...rest] = steps;
  if (!step) {
    yield env;
    return;
  }
  if ("none" in step) {
    if (solveQuestionMatch(step.none, env, collections).next().done)
      yield* solveQuestionMatch(rest, env, collections);
    return;
  }
  const candidates = step.is
    ? [fromEnv(env, step.is)].filter((row) => row !== undefined && row !== null)
    : collections[step.from ?? ""];
  if (!candidates)
    throw new Error(`design-questions.json names an unknown collection "${step.from}"`);
  const rows = candidates.filter((row) => passes(row, step.where, env));
  if (!rows.length && step.optional)
    yield* solveQuestionMatch(rest, { ...env, [step.bind]: null }, collections);
  for (const row of rows)
    yield* solveQuestionMatch(rest, { ...env, [step.bind]: row }, collections);
}

const pieceTypes = new Set(["service", "resource", "external", "module"]);
/** Whether a value is a tile or a module of the blueprint. */
export const isQuestionPiece = (value: unknown): value is QuestionRow =>
  !!value && typeof value === "object" && pieceTypes.has(String((value as QuestionRow).$type));

function nameOf(value: QuestionRow): string {
  if (value.$type === "connection") {
    const end = (side: "from" | "to") =>
      String(field(value, `$${side}.name`) ?? field(value, `${side}.id`));
    return `${end("from")} → ${end("to")}`;
  }
  return typeof value.name === "string" ? value.name : String(value.id ?? "");
}

/** A value as words: a setting's label where the piece has one (`$labels`), else the value. */
function valueWords(env: Env, path: string, value: unknown): string {
  if (typeof value === "object" && value !== null) return nameOf(value as QuestionRow);
  const [root = "", ...rest] = path.split(".");
  const labels = (env[root] as QuestionRow | undefined)?.$labels as
    | Readonly<Record<string, string>>
    | undefined;
  return labels?.[rest.join(".")] ?? String(value);
}

/**
 * Fills "{var}" (a piece's name), "{var.path}" (a value, in its label's words where the piece has
 * one) and "{var.path[ unit]|other.path|[words
 * used when nothing is set]}" (the first alternative that has a value, with its unit). A
 * placeholder with no value and no fallback is left as written, for the tests to find.
 */
export function renderQuestionText(template: string, env: Env): string {
  return template.replace(/\{([^{}]+)\}/g, (whole, body: string) => {
    for (const option of body.split("|")) {
      const literal = /^\[(.*)\]$/.exec(option.trim());
      if (literal) return literal[1] ?? "";
      const parts = /^([A-Za-z][\w$.-]*)(?:\[(.*)\])?$/.exec(option.trim());
      if (!parts) return whole;
      const value = fromEnv(env, parts[1] ?? "");
      if (value === undefined || value === null) continue;
      return `${valueWords(env, parts[1] ?? "", value)}${parts[2] ?? ""}`;
    }
    return whole;
  });
}

/** A setting Munkee writes as "unspecified" says nothing. */
const blank = (value: unknown) => value === undefined || value === null || value === "unspecified";
const rootsIn = (text: string) =>
  [...text.matchAll(/\{([^{}]+)\}/g)].flatMap(([, body = ""]) =>
    body
      .split("|")
      .map((option) => option.trim())
      .filter((option) => !/^\[.*\]$/.test(option))
      .map((option) => option.split(/[.[]/)[0] ?? ""),
  );
/** The words of a question that are shown wherever it is raised. */
export const questionWords = (question: QuestionDefinition) => [
  question.ask,
  question.why,
  question.answer,
  ...(question.choices ?? []).flatMap((item) => [item.choice, item.when]),
  ...(question.notHere ? [question.notHere] : []),
];
/** Every variable a question reads: the pieces it is about, and whatever its notes quote. */
export const questionVariables = (question: QuestionDefinition) =>
  new Set([
    ...question.about,
    ...(question.concerns ?? []),
    ...(question.settledBy ?? []).map((path) => path.split(".")[0] ?? ""),
    ...(question.known ?? []).flatMap((fact) => [
      fact.path.split(".")[0] ?? "",
      ...rootsIn(fact.says),
    ]),
    ...(question.answeredBy ?? []).flatMap((entry) => [
      ...Object.keys(entry.where).map((path) => path.split(".")[0] ?? ""),
      ...rootsIn(entry.says),
    ]),
    ...questionWords(question).flatMap(rootsIn),
  ]);

/** A raised question's key: its id, then the IDs of the pieces it is about ("outside-call@orders+payments"). */
export const questionKey = (id: string, about: readonly string[]) =>
  about.length ? `${id}@${about.join("+")}` : id;

/** One question as a design raises it. */
export type RaisedQuestion = {
  key: string;
  question: QuestionDefinition;
  /** The pieces it is about, in the order of the question's `about`. */
  about: QuestionRow[];
  /** The situations (guardrail ids) that raise it. */
  situations: string[];
  /** What settings in the design already say about it. */
  known: string[];
  /** The pieces it is asked about, for a question asked once about several. */
  concerns: QuestionRow[];
  /** Every `settledBy` setting has a value: the design's settings answer it. */
  settled: boolean;
  /**
   * The designer's settings answer it (`answeredBy`), in these words: one entry held for every
   * match that raises it.
   */
  settingsAnswer?: string;
  ask: string;
  why: string;
  /** What a complete answer says. */
  completeAnswer: string;
  choices: QuestionChoice[];
  /** The usual reason it does not apply, where a design often lacks what it asks about. */
  notHere?: string;
};

/** The questions the collections raise, in the order of `design-questions.json`. */
export function raiseQuestions(collections: QuestionCollections): RaisedQuestion[] {
  const byId = new Map(questionBook.questions.map((question) => [question.id, question]));
  const found = new Map<string, RaisedQuestion>();
  // `answeredBy`: what each raised question's matches said, and whether one said nothing.
  const settingsAnswers = new Map<string, { says: string[]; missing: boolean }>();
  const raise = (
    question: QuestionDefinition,
    env: Env,
    as: Readonly<Record<string, string>> | undefined,
    situation: string | undefined,
  ) => {
    // The question's own variables, read from the binding of whatever raises it.
    const own: Record<string, unknown> = {};
    for (const name of questionVariables(question)) own[name] = fromEnv(env, as?.[name] ?? name);
    const about = question.about.map((name) => own[name]);
    if (!about.every(isQuestionPiece)) return;
    const pieces = about as QuestionRow[];
    const key = questionKey(
      question.id,
      pieces.map((piece) => String(piece.id)),
    );
    let item = found.get(key);
    if (!item) {
      item = {
        key,
        question,
        about: pieces,
        situations: [],
        known: [],
        concerns: [],
        settled:
          (question.settledBy ?? []).length > 0 &&
          (question.settledBy ?? []).every((path) => !blank(fromEnv(own, path))),
        ask: renderQuestionText(question.ask, own),
        why: renderQuestionText(question.why, own),
        completeAnswer: renderQuestionText(question.answer, own),
        choices: (question.choices ?? []).map((choice) => ({
          choice: renderQuestionText(choice.choice, own),
          when: renderQuestionText(choice.when, own),
        })),
        ...(question.notHere && { notHere: renderQuestionText(question.notHere, own) }),
      };
      found.set(key, item);
    }
    if (situation && !item.situations.includes(situation)) item.situations.push(situation);
    for (const fact of question.known ?? []) {
      if (blank(fromEnv(own, fact.path))) continue;
      const says = renderQuestionText(fact.says, own);
      if (!item.known.includes(says)) item.known.push(says);
    }
    for (const name of question.concerns ?? []) {
      const piece = own[name];
      if (isQuestionPiece(piece) && !item.concerns.includes(piece)) item.concerns.push(piece);
    }
    if (question.answeredBy?.length) {
      const entry = question.answeredBy.find((option) => passes(own, option.where, own));
      const record = settingsAnswers.get(key) ?? { says: [], missing: false };
      if (!entry) record.missing = true;
      else {
        const says = renderQuestionText(entry.says, own);
        if (!record.says.includes(says)) record.says.push(says);
      }
      settingsAnswers.set(key, record);
    }
  };
  for (const situation of questionBook.situations)
    for (const env of solveQuestionMatch(situation.match, {}, collections))
      for (const ask of situation.asks) {
        const id = typeof ask === "string" ? ask : ask.id;
        const question = byId.get(id);
        if (!question) throw new Error(`Situation ${situation.id} asks an unknown question ${id}`);
        raise(question, env, typeof ask === "string" ? undefined : ask.as, situation.id);
      }
  for (const question of questionBook.questions)
    for (const attachment of questionAttachments(question))
      for (const env of solveQuestionMatch(attachment.match, {}, collections))
        raise(question, env, undefined, undefined);
  for (const [key, record] of settingsAnswers) {
    const item = found.get(key);
    if (item && !record.missing && record.says.length) item.settingsAnswer = record.says.join(" ");
  }
  const rank = new Map(questionBook.questions.map((question, position) => [question.id, position]));
  return [...found.values()].sort(
    (a, b) => (rank.get(a.question.id) ?? 0) - (rank.get(b.question.id) ?? 0),
  );
}
