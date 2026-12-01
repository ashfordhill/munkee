// The questions the design raises (`designQuestions`), in the inspector of the piece each is shown
// on: the design's in the system inspector, a tile's, a module's and a link's in theirs. Open ones
// come first and start unfolded. Each shows why it matters, what a complete answer says, what the
// settings already say, its suggested choices (a click puts the choice in the answer box, where it
// stays editable) and the answer box; or it can be marked as not applying here, with a reason.
// A question about something many designs lack (a store split across several) offers its usual
// reason as one click (`notHere`), which leaves the reason in its box to edit.
// Settings only the designer sets (a database's Split, Copies, When the primary stops and Backups)
// answer a question outright (`settingsAnswer`), shown as "The design answers"; an answer written in
// the box comes first. Other settings never answer a question by themselves: where they hold every
// value it asks for, one click confirms them as its answer (`confirmedSettings`).
// Answers autosave like a note (`answerSpec`), as one edit that Undo takes back. The system
// inspector also lists every open question of the design (`OpenQuestions`), each a button that
// selects its piece.
import type { DesignDocument, DesignQuestion, QuestionPlace } from "@munkee/spec";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { formDrafts } from "../project/form-drafts.ts";
import { DescriptionBox } from "./DescriptionBox.tsx";
import { answerSpec, questionsAt, questionsOf } from "./question-drafts.ts";

const stateWords = {
  open: "Open",
  answered: "Answered",
  "does-not-apply": "Doesn't apply",
} as const;

/** The answer that confirms what a question's settings say. */
export const confirmedSettings = (question: DesignQuestion) =>
  `As the settings say: ${question.known.join("; ")}.`;

/** "1 open question", "3 open questions". */
export const openWords = (count: number) => `${count} open question${count === 1 ? "" : "s"}`;

/** The Questions section of a piece's inspector; nothing when the piece raises none. */
export function QuestionList({
  projectId,
  design,
  place,
}: {
  projectId: string;
  design: DesignDocument;
  place: QuestionPlace;
}) {
  const id = useId();
  const questions = questionsAt(design, place);
  if (!questions.length) return null;
  const open = questions.filter((item) => item.state === "open").length;
  return (
    <section
      aria-labelledby={id}
      className="studio-questions"
      data-questions={place === "design" ? "design" : undefined}
    >
      <h3 id={id} className="lane-inspector-section">
        Questions
        <span className="studio-questions-count">
          {open ? ` · ${open} open` : " · all answered"}
        </span>
      </h3>
      <ul className="studio-question-list">
        {questions.map((item) => (
          <QuestionItem key={item.key} projectId={projectId} design={design} question={item} />
        ))}
      </ul>
    </section>
  );
}

function QuestionItem({
  projectId,
  design,
  question,
}: {
  projectId: string;
  design: DesignDocument;
  question: DesignQuestion;
}) {
  const spec = useMemo(
    () => answerSpec(projectId, question.key, design),
    [projectId, question.key, design],
  );
  useSyncExternalStore(formDrafts.subscribe, formDrafts.snapshot);
  const entry = spec ? formDrafts.open(spec, design) : undefined;
  const draftKey = entry?.key;
  useEffect(() => (draftKey ? () => formDrafts.leave(draftKey) : undefined), [draftKey]);
  const id = useId();
  const reasonValue = String(entry?.values.doesNotApply ?? "");
  const [reasoning, setReasoning] = useState(!!question.doesNotApply);
  const [unfolded, setUnfolded] = useState(question.state === "open");
  if (!entry) return null;
  const answer = String(entry.values.answer ?? "");
  const errors = entry.errors;
  const showReason = reasoning || !!reasonValue;
  const others = question.about.slice(1).map((piece) => piece.name);
  return (
    <li className="studio-question" data-state={question.state} data-question={question.key}>
      <details open={unfolded} onToggle={(event) => setUnfolded(event.currentTarget.open)}>
        <summary>
          <span className="studio-question-ask">{question.ask}</span>
          <span className="studio-question-state" data-state={question.state}>
            {stateWords[question.state]}
          </span>
        </summary>
        <dl className="lane-facts studio-question-facts">
          {others.length ? (
            <>
              <dt>With</dt>
              <dd>{others.join(", ")}</dd>
            </>
          ) : null}
          {question.concerns.length ? (
            <>
              <dt>About</dt>
              <dd>{question.concerns.map((piece) => piece.name).join(", ")}</dd>
            </>
          ) : null}
          <dt>Why it matters</dt>
          <dd>{question.why}</dd>
          <dt>A complete answer</dt>
          <dd>{question.completeAnswer}</dd>
          {question.known.length ? (
            <>
              <dt>Settings say</dt>
              <dd>
                {question.known.join("; ")}.
                {question.confirmSettings
                  ? " Munkee may have filled these in itself: confirm them, or answer below."
                  : ""}
              </dd>
            </>
          ) : null}
          {question.settingsAnswer ? (
            <>
              <dt>The design answers</dt>
              <dd>
                {question.settingsAnswer}
                {question.answer ? " The answer below comes first." : ""}
              </dd>
            </>
          ) : null}
        </dl>
        {question.choices.length || question.confirmSettings ? (
          <fieldset className="studio-question-choices">
            <legend>Suggested answers</legend>
            {question.confirmSettings ? (
              <button
                type="button"
                aria-pressed={answer === confirmedSettings(question)}
                onClick={() =>
                  formDrafts.change(entry.key, { answer: confirmedSettings(question) }, true)
                }
              >
                <strong>Confirm the settings</strong>
                <span>Fits when the values the settings say were chosen for this design.</span>
              </button>
            ) : null}
            {question.choices.map((choice) => (
              <button
                key={choice.choice}
                type="button"
                title={choice.when}
                aria-pressed={answer === choice.choice}
                onClick={() => formDrafts.change(entry.key, { answer: choice.choice }, true)}
              >
                <strong>{choice.choice}</strong>
                <span>{choice.when}</span>
              </button>
            ))}
          </fieldset>
        ) : null}
        <div className="studio-form-field">
          <label htmlFor={`${id}-answer`}>Answer</label>
          <DescriptionBox
            id={`${id}-answer`}
            rows={3}
            value={answer}
            placeholder={question.completeAnswer}
            aria-invalid={!!errors.answer}
            onChange={(event) =>
              formDrafts.change(entry.key, { answer: event.currentTarget.value })
            }
            onBlur={() => void formDrafts.flush(entry.key)}
          />
          {errors.answer ? <span className="studio-field-error">{errors.answer}</span> : null}
        </div>
        {showReason ? (
          <div className="studio-form-field">
            <label htmlFor={`${id}-reason`}>Why it doesn't apply here</label>
            <DescriptionBox
              id={`${id}-reason`}
              rows={2}
              value={reasonValue}
              autoFocus={reasoning && !question.doesNotApply}
              aria-invalid={!!errors.doesNotApply}
              onChange={(event) =>
                formDrafts.change(entry.key, { doesNotApply: event.currentTarget.value })
              }
              onBlur={() => void formDrafts.flush(entry.key)}
            />
            {errors.doesNotApply ? (
              <span className="studio-field-error">{errors.doesNotApply}</span>
            ) : null}
            <button
              type="button"
              className="studio-question-applies"
              onClick={() => {
                setReasoning(false);
                formDrafts.change(entry.key, { doesNotApply: "" }, true);
              }}
            >
              It applies after all
            </button>
          </div>
        ) : (
          <div className="studio-question-skip">
            {question.notHere ? (
              <button
                type="button"
                className="studio-question-applies"
                onClick={() => {
                  setReasoning(true);
                  formDrafts.change(entry.key, { doesNotApply: question.notHere }, true);
                }}
              >
                Doesn't apply: {question.notHere}
              </button>
            ) : null}
            <button
              type="button"
              className="studio-question-applies"
              onClick={() => setReasoning(true)}
            >
              Doesn't apply here…
            </button>
          </div>
        )}
      </details>
    </li>
  );
}

/** Where to go for a place: the piece to select, or (the design) nothing. */
export type QuestionTarget = { tile?: string; module?: string; line?: string };

/**
 * Every open question of the design, grouped by the piece it is shown on, with a count. A
 * question is a button that selects its piece (`onSelect`); the design's own scroll to its
 * Questions section above.
 */
export function OpenQuestions({
  design,
  name,
  onSelect,
}: {
  design: DesignDocument;
  /** A piece's name on the board: a tile's, or a line's two ends. */
  name: (place: QuestionPlace) => string;
  onSelect: (target: QuestionTarget) => void;
}) {
  const id = useId();
  const open = questionsOf(design).filter((item) => item.state === "open");
  const groups = new Map<string, { place: QuestionPlace; items: DesignQuestion[] }>();
  for (const item of open) {
    const key = JSON.stringify(item.place);
    const group = groups.get(key) ?? { place: item.place, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => Number(b.place === "design") - Number(a.place === "design"),
  );
  const go = (place: QuestionPlace) => {
    if (place === "design") {
      document
        .querySelector('[data-questions="design"]')
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if ("tile" in place) onSelect({ tile: place.tile });
    else if ("link" in place) onSelect({ line: place.link });
    else {
      const host = design.architecture?.studio?.components?.find(
        (item) => item.id === place.module,
      )?.host;
      if (host) onSelect({ tile: host, module: place.module });
    }
  };
  return (
    <section aria-labelledby={id} className="studio-open-questions" data-open-questions>
      <h3 id={id} className="lane-inspector-section">
        Open questions <span className="studio-questions-count">· {open.length}</span>
      </h3>
      {open.length ? (
        <ul className="studio-open-question-groups">
          {ordered.map((group) => (
            <li key={JSON.stringify(group.place)}>
              <strong className="studio-open-question-piece">{name(group.place)}</strong>
              <ul>
                {group.items.map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      className="studio-open-question"
                      data-question={item.key}
                      onClick={() => go(item.place)}
                    >
                      {item.ask}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <p className="studio-field-help">
          {questionsOf(design).length
            ? "Every question this design raises is answered."
            : "This design raises no questions yet."}
        </p>
      )}
    </section>
  );
}
