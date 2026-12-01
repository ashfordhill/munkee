import { type DesignDocument, studioLinkTimeLimits } from "@munkee/spec";
import { useEffect, useId, useMemo, useSyncExternalStore } from "react";
import { type FormDraft, formDrafts } from "../project/form-drafts.ts";
import { connectionSpec, linkSettingChange, linkSettingPath } from "./connection-drafts.ts";

/**
 * A link's own settings: its action label, and the time limits it takes (`studioLinkTimeLimits`):
 * Timeout, Tries again and Wait between tries, each unset until the designer says. Where the
 * caller's own setting says one instead (a Gateway's Request timeout), a line says so.
 */
export function ConnectionForm({
  projectId,
  connection,
  design,
}: {
  projectId: string;
  connection: string;
  design: DesignDocument;
}) {
  const spec = useMemo(
    () => connectionSpec(projectId, connection, design),
    [projectId, connection, design],
  );
  return spec ? <TargetConnectionForm spec={spec} design={design} connection={connection} /> : null;
}
function TargetConnectionForm({
  spec,
  design,
  connection,
}: {
  spec: NonNullable<ReturnType<typeof connectionSpec>>;
  design: DesignDocument;
  connection: string;
}) {
  useSyncExternalStore(formDrafts.subscribe, formDrafts.snapshot);
  const entry = formDrafts.open(spec, design);
  useEffect(() => () => formDrafts.leave(entry.key), [entry.key]);
  const id = useId();
  const error = entry.errors["planned.label"];
  const limits = useMemo(() => studioLinkTimeLimits(design, connection), [design, connection]);
  const retries = entry.values[linkSettingPath("retries")];
  const fields = (limits?.fields ?? []).filter(
    (field) => !field.withRetries || (typeof retries === "number" && retries > 0),
  );
  const said = limits?.saidElsewhere;
  return (
    <form
      className="studio-inspector-form"
      aria-label="Connection settings"
      onSubmit={(event) => {
        event.preventDefault();
        void formDrafts.flush(entry.key);
      }}
    >
      <div className="studio-form-field">
        <label htmlFor={id}>Action</label>
        <input
          id={id}
          value={String(entry.values["planned.label"] ?? "")}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) =>
            formDrafts.change(entry.key, { "planned.label": event.currentTarget.value })
          }
          onBlur={() => void formDrafts.flush(entry.key)}
        />
        {error ? (
          <span id={`${id}-error`} className="studio-field-error">
            {error}
          </span>
        ) : null}
      </div>
      {limits ? (
        <section aria-labelledby={`${id}-limits`}>
          <h3 id={`${id}-limits`} className="lane-inspector-section">
            Time limits
          </h3>
          {said ? (
            <p className="studio-field-help">
              How long it waits is {said.by}
              {said.value !== undefined ? ` (${said.value} ms)` : ", not set yet"}.
            </p>
          ) : null}
          {fields.map((field) => (
            <LimitField
              key={field.key}
              idPrefix={id}
              entry={entry}
              path={linkSettingPath(field.key)}
              label={field.label}
              unit={field.unit === "ms" ? "milliseconds" : field.unit}
              min={field.min}
              max={field.max}
              help={field.help}
            />
          ))}
        </section>
      ) : null}
    </form>
  );
}

/** One optional whole number: empty means the design doesn't say. */
function LimitField({
  idPrefix,
  entry,
  path,
  label,
  unit,
  min,
  max,
  help,
}: {
  idPrefix: string;
  entry: FormDraft;
  path: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  help: string;
}) {
  const inputId = `${idPrefix}-${path}`;
  const error = entry.errors[path];
  const value = entry.values[path];
  return (
    <div className="studio-form-field">
      <label htmlFor={inputId}>
        {label} ({unit})
      </label>
      <input
        id={inputId}
        type="number"
        min={min}
        max={max}
        step={1}
        placeholder="Unspecified"
        value={typeof value === "number" || typeof value === "string" ? value : ""}
        aria-invalid={!!error}
        aria-describedby={[error && `${inputId}-error`, `${inputId}-help`]
          .filter(Boolean)
          .join(" ")}
        onInput={(event) =>
          formDrafts.change(
            entry.key,
            linkSettingChange(
              path,
              event.currentTarget.validity.badInput || event.currentTarget.value === ""
                ? undefined
                : Number(event.currentTarget.value),
            ),
          )
        }
        onBlur={() => void formDrafts.flush(entry.key)}
      />
      {error ? (
        <span id={`${inputId}-error`} className="studio-field-error">
          {error}
        </span>
      ) : null}
      <small id={`${inputId}-help`} className="studio-field-help">
        {help}
      </small>
    </div>
  );
}
