import {
  type DesignDocument,
  type DesignQuestion,
  designGrowthMarks,
  designQuestions,
  type GrowthMark,
  noteFromText,
  openQuestionCounts,
  type QuestionPlace,
  questionAnswerTextSchema,
  questionReasonTextSchema,
  questionsInOrder,
  sameQuestionPlace,
} from "@munkee/spec";
import type { DraftErrors, DraftSpec } from "../project/form-drafts.ts";
import { buildEditorCommand } from "./editor-command.ts";

const byDesign = new WeakMap<DesignDocument, DesignQuestion[]>();
/** The design's questions (`designQuestions`), worked out once for each saved design. */
export function questionsOf(design: DesignDocument): readonly DesignQuestion[] {
  let questions = byDesign.get(design);
  if (!questions) {
    questions = designQuestions(design);
    byDesign.set(design, questions);
  }
  return questions;
}

const marksByDesign = new WeakMap<DesignDocument, GrowthMark[]>();
/** The design's growth marks (`designGrowthMarks`), worked out once for each saved design. */
export function growthMarksOf(design: DesignDocument): readonly GrowthMark[] {
  let marks = marksByDesign.get(design);
  if (!marks) {
    marks = designGrowthMarks(design, questionsOf(design));
    marksByDesign.set(design, marks);
  }
  return marks;
}
/** One tile's growth marks, ceilings first. */
export const growthMarksAt = (design: DesignDocument, tile: string) =>
  growthMarksOf(design).filter((item) => item.tile === tile);

/** The questions shown at one place, open ones first. */
export const questionsAt = (design: DesignDocument, place: QuestionPlace) =>
  questionsInOrder(questionsOf(design).filter((item) => sameQuestionPlace(item.place, place)));

const countsByDesign = new WeakMap<DesignDocument, Map<string, number>>();
/** Open questions by place (`questionPlaceKey`), for the canvas's counts. */
export function openCounts(design: DesignDocument): ReadonlyMap<string, number> {
  let counts = countsByDesign.get(design);
  if (!counts) {
    counts = openQuestionCounts(questionsOf(design));
    countsByDesign.set(design, counts);
  }
  return counts;
}

/**
 * One question's draft: its answer and its reason for not applying (both empty for none), saved
 * with `answerQuestion` as one edit, which Undo takes back. Only the fields changed are sent, so
 * typing an answer never touches the reason. A question that no longer arises has no draft.
 */
export function answerSpec(
  projectId: string,
  key: string,
  design: DesignDocument,
): DraftSpec | undefined {
  const read: DraftSpec["read"] = (current) => {
    const question = questionsOf(current).find((item) => item.key === key);
    return question
      ? { answer: question.answer ?? "", doesNotApply: question.doesNotApply ?? "" }
      : undefined;
  };
  if (!read(design)) return;
  return {
    projectId,
    target: `question:${key}`,
    definition: "answer@1",
    label: "Answer",
    read,
    validate(values) {
      const errors: DraftErrors = {};
      const answer = questionAnswerTextSchema.safeParse(values.answer ?? "");
      if (!answer.success) errors.answer = answer.error.issues[0]?.message ?? "Check the answer";
      const reason = questionReasonTextSchema.safeParse(values.doesNotApply ?? "");
      if (!reason.success)
        errors.doesNotApply = reason.error.issues[0]?.message ?? "Check the reason";
      return errors;
    },
    build(current, values) {
      const saved = read(current);
      if (!saved) return [];
      const changed = (field: "answer" | "doesNotApply") =>
        noteFromText(String(values[field] ?? "")) !== noteFromText(String(saved[field] ?? ""));
      const command = {
        type: "answerQuestion" as const,
        key,
        ...(changed("answer") && { answer: String(values.answer ?? "") }),
        ...(changed("doesNotApply") && { doesNotApply: String(values.doesNotApply ?? "") }),
      };
      if (command.answer === undefined && command.doesNotApply === undefined) return [];
      return buildEditorCommand(current, command).ops;
    },
  };
}
