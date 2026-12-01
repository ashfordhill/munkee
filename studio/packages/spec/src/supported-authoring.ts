/** Normal authoring uses installed consumers. Raw source commands remain available for
 * preserving/importing custom intent; reading a design never rewrites that intent. */
import type { z } from "zod";
import { applyOperations } from "./apply.ts";
import { canonicalJson } from "./content-hash.ts";
import type { DesignDocument } from "./design.ts";
import type { Finding } from "./findings.ts";
import { designGeneration } from "./generation.ts";
import {
  type GenerationSettingDecision,
  generationExportBlockers,
  resolveGeneration,
} from "./generation-resolver.ts";
import { callableContractRefusal, type GenerationInstalledSupport } from "./generation-support.ts";
import { hasModuleSelections } from "./module-generation.ts";
import { moduleGeneration, moduleStatuses } from "./module-status.ts";
import { studioComponentDefinitions } from "./studio-components.ts";
import {
  studioDefinitions,
  studioPerformanceFieldApplies,
  studioPerformanceFields,
  studioProductSettings,
  studioProductValue,
  studioProviderChoices,
} from "./studio-definitions.ts";
import {
  studioLinkSettingKeys,
  studioLinkSettingValues,
  studioLinkTimeLimitRefusal,
  studioLinkTimeLimits,
} from "./studio-link-settings.ts";
import {
  type StudioConnectionSettings,
  type StudioSettings,
  studioDefinitionStatus,
  studioExecutionSchema,
  studioGatewayRoutingSchema,
  studioModelSchema,
  studioProductNameSchema,
} from "./studio-model.ts";
import {
  buildStudioCommand,
  moduleAuthoringBaseline,
  studioCommandSchema,
} from "./studio-operations.ts";
import { studioLinkFanKinds } from "./studio-tiles.ts";

/** What the mouse and chat may send: the studio's commands, refused below where unsupported. */
export const supportedAuthoringCommandSchema = studioCommandSchema;
export type SupportedAuthoringCommand = z.infer<typeof supportedAuthoringCommandSchema>;

/**
 * What a normal control takes: a listed value, an integer in a range, or a line of text (a
 * database's Split key or Promoted by), which the settings' own schema checks further.
 */
export type NormalSettingSupported =
  | GenerationSettingDecision["supported"]
  | { text: { max: number } };
/**
 * A normal control. `named`: besides its listed values (suggestions), it takes any product name
 * the designer types (`studioProductNameSchema`), kept as typed.
 */
export type NormalSettingControl = Omit<GenerationSettingDecision, "supported"> & {
  supported: NormalSettingSupported;
  named?: true;
};

const designNeeds = {
  routing: "Choose how the gateway tells requests apart.",
  execution: "Choose whether it runs in containers or on a managed host.",
  engine: "Choose the engine, or type its name.",
  provider: "Choose the product or provider, or type its name.",
  host: "Choose the managed host, or type its name.",
} as const;
/**
 * Design choices no generator consumes, as normal settings on every tile of a known kind: each
 * setting that names a ready-made product, engine or provider (`studioProductSettings`, which
 * also take a typed name), a Gateway's Routing, an application's Execution (which decides
 * whether it has a Host), and the kind's optional numbers and choices (`optionalFields`: copies,
 * read replicas, timeouts, limits). A setting a template or a process consumes
 * (`resolveGeneration` traces it) keeps that consumer's decision instead: its fixed value, or
 * only the values it supports. A module's own Options are design controls on the same terms
 * (`moduleDesignControls`).
 */
function designControls(
  design: DesignDocument,
  decisions: readonly GenerationSettingDecision[],
): NormalSettingControl[] {
  const traced = new Set(
    decisions.flatMap((decision) => decision.sourcePaths.map((path) => canonicalJson(path))),
  );
  return [...tileDesignControls(design, traced), ...moduleDesignControls(design, traced)];
}
function tileDesignControls(
  design: DesignDocument,
  traced: ReadonlySet<string>,
): NormalSettingControl[] {
  return (design.architecture?.studio?.elements ?? []).flatMap((binding, index) => {
    const { settings } = binding;
    if (studioDefinitionStatus(binding.definition, settings.kind) !== "known") return [];
    const values = settings as unknown as Record<string, unknown>;
    const path = (key: string) => ["architecture", "studio", "elements", index, "settings", key];
    const control = (
      key: keyof typeof designNeeds,
      supported: readonly string[],
      named = false,
    ): NormalSettingControl[] =>
      key in values && !traced.has(canonicalJson(path(key)))
        ? [
            {
              input: `${settings.kind}.${key}`,
              sourcePaths: [path(key)],
              origin: "source",
              value: values[key] as string,
              supported: { values: [...supported] },
              consumer: `design.${key}`,
              outputPaths: [],
              status: "supported",
              userNeed: designNeeds[key],
              normalControl: true,
              ...(named && { named: true as const }),
            },
          ]
        : [];
    // An optional number or choice the kind already lists (copies, read replicas, a request
    // timeout, a worker's concurrency): unset until the designer says, and clearable again.
    const optional = (field: OptionalField): NormalSettingControl[] => {
      const key = field.path.slice("settings.".length);
      if (traced.has(canonicalJson(path(key)))) return [];
      const value = values[key] as string | number | undefined;
      return [
        {
          input: `${settings.kind}.${key}`,
          sourcePaths: [path(key)],
          origin: value === undefined ? "missing" : "source",
          ...(value !== undefined && { value }),
          supported:
            field.control === "integer"
              ? { integer: { min: field.min, max: field.max } }
              : field.control === "text"
                ? { text: { max: field.max } }
                : { values: field.choices.map((choice) => choice.value) },
          consumer: `design.${key}`,
          outputPaths: [],
          status: "supported",
          userNeed: `Optional: ${field.label.toLowerCase()}. Leave it unset when the design doesn't say.${dependsOn(settings.kind, field)}`,
          canClear: true,
          normalControl: true,
        },
      ];
    };
    return [
      ...(settings.kind === "gateway"
        ? control("routing", studioGatewayRoutingSchema.options)
        : []),
      ...control("execution", studioExecutionSchema.options),
      ...(studioProductSettings[settings.kind] ?? []).flatMap((key) =>
        control(key, listedProducts(settings, key), true),
      ),
      ...optionalFields(settings.kind).flatMap(optional),
    ];
  });
}
/**
 * The Options of a module the designer writes, as design controls: a Data access's Pool size,
 * Read routing and Statement timeout, an Event publisher's Transactional outbox, an Event
 * consumer's Concurrency, an External call's Circuit breaker and the like. Such a module is
 * declared as a Stub and could not lead a template in its tile (`moduleGeneration`): a lead that
 * is still a Stub only waits for a connection, and then its template decides its settings. A
 * number is unset until chosen and clearable; a choice keeps one of its listed values. A module
 * a template covers keeps only what its template consumes, a module of a design with no module
 * declarations (Custom) keeps its saved settings unshown, and a reference (a consumer's
 * Dead-letter queue) is not a control: controls take a number or a listed value.
 */
function moduleDesignControls(
  design: DesignDocument,
  traced: ReadonlySet<string>,
): NormalSettingControl[] {
  const studio = design.architecture?.studio;
  const components = studio?.components ?? [];
  if (!components.length) return [];
  const hostKind = new Map(studio?.elements.map((row) => [row.element, row.settings.kind]));
  const written = new Set(
    moduleStatuses(design)
      .filter((item) => item.status === "stub")
      .map((item) => item.module),
  );
  return components.flatMap((component, index) => {
    const host = hostKind.get(component.host);
    if (!written.has(component.id) || !host) return [];
    if (moduleGeneration(component.settings.kind, host) === "lead") return [];
    const values = component.settings as unknown as Record<string, unknown>;
    const path = (key: string) => ["architecture", "studio", "components", index, "settings", key];
    return studioComponentDefinitions[component.settings.kind].fields.flatMap(
      (field): NormalSettingControl[] => {
        if (!field.path.startsWith("settings.") || field.group !== "Options") return [];
        if (field.control !== "integer" && field.control !== "select") return [];
        const key = field.path.slice("settings.".length);
        if (traced.has(canonicalJson(path(key)))) return [];
        const value = values[key] as string | number | undefined;
        return [
          {
            input: `${component.settings.kind}.${key}`,
            sourcePaths: [path(key)],
            origin: value === undefined ? "missing" : "source",
            ...(value !== undefined && { value }),
            supported:
              field.control === "integer"
                ? { integer: { min: field.min, max: field.max } }
                : { values: field.choices.map((choice) => choice.value) },
            consumer: `design.${key}`,
            outputPaths: [],
            status: "supported",
            userNeed:
              field.control === "integer"
                ? `Optional: ${field.label.toLowerCase()}. Leave it unset when the design doesn't say.`
                : `Choose the module's ${field.label.toLowerCase()}.`,
            ...(field.control === "integer" && { canClear: true as const }),
            normalControl: true,
          },
        ];
      },
    );
  });
}
/** The other setting and value a field goes with ("Split: Split by a key"), if it has one. */
function goesWith(kind: StudioSettings["kind"], field: OptionalField): string | undefined {
  const when = "when" in field ? field.when : undefined;
  if (!when) return undefined;
  const other = studioPerformanceFields[kind].find((item) => item.path === when.path);
  const words =
    other?.control === "select"
      ? other.choices.find((choice) => choice.value === when.equals)?.label
      : undefined;
  return other ? `${other.label}: ${words ?? when.equals}` : undefined;
}
/** For a field that goes with another's value: " Goes with Split: Split by a key." */
const dependsOn = (kind: StudioSettings["kind"], field: OptionalField) => {
  const other = goesWith(kind, field);
  return other ? ` Goes with ${other}.` : "";
};
type OptionalField = { path: string; label: string; when?: { path: string; equals: string } } & (
  | { control: "integer"; min: number; max: number }
  | { control: "select"; choices: readonly { value: string }[] }
  | { control: "text"; max: number }
);
/**
 * A kind's optional numbers, choices and lines of text, as design controls: its own optional
 * number fields (a worker's Concurrency, a cache's Time to live, a queue's Retention) and its
 * performance fields (`studioPerformanceFields`: replicas, autoscaling, request timeout,
 * concurrency limit, a database's Split, Split key, Number of stores, Read replicas, Copies,
 * Copies that must confirm, When the primary stops, Promoted by and Backups, a cache's topology
 * and eviction, partitions, cached redirects). A field that depends on another (the Split key on
 * Split) is a control whatever that other holds, so chat can set both in turn; the settings'
 * schema refuses a value that contradicts the other's.
 */
function optionalFields(kind: StudioSettings["kind"]): OptionalField[] {
  const own = studioDefinitions[kind].fields.filter(
    (field) => field.control === "integer" && "optional" in field && field.optional,
  );
  return [...own, ...studioPerformanceFields[kind]].filter(
    (field): field is typeof field & OptionalField =>
      field.path.startsWith("settings.") &&
      (field.control === "integer" || field.control === "select" || field.control === "text"),
  );
}
/** A product setting's listed values: a provider's narrowed to its engine's row. */
function listedProducts(settings: StudioSettings, key: string): string[] {
  if (key === "provider") {
    const narrowed = studioProviderChoices(settings);
    if (narrowed.length) return narrowed.map((choice) => choice.value);
  }
  const field = studioDefinitions[settings.kind].fields.find(
    (item) => item.path === `settings.${key}`,
  );
  return field?.control === "select" ? field.choices.map((choice) => choice.value) : [];
}

export function normalGenerationControls(
  design: DesignDocument,
  installed: GenerationInstalledSupport,
): NormalSettingControl[] {
  const resolved = resolveGeneration(design, installed);
  // A refused model shows only the controls that put it right (V3-18); these wait with the rest.
  return [
    ...resolved.settings.filter((setting) => setting.normalControl),
    ...(designGeneration(design) && !resolved.model
      ? []
      : designControls(design, resolved.settings)),
  ];
}

/** Only the first source path is authoritative; traced mirrors are updated atomically below. */
export function normalSettingFields(
  design: DesignDocument,
  installed: GenerationInstalledSupport,
  target: { element: string } | { component: string },
) {
  const studio = design.architecture?.studio;
  const path =
    "element" in target
      ? [
          "architecture",
          "studio",
          "elements",
          studio?.elements.findIndex((row) => row.element === target.element) ?? -1,
          "settings",
        ]
      : [
          "architecture",
          "studio",
          "components",
          studio?.components?.findIndex((row) => row.id === target.component) ?? -1,
          "settings",
        ];
  return normalGenerationControls(design, installed).filter(
    (control) => canonicalJson(control.sourcePaths[0]?.slice(0, -1)) === canonicalJson(path),
  );
}

/** What to draw instead of a legacy kind, in plain words. */
const legacyKindInstead: Partial<Record<string, string>> = {
  billing:
    "For payments, add a Service that owns its payment records and calls the provider as an External API.",
  notification:
    "For notifications, add a Worker or Service that calls the provider as an External API.",
  redirect: "For redirects, add a Service.",
};

export function buildSupportedAuthoringCommand(
  design: DesignDocument,
  raw: SupportedAuthoringCommand,
  installed: GenerationInstalledSupport,
) {
  const command = supportedAuthoringCommandSchema.parse(raw);
  // Validate a disposable result before returning any operations. Imported custom intent stays
  // readable/repairable; a normal edit may not introduce a new unsupported composition.
  const checked = (batch: ReturnType<typeof buildStudioCommand>) => {
    const next = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
    if (!next.ok) throw new Error(next.errors.map((entry) => entry.message).join("\n"));
    if (
      (command.type === "edit" && !command.settings && command.owner === undefined) ||
      (command.type === "editComponent" && !command.settings) ||
      command.type === "editSystem" ||
      command.type === "renameAction" ||
      command.type === "setNote" ||
      command.type === "answerQuestion"
    )
      return batch;
    const baseline =
      !designGeneration(design) && designGeneration(next.design)
        ? moduleAuthoringBaseline(design)
        : design;
    const existing = new Set(
      generationExportBlockers(baseline, installed).map((entry) =>
        refusalIdentity(baseline, entry),
      ),
    );
    const introduced = generationExportBlockers(next.design, installed).find(
      (entry) => !existing.has(refusalIdentity(next.design, entry)),
    );
    if (introduced) throw new Error(introduced.message);
    return batch;
  };
  // The link fan's kinds are what a new tile can be by mouse; the legacy kinds keep working on
  // existing tiles but are never added (module authoring contract, D6).
  if (command.type === "addTile" && !studioLinkFanKinds.includes(command.tile.kind)) {
    const name = studioDefinitions[command.tile.kind].name;
    const instead = legacyKindInstead[command.tile.kind] ?? "";
    throw new Error(
      `A new tile can't be ${name}: new tiles are the link fan's kinds (${studioLinkFanKinds.map((kind) => studioDefinitions[kind].name).join(", ")}). Existing ${name} tiles keep working.${instead && ` ${instead}`}`,
    );
  }
  if (command.type === "createComponent" || command.type === "connectComponent")
    throw new Error(
      "Add a module with addModule and connect it with connectModule; its generation and ownership are derived in the same step.",
    );
  // Once modules generate code, removing one or its link must re-derive, as the mouse does.
  if (
    (command.type === "removeComponent" || command.type === "disconnectComponent") &&
    hasModuleSelections(design)
  )
    throw new Error(
      command.type === "removeComponent"
        ? "Remove a module with removeModule; its tile's generation is derived again in the same step."
        : "Disconnect a module with disconnectModule; its tile's generation is derived again in the same step.",
    );
  if (command.type === "setRunnableProcesses" && command.on && !installed.processes)
    throw new Error("Runnable processes aren't installed in this studio's generator.");
  if (
    command.type === "editConnection" &&
    Object.keys(command.planned ?? {}).some((key) => key !== "label")
  )
    throw new Error(
      "A link's protocol, interaction and security follow from its two ends; only its action label and its time limits are edited.",
    );
  if (command.type === "editConnection" && command.settings) {
    const refusal = linkSettingsRefusal(design, command.connection, command.settings);
    if (refusal) throw new Error(refusal);
  }
  if (command.type === "changeKind")
    throw new Error(
      "Kind replacement has no supported normal workflow; custom replacement requires a generation gap.",
    );
  if (command.type === "connectModule") {
    const module = design.architecture?.studio?.components?.find(
      (item) => item.id === command.module,
    );
    const slot =
      module &&
      studioComponentDefinitions[module.settings.kind].slots.find(
        (item) => item.id === command.slot,
      );
    for (const required of slot?.callables ?? []) {
      const actual = installed.callables?.find(
        (item) => item.contract.id === required.id,
      )?.contract;
      const reason = actual
        ? callableContractRefusal(required, actual)
        : `Callable ${required.id}@${required.version} has no installed adapter.`;
      if (reason) throw new Error(reason);
    }
  }
  if (command.type === "addTile") {
    const batch = buildStudioCommand(design, command);
    // Normal creation defaults are authoring behavior, never a migration of saved input.
    for (const op of batch.ops) {
      if (op.op !== "setStudio" || !op.studio) continue;
      const studio = studioModelSchema.parse(op.studio);
      const binding = studio.elements.find((row) => row.element === command.tile.id);
      // A Gateway is the front door itself, so it asks for none in front of it.
      if (
        binding &&
        "exposure" in binding.settings &&
        binding.settings.kind !== "identity" &&
        binding.settings.kind !== "gateway"
      ) {
        binding.settings.frontDoor = "required";
        if ("lane" in command.from) binding.settings.exposure = "public";
      }
      op.studio = studio;
    }
    return checked(batch);
  }
  if ((command.type !== "edit" && command.type !== "editComponent") || !command.settings)
    return checked(buildStudioCommand(design, command));
  const studio = design.architecture?.studio;
  const target =
    command.type === "edit"
      ? studio?.elements.find((row) => row.element === command.element)
      : studio?.components?.find((row) => row.id === command.component);
  const controls = normalSettingFields(
    design,
    installed,
    command.type === "edit" ? { element: command.element } : { component: command.component },
  );
  const previous = target?.settings as unknown as Record<string, unknown> | undefined;
  const next = { ...(command.settings as unknown as Record<string, unknown>) };
  // A typed name that is a listed value or its label ("Amazon S3", "Envoy") is that value.
  for (const control of controls) {
    const key = String(control.sourcePaths[0]?.at(-1));
    const value = next[key];
    if (control.named && typeof value === "string" && command.type === "edit" && command.settings)
      next[key] = studioProductValue(command.settings.kind, key, value);
  }
  const changed = [...new Set([...Object.keys(previous ?? {}), ...Object.keys(next)])].filter(
    (key) => canonicalJson(previous?.[key]) !== canonicalJson(next[key]),
  );
  const named = (control: NormalSettingControl, value: unknown) =>
    !!control.named && studioProductNameSchema.safeParse(value).success;
  for (const key of changed) {
    const control = controls.find((control) => control.sourcePaths[0]?.at(-1) === key);
    const value = next[key];
    // A setting that goes with another's value (a database's Split key with Split "by-key") is
    // set only once that value is chosen, as the inspector shows it only then.
    const field =
      command.type === "edit" && command.settings
        ? studioPerformanceFields[command.settings.kind].find(
            (item) => item.path === `settings.${key}`,
          )
        : undefined;
    if (
      field?.when &&
      value !== undefined &&
      command.type === "edit" &&
      command.settings &&
      !studioPerformanceFieldApplies(next as unknown as StudioSettings, field)
    )
      throw new Error(
        `${field.label} goes with ${goesWith(command.settings.kind, field as OptionalField)}: choose that first.`,
      );
    // Clearing an optional setting restores the template or process default.
    if ((control?.process || control?.canClear) && value === undefined) continue;
    // A Host comes and goes with managed execution; the settings schema checks its value.
    if (
      key === "host" &&
      changed.includes("execution") &&
      controls.some((item) => item.sourcePaths[0]?.at(-1) === "execution")
    )
      continue;
    if (
      !control ||
      !("values" in control.supported
        ? control.supported.values.includes(value as string | number) || named(control, value)
        : "text" in control.supported
          ? typeof value === "string" && value.length <= control.supported.text.max
          : typeof value === "number" &&
            Number.isInteger(value) &&
            value >= control.supported.integer.min &&
            value <= control.supported.integer.max)
    )
      throw new Error(
        `${key} has no installed, useful editable consumer for this target/value. Existing intent is preserved; explicitly requested custom behavior must be recorded as a generation gap.`,
      );
  }
  const edited = { ...command, settings: next } as typeof command;
  const batch = buildStudioCommand(design, edited);
  // A single architecture update owns both the authoritative field and its traced mirrors.
  const mirrored = controls.filter(
    (control) =>
      changed.includes(String(control.sourcePaths[0]?.at(-1))) && control.sourcePaths.length > 1,
  );
  for (const op of batch.ops) {
    if (op.op !== "setStudio" || !op.studio) continue;
    for (const control of mirrored)
      for (const path of control.sourcePaths.slice(1)) {
        let object: unknown = op.studio;
        for (const key of path.slice(2, -1))
          object = (object as Record<string | number, unknown>)[key];
        (object as Record<string | number, unknown>)[String(path.at(-1))] =
          next[String(control.sourcePaths[0]?.at(-1))];
      }
  }
  return checked(batch);
}

/**
 * Why new settings for a link are refused, or undefined: only its time limits change
 * (`studioLinkTimeLimits`), and only those the link takes. Its channel role follows from its ends.
 */
function linkSettingsRefusal(
  design: DesignDocument,
  connection: string,
  settings: StudioConnectionSettings,
): string | undefined {
  const current = design.architecture?.studio?.connections.find(
    (item) => item.connection === connection,
  )?.settings;
  if (canonicalJson(current?.channelUse) !== canonicalJson(settings.channelUse))
    return "A link's publish or consume role follows from its two ends; it is not edited.";
  // Compared as the fields read them: a retry stored as "unspecified" says nothing.
  const before = studioLinkSettingValues(current);
  const after = studioLinkSettingValues(settings);
  const changed = studioLinkSettingKeys.filter((key) => before[key] !== after[key]);
  if (!changed.length) return undefined;
  const limits = studioLinkTimeLimits(design, connection);
  if (!limits) return studioLinkTimeLimitRefusal(design, connection);
  const offered = new Set(limits.fields.map((field) => field.key));
  for (const key of changed)
    if (!offered.has(key)) {
      const said = limits.saidElsewhere?.key === key ? limits.saidElsewhere : undefined;
      return said
        ? `How long this link's caller waits is ${said.by}; set it there.`
        : `This link has no ${key} setting.`;
    }
  return undefined;
}

/** Array positions can move during a repair. Compare the addressed source identity instead. */
function refusalIdentity(design: DesignDocument, entry: Finding): string {
  let value: unknown = design;
  const path = (entry.target.path ?? []).map((key) => {
    const next = value && typeof value === "object" ? Reflect.get(value, key) : undefined;
    const stable =
      typeof key === "number" && next && typeof next === "object"
        ? ["id", "element", "connection", "role", "resource"].flatMap((field) =>
            typeof Reflect.get(next, field) === "string" ? [[field, Reflect.get(next, field)]] : [],
          )
        : [];
    value = next;
    return stable.length ? stable : key;
  });
  return canonicalJson({ code: entry.code, path, message: entry.message });
}
