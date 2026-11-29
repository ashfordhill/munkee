// The Note field: the designer's free text on the design, a tile, a module, a link or an action,
// for what tiles and settings can't hold. It autosaves like the fields around it (`noteSpec`), as
// one edit that Undo takes back, and keeps its text as written, line breaks and all.
import { type DesignDocument, type NoteTarget, noteLimit } from "@munkee/spec";
import { useEffect, useId, useMemo, useSyncExternalStore } from "react";
import { formDrafts } from "../project/form-drafts.ts";
import { DescriptionBox } from "./DescriptionBox.tsx";
import { noteSpec } from "./note-drafts.ts";

/** A count shows once the note is this close to its limit. */
const COUNT_FROM = noteLimit - 1000;

export function NoteField({
  projectId,
  target,
  design,
  label,
}: {
  projectId: string;
  target: NoteTarget;
  design: DesignDocument;
  /** The piece's name, for the draft's messages (and the system's name on a new design). */
  label: string;
}) {
  const spec = useMemo(
    () => noteSpec(projectId, target, design, label),
    [projectId, target, design, label],
  );
  return spec ? <NoteDraftField spec={spec} design={design} /> : null;
}

function NoteDraftField({
  spec,
  design,
}: {
  spec: NonNullable<ReturnType<typeof noteSpec>>;
  design: DesignDocument;
}) {
  useSyncExternalStore(formDrafts.subscribe, formDrafts.snapshot);
  const entry = formDrafts.open(spec, design);
  useEffect(() => () => formDrafts.leave(entry.key), [entry.key]);
  const id = useId();
  const value = String(entry.values.note ?? "");
  const error = entry.errors.note;
  const count = value.length >= COUNT_FROM;
  return (
    <div className="studio-form-field studio-note-field">
      <label htmlFor={id}>Note</label>
      <DescriptionBox
        id={id}
        className="studio-note"
        value={value}
        placeholder="Numbers, mechanisms, how to build it: anything the tiles and settings can't say."
        aria-invalid={!!error}
        aria-describedby={
          [error && `${id}-error`, count && `${id}-count`].filter(Boolean).join(" ") || undefined
        }
        onChange={(event) => formDrafts.change(entry.key, { note: event.currentTarget.value })}
        onBlur={() => void formDrafts.flush(entry.key)}
      />
      {error ? (
        <span id={`${id}-error`} className="studio-field-error">
          {error}
        </span>
      ) : null}
      {count ? (
        <small id={`${id}-count`} className="studio-field-help">
          {value.length.toLocaleString("en-US")} of {noteLimit.toLocaleString("en-US")} characters
        </small>
      ) : null}
    </div>
  );
}
