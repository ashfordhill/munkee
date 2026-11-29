/**
 * An answer to one of the questions a design raises (`design-questions.ts`), kept in the design
 * under the question's key: free text, or a mark that the question does not apply here, with the
 * reason. Both are plain text kept as written, like a note (`note.ts`). An answer stays stored
 * when the design changes so that its question no longer arises, and is served again if the
 * question comes back.
 */
import { z } from "zod";
import { noteSchema, noteTextSchema } from "./note.ts";

/** The longest reason a question does not apply, in characters. */
export const questionReasonLimit = 2_000;
/** The most answers a design keeps. */
export const questionAnswerLimit = 2_000;

const word = "[a-z][a-z0-9]*(?:-[a-z0-9]+)*";
/**
 * A question's key: its id, then for a piece or a link "@" and the IDs of the pieces it is about,
 * joined by "+" ("stop-time", "service-limits@orders", "outside-call@orders+payments").
 */
export const questionKeySchema = z
  .string()
  .max(400)
  .regex(
    new RegExp(`^${word}(?:@${word}(?:\\+${word})*)?$`),
    'A question key is the question\'s id, then "@" and the IDs of its pieces joined by "+".',
  );

/** An answer as a command takes it: up to a note's length; blank removes it. */
export const questionAnswerTextSchema = noteTextSchema;
/** A reason as a command takes it; blank says the question applies after all. */
export const questionReasonTextSchema = noteTextSchema.pipe(
  z
    .string()
    .max(
      questionReasonLimit,
      `Use ${questionReasonLimit.toLocaleString("en-US")} characters or fewer.`,
    ),
);

/** One stored answer: its text, or why the question does not apply, or both (the mark wins). */
export const questionAnswerSchema = z
  .strictObject({
    key: questionKeySchema,
    answer: noteSchema.optional(),
    /** Why the question does not apply to this design. */
    doesNotApply: noteSchema.pipe(z.string().max(questionReasonLimit)).optional(),
  })
  .refine(
    (value) => value.answer !== undefined || value.doesNotApply !== undefined,
    "A stored answer has text or a reason; remove it instead of keeping it empty.",
  );
export type QuestionAnswer = z.infer<typeof questionAnswerSchema>;
