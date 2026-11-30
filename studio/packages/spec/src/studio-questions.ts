/**
 * The questions of a design as the studio shows and serves them: the questions its blueprint
 * raises (`design-questions.ts`), each with the place it is shown, its state and its answer
 * (`question-answer.ts`).
 *
 * - **Place.** A question about the whole design is the design's (the system inspector). One whose
 *   first piece is a module is that module's. One about two tiles with a link drawn between them
 *   is that link's. Any other is its first tile's. Each question has one place, and the canvas
 *   counts it there.
 * - **State.** `does-not-apply` when it is marked so with a reason; `answered` when it has an
 *   answer, or when settings only the designer sets answer it (`settingsAnswer`: a database's
 *   Split, Copies, When the primary stops and Backups, which Munkee never writes); else `open`.
 *   Other settings never answer a question by themselves: Munkee writes some of them itself (a new
 *   Rate limiter's limit and window), and some are not shown in the inspector, so a question whose
 *   settings hold every value it asks for (`confirmSettings`) stays open until someone confirms
 *   them or answers. An answer written in words comes before the settings' answer.
 * - An answer whose question no longer arises is kept in the design and not shown or served.
 */
import {
  type QuestionCatalogue,
  type QuestionChoice,
  type QuestionRow,
  questionCollections,
  raiseQuestions,
} from "./design-questions.ts";
import type { QuestionAnswer } from "./question-answer.ts";
import type { DesignBlueprint } from "./studio-blueprint.ts";
import {
  type StudioComponentKind,
  studioComponentDefinitions,
  studioComponentValueLabel,
} from "./studio-components.ts";
import { studioDefinitions, studioPerformanceFields } from "./studio-definitions.ts";
import type { StudioKind } from "./studio-model.ts";

/**
 * A setting's value as the inspector words it: a tile's listed choice by its label (a typed
 * product name stays as typed), a module's value by its select's words.
 */
function settingLabel(piece: QuestionRow, path: string, value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (piece.$type === "module") return studioComponentValueLabel(value);
  const kind = (piece.settings as { kind?: string } | undefined)?.kind;
  const definition = kind ? studioDefinitions[kind as StudioKind] : undefined;
  const field =
    definition?.fields.find((item) => item.path === path) ??
    (kind
      ? studioPerformanceFields[kind as StudioKind]?.find((item) => item.path === path)
      : undefined);
  return field?.control === "select"
    ? field.choices.find((choice) => choice.value === value)?.label
    : undefined;
}

/** Munkee's own catalogue, for working out the slot a module link fills and wording settings. */
export const studioQuestionCatalogue: QuestionCatalogue = {
  targetKinds: [
    "identity",
    "database",
    "cache",
    "queue",
    "search",
    "object-store",
    "cdn",
    "external-api",
  ],
  slots: (kind) => studioComponentDefinitions[kind as StudioComponentKind]?.slots,
  label: settingLabel,
};

/** Where a question is shown: the design, a tile, a module or a link (a connection). */
export type QuestionPlace = "design" | { tile: string } | { module: string } | { link: string };
export type QuestionState = "open" | "answered" | "does-not-apply";
export const questionStates = ["open", "answered", "does-not-apply"] as const;
/** A piece a question is about. */
export type QuestionPiece = { id: string; name: string; type: "tile" | "module" };

/** One question of a design, made concrete with the names of its pieces. */
export type DesignQuestion = {
  /** Stable: the question's id and the IDs of the pieces it is about. */
  key: string;
  /** The question's id in `design-questions.json`. */
  question: string;
  scope: "design" | "piece" | "link";
  place: QuestionPlace;
  about: QuestionPiece[];
  /** For a question asked once about several pieces: those pieces. */
  concerns: QuestionPiece[];
  ask: string;
  why: string;
  /** What a complete answer says. */
  completeAnswer: string;
  choices: QuestionChoice[];
  /** What settings in the design already say about it. */
  known: string[];
  /**
   * Settings in the design hold a value for everything it asks (`known` says them). It stays open
   * until someone confirms them or answers: Munkee may have written them itself.
   */
  confirmSettings: boolean;
  /**
   * Settings only the designer sets answer it, in these words (a database's Copies and When the
   * primary stops). It counts as answered; an answer written in words comes first.
   */
  settingsAnswer?: string;
  state: QuestionState;
  answer?: string;
  /** Why it does not apply here. */
  doesNotApply?: string;
  /**
   * The usual reason it does not apply, where a design often lacks what it asks about (a store
   * that is not split): the inspector offers it as one click.
   */
  notHere?: string;
};

/** A place as one string: "design", "tile:orders", "module:orders-limiter", "link:orders-db". */
export function questionPlaceKey(place: QuestionPlace): string {
  if (place === "design") return "design";
  const [[kind, id]] = Object.entries(place) as [[string, string]];
  return `${kind}:${id}`;
}
export const sameQuestionPlace = (a: QuestionPlace, b: QuestionPlace) =>
  questionPlaceKey(a) === questionPlaceKey(b);

const pieceOf = (row: QuestionRow): QuestionPiece => ({
  id: String(row.id),
  name: String(row.name ?? row.id),
  type: row.$type === "module" ? "module" : "tile",
});

/** The blueprint parts the questions are worked out from (its questions aside). */
export type QuestionSource = Pick<
  DesignBlueprint,
  "services" | "resources" | "externals" | "connections" | "componentLinks" | "entries"
>;

/** The questions a blueprint raises, with the stored answers; open ones keep the book's order. */
export function questionsOfBlueprint(
  blueprint: QuestionSource,
  answers: readonly QuestionAnswer[] = [],
): DesignQuestion[] {
  const stored = new Map(answers.map((item) => [item.key, item]));
  const links = blueprint.connections.filter((item) => item.source === "design");
  const placeOf = (about: readonly QuestionRow[]): QuestionPlace => {
    const [first, second] = about;
    if (!first) return "design";
    if (first.$type === "module") return { module: String(first.id) };
    if (about.length === 2 && second && second.$type !== "module") {
      const ends = new Set([String(first.id), String(second.id)]);
      const link = links.find(
        (item) => ends.has(item.from.id) && ends.has(item.to.id) && item.from.id !== item.to.id,
      );
      if (link) return { link: link.id };
    }
    return { tile: String(first.id) };
  };
  return raiseQuestions(questionCollections(blueprint, studioQuestionCatalogue)).map((item) => {
    const saved = stored.get(item.key);
    const state: QuestionState = saved?.doesNotApply
      ? "does-not-apply"
      : saved?.answer || item.settingsAnswer
        ? "answered"
        : "open";
    return {
      key: item.key,
      question: item.question.id,
      scope: item.question.scope,
      place: placeOf(item.about),
      about: item.about.map(pieceOf),
      concerns: item.concerns.map(pieceOf),
      ask: item.ask,
      why: item.why,
      completeAnswer: item.completeAnswer,
      choices: item.choices,
      known: item.known,
      confirmSettings: item.settled,
      ...(item.settingsAnswer && { settingsAnswer: item.settingsAnswer }),
      state,
      ...(saved?.answer && { answer: saved.answer }),
      ...(saved?.doesNotApply && { doesNotApply: saved.doesNotApply }),
      ...(item.notHere && { notHere: item.notHere }),
    };
  });
}

/** Open questions first, then answered, then those that do not apply; each in the book's order. */
export function questionsInOrder(questions: readonly DesignQuestion[]): DesignQuestion[] {
  const rank = (item: DesignQuestion) => questionStates.indexOf(item.state);
  return [...questions].sort((a, b) => rank(a) - rank(b));
}

/** How many open questions each place has (`questionPlaceKey`), for the canvas's counts. */
export function openQuestionCounts(questions: readonly DesignQuestion[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of questions)
    if (item.state === "open") {
      const key = questionPlaceKey(item.place);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  return counts;
}
