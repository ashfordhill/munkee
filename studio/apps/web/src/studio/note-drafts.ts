import {
  applyOperations,
  type DesignDocument,
  designNote,
  type NoteTarget,
  noteFromText,
  noteHolder,
  noteTextSchema,
  type OperationInput,
  studioActions,
} from "@munkee/spec";
import type { DraftErrors, DraftSpec } from "../project/form-drafts.ts";
import { buildEditorCommand } from "./editor-command.ts";

/** A note's draft key part: "design", "tile:orders", "link:orders-store"… */
export function noteKey(target: NoteTarget): string {
  if (target === "design") return "design";
  const [[kind, id]] = Object.entries(target) as [[string, string]];
  return `${kind}:${id}`;
}

/** Whether the piece is there to hold a note (the design always is). */
function holds(design: DesignDocument, target: NoteTarget) {
  if (target === "design") return true;
  const studio = design.architecture?.studio;
  // An action not stored yet (a lane with entries, saved before actions) can hold one too.
  if ("action" in target) return studioActions(studio).some((item) => item.lane === target.action);
  return typeof noteHolder(design, studio, target) !== "string";
}

/**
 * The Note field's draft for a piece: its text (empty for none), saved with `setNote` as one
 * edit, which Undo takes back. The design's note on a design with no system yet names the system
 * `label` first (as its Name field would), in the same edit.
 */
export function noteSpec(
  projectId: string,
  target: NoteTarget,
  design: DesignDocument,
  label: string,
): DraftSpec | undefined {
  const read: DraftSpec["read"] = (current) =>
    holds(current, target) ? { note: designNote(current, target) ?? "" } : undefined;
  if (!read(design)) return;
  return {
    projectId,
    target: `note:${noteKey(target)}`,
    definition: "note@1",
    label: `${label} note`,
    read,
    validate(values) {
      const errors: DraftErrors = {};
      const parsed = noteTextSchema.safeParse(values.note ?? "");
      if (!parsed.success) errors.note = parsed.error.issues[0]?.message ?? "Check the note";
      return errors;
    },
    build(current, values) {
      const text = String(values.note ?? "");
      // Blank text where there is no note (or the same note) is no edit.
      if (noteFromText(text) === designNote(current, target)) return [];
      const ops: OperationInput[] = [];
      let base = current;
      if (target === "design" && !current.architecture) {
        ops.push(...buildEditorCommand(current, { type: "editSystem", name: label }).ops);
        const named = applyOperations(current, ops, { baseRevision: current.revision });
        if (!named.ok) throw new Error(named.errors[0]?.message ?? "The system can't be named.");
        base = { ...named.design, revision: current.revision };
      }
      ops.push(...buildEditorCommand(base, { type: "setNote", on: target, note: text }).ops);
      return ops;
    },
  };
}
