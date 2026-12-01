import {
  buildStudioCommand,
  containerClassification,
  type DesignDocument,
  hasModuleSelections,
  installedSupport,
  moduleLinkSlot,
  moduleStatus,
  normalSettingFields,
  type StudioComponentDefinition,
  type StudioComponentField,
  type StudioComponentSettings,
  type StudioElementField,
  type StudioPerformanceField,
  type StudioSettings,
  studioComponentDefinitions,
  studioComponentVisuals,
  studioDefinitions,
  studioFieldGroups,
  studioPerformanceFieldApplies,
  studioPerformanceFields,
  studioProviderChoices,
  studioResourceKinds,
  studioSettingsClearedBy,
  validateStudio,
} from "@munkee/spec";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type DraftSpec,
  type DraftValues,
  type FormDraft,
  formDrafts,
} from "../project/form-drafts.ts";
import { commitAction } from "./actions.ts";
import {
  componentFieldApplies,
  componentSelectChange,
  componentSpec,
  deadLetterChoices,
} from "./component-drafts.ts";
import { DescriptionBox } from "./DescriptionBox.tsx";
import {
  draftSettings,
  type InspectorTarget,
  inspectorSpec,
  originChoices,
  ownerChoices,
  writerChoices,
} from "./inspector-drafts.ts";
import { moduleStatusLine } from "./module-status.ts";
import { NoteField } from "./NoteField.tsx";
import { QuestionList } from "./QuestionList.tsx";
import { StudioIcon } from "./StudioIcon.tsx";

const canonical = studioDefinitions.service.fields.filter((field) => field.control === "text");

/** Select conditions are applied as one draft change, even while another field is invalid. */
function selectChange(
  fields: readonly StudioElementField[],
  values: DraftValues,
  path: string,
  value: string,
) {
  const changes: DraftValues = { [path]: value };
  // A store's Engine and an External API's Category narrow its providers.
  if (path === "settings.engine" || path === "settings.category") {
    const settings = {
      ...draftSettings(values),
      [path.slice("settings.".length)]: value,
    } as StudioSettings;
    const provider = values["settings.provider"];
    // Only a listed provider the new engine or category doesn't go with is reset; a typed one
    // stays.
    const listed = fields.some(
      (field) =>
        field.path === "settings.provider" &&
        field.control === "select" &&
        field.choices.some((choice) => choice.value === provider),
    );
    if (listed && !studioProviderChoices(settings).some((choice) => choice.value === provider))
      changes["settings.provider"] = "unspecified";
  }
  for (const field of fields) {
    if (!("when" in field) || field.when?.path !== path) continue;
    if (value !== field.when.equals) changes[field.path] = undefined;
    else if (values[path] !== value)
      changes[field.path] = field.control === "select" ? "unspecified" : undefined;
  }
  return changes;
}

type InspectorField = StudioElementField | StudioPerformanceField | StudioComponentField;
type Choice = { value: string; label: string };
/** The select's last option on a product setting: the designer types the name instead. */
export const OTHER_PRODUCT = "@other";

/**
 * The system's, a tile's and a module's description all read as Description here. The
 * definitions keep their "Purpose" label because chat's `describeStudioDefinition` returns those
 * fields verbatim, and this view must not change chat tool text.
 */
const descriptions = new Set(["element.description", "component.description"]);

/** One autosaving control. Text/integer edits debounce; selects commit through `onSelect`. */
function DraftField({
  idPrefix,
  field,
  draft,
  references,
  help,
  className,
  placeholder,
  named = false,
  onSelect,
}: {
  idPrefix: string;
  field: InspectorField;
  draft: FormDraft;
  references: readonly Choice[];
  help?: boolean;
  className?: string;
  /** What an unsaved process setting runs: an integer hint or a select's effective value. */
  placeholder?: string;
  /**
   * A product setting: after its listed choices the select offers Other…, and a name that isn't
   * listed is typed in the box under it, kept as typed.
   */
  named?: boolean;
  onSelect: (value: string) => void;
}) {
  const value = draft.values[field.path];
  const error = draft.errors[field.path];
  const inputId = `${idPrefix}-${field.path}`;
  const errorId = `${inputId}-error`;
  const helpText = help && field.help;
  const common = {
    id: inputId,
    "aria-invalid": !!error,
    "aria-describedby":
      [error && errorId, helpText && `${inputId}-help`].filter(Boolean).join(" ") || undefined,
    onBlur: () => void formDrafts.flush(draft.key),
  };
  // An optional setting left empty is unspecified (absent), never an empty string or zero.
  const optional = "optional" in field && !!field.optional;
  const empty = field.path.startsWith("settings.") && optional;
  const change = (next: unknown) =>
    formDrafts.change(draft.key, { [field.path]: empty && next === "" ? undefined : next });
  const description = descriptions.has(field.path);
  const unit = "unit" in field ? field.unit : undefined;
  // A product setting holding a name that isn't listed (or Other…, just picked) shows its box.
  const typed =
    named &&
    field.control === "select" &&
    typeof value === "string" &&
    !field.choices.some((choice) => choice.value === value);
  const nameBox = useRef<HTMLInputElement>(null);
  const pickedOther = useRef(false);
  useEffect(() => {
    if (typed && pickedOther.current) nameBox.current?.focus();
    pickedOther.current = false;
  }, [typed]);
  const unitLabel = unit === "s" ? "seconds" : unit === "ms" ? "milliseconds" : unit;
  return (
    <div className={className ? `studio-form-field ${className}` : "studio-form-field"}>
      <label htmlFor={inputId}>
        {description ? "Description" : field.label}
        {unitLabel ? ` (${unitLabel})` : ""}
      </label>
      {field.control === "text" ? (
        description ? (
          <DescriptionBox
            {...common}
            value={String(value ?? "")}
            onChange={(event) => change(event.currentTarget.value)}
          />
        ) : (
          <input
            {...common}
            placeholder={empty ? "Unspecified" : undefined}
            value={String(value ?? "")}
            onChange={(event) => change(event.currentTarget.value)}
          />
        )
      ) : field.control === "integer" ? (
        <input
          {...common}
          type="number"
          min={field.min}
          max={field.max}
          step={1}
          placeholder={placeholder ?? "Unspecified"}
          value={typeof value === "number" || typeof value === "string" ? value : ""}
          onInput={(event) =>
            change(
              event.currentTarget.validity.badInput
                ? ""
                : event.currentTarget.value === ""
                  ? undefined
                  : Number(event.currentTarget.value),
            )
          }
        />
      ) : (
        <select
          {...common}
          value={
            typed
              ? OTHER_PRODUCT
              : String(value ?? (field.control === "select" ? placeholder : undefined) ?? "")
          }
          onChange={(event) => {
            pickedOther.current = event.currentTarget.value === OTHER_PRODUCT;
            onSelect(event.currentTarget.value);
          }}
        >
          {field.control === "reference" ? (
            <>
              <option value="">Unspecified</option>
              {value && !references.some((item) => item.value === value) ? (
                <option value={String(value)} disabled>
                  Existing selection
                </option>
              ) : null}
              {references.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </>
          ) : (
            <>
              {optional ? <option value="">Unspecified</option> : null}
              {field.choices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
              {named ? <option value={OTHER_PRODUCT}>Other (type its name)…</option> : null}
            </>
          )}
        </select>
      )}
      {typed ? (
        <input
          ref={nameBox}
          className="studio-product-name"
          aria-label={`${field.label} name`}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          placeholder="Type its name"
          value={String(value)}
          onChange={(event) => change(event.currentTarget.value)}
          onBlur={() => void formDrafts.flush(draft.key)}
        />
      ) : null}
      {error ? (
        <span id={errorId} className="studio-field-error">
          {error}
        </span>
      ) : null}
      {helpText ? (
        <small id={`${inputId}-help`} className="studio-field-help">
          {helpText}
        </small>
      ) : null}
    </div>
  );
}

/**
 * A module's (C3 component's) page, opened from its tile's Modules cards or its row: one page with
 * a header (icon, Name, kind, what it generates, readiness), Description, Options when it has
 * installed, useful settings, then Remove module (`removeModule`, which re-derives the
 * generation), autosaving like a tile's. Its connections are the drawn lines, never a list.
 */
export function ComponentForm({
  projectId,
  id,
  design,
  onRemoved,
}: {
  projectId: string;
  id: string;
  design: DesignDocument;
  /** The module was removed. */
  onRemoved?: () => void;
}) {
  const spec = useMemo(() => componentSpec(projectId, id, design), [projectId, id, design]);
  if (!spec) return null;
  return <ComponentDraftForm spec={spec} id={id} design={design} onRemoved={onRemoved} />;
}

function ComponentDraftForm({
  spec,
  id,
  design,
  onRemoved,
}: {
  spec: DraftSpec;
  id: string;
  design: DesignDocument;
  onRemoved?: () => void;
}) {
  useSyncExternalStore(formDrafts.subscribe, formDrafts.snapshot);
  const entry = formDrafts.open(spec, design);
  useEffect(() => () => formDrafts.leave(entry.key), [entry.key]);
  const idPrefix = useId();
  const [removing, setRemoving] = useState(false);
  const studio = design.architecture?.studio;
  const index = studio?.components?.findIndex((item) => item.id === id) ?? -1;
  const findings = useMemo(
    () =>
      validateStudio(design).filter(
        (item) =>
          item.target.path?.[2] === "components" &&
          item.target.path[3] === index &&
          (item.code === "CONFIG_REQUIRED" || item.code === "CONFIG_INVALID"),
      ),
    [design, index],
  );
  const status = useMemo(() => moduleStatus(design, id), [design, id]);
  const component = studio?.components?.[index];
  if (!component) return null;
  const definition = studioComponentDefinitions[
    component.settings.kind
  ] as StudioComponentDefinition;
  const visual = studioComponentVisuals[component.settings.kind];
  const workload = studio?.componentConnections?.find(
    (link) => link.from === id && moduleLinkSlot(design, link)?.id === "workload",
  );
  const userCheck = studio?.components?.find(
    (item) =>
      item.host === component.host &&
      (item.settings.kind === "browser-session" || item.settings.kind === "auth-guard"),
  );
  const issuer = workload && design.elements.find((item) => item.id === workload.to.id);
  const settings = draftSettings(entry.values) as Partial<StudioComponentSettings>;
  const controls = normalSettingFields(design, installedSupport, { component: id });
  const editable = (field: StudioComponentField) =>
    !field.path.startsWith("settings.") ||
    controls.some((control) => `settings.${control.sourcePaths[0]?.at(-1)}` === field.path);
  const name = definition.fields.find((field) => field.path === "component.name");
  const description = definition.fields.find((field) => field.path === "component.description");
  const options = definition.fields.filter(
    (field) =>
      field.group === "Options" && componentFieldApplies(field, settings) && editable(field),
  );
  const draftField = (field: StudioComponentField, className?: string) => (
    <DraftField
      key={field.path}
      idPrefix={idPrefix}
      field={field}
      draft={entry}
      className={className}
      help
      references={field.control === "reference" ? deadLetterChoices(design, component) : []}
      onSelect={(value) =>
        formDrafts.change(
          entry.key,
          field.control === "select"
            ? componentSelectChange(definition, entry.values, field.path, value)
            : { [field.path]: value || undefined },
          true,
        )
      }
    />
  );
  const remove = async () => {
    setRemoving(true);
    await formDrafts.flushProject(spec.projectId, true);
    const removed = await commitAction(
      spec.projectId,
      (latest) => buildStudioCommand(latest, { type: "removeModule", module: id }).ops,
    );
    setRemoving(false);
    if (removed) onRemoved?.();
  };
  return (
    <form
      className="studio-inspector-form"
      aria-label={`${definition.name} settings`}
      onSubmit={(event) => {
        event.preventDefault();
        void formDrafts.flush(entry.key);
      }}
    >
      <header className="lane-inspector-header">
        <div className="lane-inspector-title" data-family={visual.color}>
          <span className="lane-inspector-icon">
            <StudioIcon name={visual.icon} size={22} />
          </span>
          {name ? draftField(name, "lane-inspector-name") : null}
        </div>
        <p className="lane-inspector-kind">{definition.name}</p>
        {status ? <ModuleStatusLine status={status} /> : null}
        {findings.length ? (
          <ul className="studio-readiness" aria-label="Readiness">
            {findings.map((item) => (
              <li key={item.message} data-met={false}>
                {item.message}
              </li>
            ))}
          </ul>
        ) : null}
      </header>
      {description ? draftField(description) : null}
      <NoteField
        projectId={spec.projectId}
        target={{ module: id }}
        design={design}
        label={component.name}
      />
      {issuer ? (
        <p className="studio-field-help">
          {issuer.name} identifies this service on internal calls.
          {userCheck && userCheck.id !== id
            ? ` ${userCheck.name} sets whether a person must sign in.`
            : ""}
        </p>
      ) : null}
      {options.length ? (
        <section aria-labelledby={`${idPrefix}-options`}>
          <h3 id={`${idPrefix}-options`} className="lane-inspector-section">
            Options
          </h3>
          {options.map((field) => draftField(field))}
        </section>
      ) : null}
      <QuestionList projectId={spec.projectId} design={design} place={{ module: id }} />
      <div className="studio-membership">
        <button
          type="button"
          className="studio-danger"
          disabled={removing}
          onClick={() => void remove()}
        >
          {removing ? "Removing…" : "Remove module"}
        </button>
      </div>
    </form>
  );
}

/**
 * What the module generates, in the studio's words: Generated with its template, You write it
 * with what its template still needs, or Refused and why.
 */
function ModuleStatusLine({ status }: { status: NonNullable<ReturnType<typeof moduleStatus>> }) {
  const { label, detail } = moduleStatusLine(status);
  return (
    <p
      className="lane-module-status"
      data-status={status.status}
      data-family={status.status === "refused" ? "data" : undefined}
    >
      <strong>{label}</strong>
      {detail ? <span>{detail}</span> : null}
    </p>
  );
}

/**
 * The inspector for a tile's element, or for the system when `element` is undefined: one page
 * with the header (icon, Name, kind), Description, Options when it has fields, then the
 * Connections slot when `connections` is given and the Modules slot when `modules` is. A tile's
 * `warnings` sit in its header; the system's follow its Description.
 */
export function TargetInspector({
  projectId,
  element,
  label,
  design,
  warnings,
  connections,
  modules,
  openQuestions,
}: {
  projectId: string;
  element?: string;
  /** The system's name when the design has no architecture yet. */
  label: string;
  design: DesignDocument;
  warnings?: ReactNode;
  /** The Connections section's content: the tile's lines. */
  connections?: ReactNode;
  /** The Modules section's content. */
  modules?: ReactNode;
  /** After the system's own questions: every open question of the design. */
  openQuestions?: ReactNode;
}) {
  const target = useMemo<InspectorTarget>(
    () => (element ? { kind: "element", id: element } : { kind: "system" }),
    [element],
  );
  const spec = useMemo(
    () => inspectorSpec(projectId, target, label, design),
    [projectId, target, label, design],
  );
  if (!spec) return null;
  return (
    <TargetForm
      spec={spec}
      design={design}
      target={target}
      warnings={warnings}
      connections={connections}
      modules={modules}
      openQuestions={openQuestions}
    />
  );
}

function TargetForm({
  spec,
  design,
  target: ref,
  warnings,
  connections: lines,
  modules,
  openQuestions,
}: {
  spec: NonNullable<ReturnType<typeof inspectorSpec>>;
  design: DesignDocument;
  target: InspectorTarget;
  warnings?: ReactNode;
  connections?: ReactNode;
  modules?: ReactNode;
  openQuestions?: ReactNode;
}) {
  useSyncExternalStore(formDrafts.subscribe, formDrafts.snapshot);
  const entry = formDrafts.open(spec, design);
  useEffect(() => () => formDrafts.leave(entry.key), [entry.key]);
  const idPrefix = useId();
  const settings = draftSettings(entry.values) as StudioSettings;
  const definition = settings.kind ? studioDefinitions[settings.kind] : undefined;
  const controls =
    ref.kind === "element"
      ? normalSettingFields(design, installedSupport, { element: ref.id })
      : [];
  const editable = (field: InspectorField) =>
    !field.path.startsWith("settings.") ||
    controls.some((control) => `settings.${control.sourcePaths[0]?.at(-1)}` === field.path);
  // Product settings also take a typed name (Other…).
  const named = new Set(
    controls
      .filter((control) => control.named)
      .map((control) => `settings.${control.sourcePaths[0]?.at(-1)}`),
  );
  // A select offers only the values its control supports, as chat does (a Queue's Provider); a
  // saved value it doesn't support stays listed, so the form shows it until it is changed.
  const supportedChoices = (field: InspectorField): InspectorField => {
    const control = controls.find(
      (item) => `settings.${item.sourcePaths[0]?.at(-1)}` === field.path,
    );
    if (field.control !== "select" || !control || !("values" in control.supported)) return field;
    const values: readonly (string | number)[] = control.supported.values;
    return {
      ...field,
      choices: field.choices.filter(
        (choice) => values.includes(choice.value) || choice.value === control.value,
      ),
    } as InspectorField;
  };
  const fields = (
    definition
      ? // Provider choices are narrowed per engine, so they widen to plain string choices here.
        (studioFieldGroups(settings).flatMap((item) => item.fields) as unknown as InspectorField[])
      : canonical
  )
    .filter((field) => field.path !== "owner" && editable(field))
    .map(supportedChoices);
  const name = fields.find((field) => field.path === "element.name");
  const description = fields.find((field) => field.path === "element.description");
  // Options: the kind's installed, useful settings (today only its Options group has any), then
  // its installed performance controls.
  // A field that goes with another's value (a database's Split key) shows only while it holds.
  const performance = definition
    ? studioPerformanceFields[settings.kind].filter(
        (field) => editable(field) && studioPerformanceFieldApplies(settings, field),
      )
    : [];
  // Which tile writes a store (its owner); the others drawn to it read it. Chosen here in a design
  // not built from modules, from the tiles drawn to it; a design built from modules says it in a
  // database's ownership and access.
  const owner = definition?.fields.find((field) => field.path === "owner");
  const writtenBy =
    ref.kind === "element" &&
    owner &&
    settings.kind !== "queue" &&
    studioResourceKinds.some((kind) => kind === settings.kind) &&
    !hasModuleSelections(design)
      ? ({
          ...owner,
          label: "Written by",
          help: "The tile drawn to it that writes it; the others drawn to it read it. Its questions about writes, history and growth, and its growth marks, follow this.",
        } as InspectorField)
      : undefined;
  const options = [
    ...(writtenBy ? [writtenBy] : []),
    ...fields.filter((field) => field !== name && field !== description),
    ...performance,
  ];
  const connections =
    ref.kind === "element"
      ? design.connections.filter(
          (item) => item.from.element === ref.id || item.to.element === ref.id,
        )
      : [];
  const applications = design.elements.filter(
    (item) =>
      containerClassification(item).kind === "Application" &&
      !(ref.kind === "element" && ref.id === item.id),
  );
  const optionsFor = (field: InspectorField) => {
    if (field.control !== "reference") return [];
    if (field.reference.target === "owner")
      return writtenBy && ref.kind === "element"
        ? writerChoices(design, ref.id)
        : ownerChoices(design);
    if (field.reference.target === "origin") return originChoices(design);
    if (field.reference.target === "application")
      return applications.map((item) => ({ value: item.id, label: item.name }));
    if (field.reference.target !== "connection" || ref.kind !== "element") return [];
    const kind = field.reference.resource;
    return connections
      .filter(
        (item) =>
          item.from.element === ref.id &&
          design.architecture?.studio?.elements.find(
            (binding) => binding.element === item.to.element,
          )?.settings.kind === kind,
      )
      .map((item) => ({
        value: item.id,
        label: `${design.elements.find((element) => element.id === item.to.element)?.name} · ${item.planned.label} (${item.planned.protocol})`,
      }));
  };
  // A tile setting only its process consumes shows, while unsaved, what the process runs; a
  // setting its template reads with a default (an Identity's provider: Keycloak) shows that
  // default, not whichever choice the list puts first.
  const runs = (field: InspectorField) => {
    const control = controls.find(
      (item) =>
        (item.process || (field.control === "select" && item.origin === "descriptor-default")) &&
        `settings.${item.sourcePaths[0]?.at(-1)}` === field.path,
    );
    return control && control.origin !== "source" && control.value !== undefined
      ? String(control.value)
      : undefined;
  };
  const draftField = (field: InspectorField, className?: string) => (
    <DraftField
      key={field.path}
      idPrefix={idPrefix}
      field={field}
      draft={entry}
      className={className}
      placeholder={runs(field)}
      references={optionsFor(field)}
      help={performance.includes(field as StudioPerformanceField) || field === writtenBy}
      named={named.has(field.path)}
      onSelect={(value) =>
        // Other… empties the setting until a name is typed; nothing saves while it is empty.
        value === OTHER_PRODUCT
          ? formDrafts.change(entry.key, { [field.path]: "" }, true)
          : formDrafts.change(
              entry.key,
              field.control === "select" && !("optional" in field && field.optional)
                ? selectChange(definition?.fields ?? [], entry.values, field.path, value)
                : {
                    [field.path]: value || undefined,
                    // Choosing another value clears the settings that went with the old one.
                    ...(definition &&
                      Object.fromEntries(
                        studioSettingsClearedBy(
                          settings.kind,
                          field.path.slice("settings.".length),
                          value || undefined,
                        ).map((key) => [`settings.${key}`, undefined]),
                      )),
                  },
              true,
            )
      }
    />
  );
  const kind = ref.kind === "system" ? "System" : definition?.name;
  return (
    <form
      className="studio-inspector-form"
      aria-label={`${definition?.name ?? (ref.kind === "system" ? "System" : "General")} settings`}
      onSubmit={(event) => {
        event.preventDefault();
        void formDrafts.flush(entry.key);
      }}
    >
      <header className="lane-inspector-header">
        <div className="lane-inspector-title" data-family={definition?.visual.color ?? "generic"}>
          {ref.kind === "element" ? (
            <span className="lane-inspector-icon">
              <StudioIcon name={definition?.visual.icon} size={22} />
            </span>
          ) : null}
          {name ? draftField(name, "lane-inspector-name") : null}
        </div>
        {kind ? <p className="lane-inspector-kind">{kind}</p> : null}
        {ref.kind === "element" ? warnings : null}
      </header>
      {description ? draftField(description) : null}
      <NoteField
        projectId={spec.projectId}
        target={ref.kind === "system" ? "design" : { tile: ref.id }}
        design={design}
        label={spec.label}
      />
      {ref.kind === "system" ? warnings : null}
      {options.length ? (
        <section aria-labelledby={`${idPrefix}-options`}>
          <h3 id={`${idPrefix}-options`} className="lane-inspector-section">
            Options
          </h3>
          {options.map((field) => draftField(field))}
        </section>
      ) : null}
      <QuestionList
        projectId={spec.projectId}
        design={design}
        place={ref.kind === "system" ? "design" : { tile: ref.id }}
      />
      {openQuestions}
      {lines ? (
        <section aria-labelledby={`${idPrefix}-connections`}>
          <h3 id={`${idPrefix}-connections`} className="lane-inspector-section">
            Connections
          </h3>
          {lines}
        </section>
      ) : null}
      {modules ? (
        <section aria-labelledby={`${idPrefix}-modules`}>
          <h3 id={`${idPrefix}-modules`} className="lane-inspector-section">
            Modules
          </h3>
          {modules}
        </section>
      ) : null}
    </form>
  );
}
