/** Pure source normalization shared by future assemblers, mouse controls and chat validation. */
import { freezeRecord } from "./content-hash.ts";
import type { DesignDocument } from "./design.ts";
import { type Finding, finding, isStructural } from "./findings.ts";
import {
  designGeneration,
  type GenerationDependency,
  type GenerationSelection,
  generationHost,
  generationReferences,
  generationSchema,
} from "./generation.ts";
import {
  cacheReaderCallableContracts,
  generationCallableContracts,
  generationExtensionApi,
  generationPolicies,
  generationRuntime,
  knownGenerationPreset,
  knownGenerationTemplate,
  rateLimiterCallableContracts,
} from "./generation-catalog.ts";
import {
  callableContractRefusal,
  type GenerationCallableContract,
  type GenerationInstalledSupport,
  type GenerationProcessKind,
  type GenerationSettingRule,
  type GenerationSupportedValues,
  type GenerationValue,
  generationCapabilities,
  generationProcessHttpDefaults,
  generationProcessSettingKinds,
  generationProcessSettings,
  generationProcessShapes,
  generationRetentionSettings,
  generationStubQueueProvider,
  sessionForwardingRefusal,
} from "./generation-support.ts";
import { idSchema } from "./ids.ts";
import { sameContractRef } from "./operation-records.ts";
import {
  accessAllows,
  designOwnership,
  ownershipFindings,
  type ProductAccess,
} from "./ownership.ts";
import {
  receiptDayDefaults,
  type StudioComponent,
  type StudioComponentKind,
  type StudioComponentTargetKind,
  type StudioModuleSlot,
} from "./studio-components.ts";
import { type StudioStoreAccess, studioStoreAccess } from "./studio-links.ts";
import { type StudioKind, studioDefinitionStatus } from "./studio-model.ts";
import { moduleLinkSlot, moduleSlots, studioComponentTargetKind } from "./studio-modules.ts";
import { validateDesign } from "./validate.ts";

type Path = (string | number)[];
export type GenerationSettingDecision = {
  /** The template selection that consumes it. Absent on a process's own setting. */
  selection?: string;
  /** A tile setting only its process consumes (v3 contract, section 4): the process's tile. */
  process?: string;
  input: string;
  sourcePaths: Path[];
  origin: "source" | "descriptor-default" | "missing";
  value?: GenerationValue;
  supported: GenerationSupportedValues;
  consumer: string;
  outputPaths: string[];
  status: "supported" | "fixed" | "unsupported" | "missing";
  canClear?: true;
  userNeed?: string;
  normalControl: boolean;
};
export type NormalizedGenerationSelection = {
  id: string;
  target: GenerationSelection["target"];
  host: string;
  owner?: string;
  roleSourcePath?: Path;
  template: GenerationSelection["template"];
  binding: GenerationSelection["binding"];
  sourcePath: Path;
  identity?: {
    element: string;
    guard: string;
    provider: "keycloak" | "auth0";
    credential: "jwt" | "session";
    sourcePaths: Path[];
  };
  inputs: Record<string, GenerationValue>;
  resources: {
    field: string;
    element: string;
    /** Human label retained for the generated deployment contract. */
    name: string;
    connection: string;
    sourcePath: Path;
    permissionPaths: Path[];
    identity: { local: string; sql: string };
    authority?: string;
    access?: "read" | "write" | "read-write";
    declaredAccess?: "read" | "write" | "read-write";
    boundary?: "published-read";
    channel?: "publish" | "consume";
  }[];
  policies: (typeof generationPolicies)[keyof typeof generationPolicies][];
  /** A module stub's module: what its stub files declare (module authoring contract, section 6). */
  module?: NormalizedStubModule;
};
/** A stub module and each of its slots, in catalog order, with the links that fill them. */
export type NormalizedStubModule = {
  component: string;
  name: string;
  kind: StudioComponentKind;
  /** Its tile's name. */
  hostName: string;
  /** The module's own purpose, when it has one. */
  description?: string;
  sourcePath: Path;
  slots: {
    id: StudioModuleSlot["id"];
    use: StudioModuleSlot["use"];
    need: StudioModuleSlot["need"];
    targets: StudioComponentTargetKind[];
    /** An in-process slot's module kind. */
    module?: StudioComponentKind;
    callables?: GenerationCallableContract[];
    many?: true;
    connections: {
      /** The module link. */
      link: string;
      sourcePath: Path;
      target:
        | {
            kind: "element";
            element: string;
            name: string;
            tile: StudioKind;
            /** The host's link the module link goes through. */
            connection: string;
            /** A store link reads or writes (`studioStoreAccess`); a queue link publishes or consumes. */
            access?: StudioStoreAccess;
            channel?: "publish" | "consume";
          }
        | {
            kind: "component";
            component: string;
            name: string;
            module: StudioComponentKind;
          };
    }[];
  }[];
};
/**
 * A limit a process runs: the tile's value a template on it consumes (`template`), else the tile's
 * own saved value (`tile`, v3 contract section 4), else the initial value (`fixed`).
 */
export type NormalizedProcessSetting = {
  value: number;
  origin: "template" | "tile" | "fixed";
  /** The template selection that consumes the tile's value. */
  selection?: string;
  sourcePaths: Path[];
};
/**
 * One application tile's process (tile process contract, section 2): `app-<tile>` running
 * `src/processes/<tile>.ts`. An HTTP process serves `/healthz` and its routes; a worker runs its
 * loops. It lists the templates selected on its tile and each stub's role (section 4).
 */
export type NormalizedProcess = {
  tile: string;
  /** Explicit issuer selection, independent of user Sign-in. Client/audience IDs use stable IDs. */
  workload?: {
    identity: string;
    provider?: "auth0";
    client: string;
    audience: string;
    sourcePaths: Path[];
  };
  serviceCalls?: {
    module: string;
    target: string;
    operations: string[];
    forwardUser: boolean;
    /** Private request-scoped Browser session bridge; never background user authority. */
    sessionUser?: true;
    sourcePath: Path;
  }[];
  workloadCallers?: string[];
  name: string;
  kind: GenerationProcessKind;
  shape: "http" | "worker";
  /** HTTP only: public for a lane entry or a saved public exposure, else internal. */
  exposure?: "public" | "internal";
  /** Absence is legacy none; only public HTTP processes can require the stamp. */
  frontDoor?: "required";
  http?: {
    requestTimeoutMs: NormalizedProcessSetting;
    concurrencyLimit: NormalizedProcessSetting;
  };
  /** A worker's loop concurrency: its template's, else the tile's Concurrency, else 1. Its stub
   * loops run it (v3 contract, section 4). */
  worker?: { concurrency: NormalizedProcessSetting };
  sourcePath: Path;
  /** Each template on the tile, with its lead module when the selection targets one. */
  templates: {
    selection: string;
    template: GenerationSelection["template"];
    lead?: { module: string; name: string; kind: StudioComponentKind };
  }[];
  stubs: {
    module: string;
    selection: string;
    role: "loop" | "route" | "library" | "scheduled-task" | "webhook-receiver";
    /** A loop stub's queues, one loop each (section 5): the queue tile with its saved mode and
     * provider, and the module link that consumes it. */
    consumes?: NormalizedLoopQueue[];
    /** Every other store or channel the stub links to, provisioned for its tile (section 6). */
    stores?: NormalizedStubStore[];
  }[];
  /** Each module in the tile that writes a database other than through an outbox (v3 contract,
   * section 1): it gets its own SQL file and schema there. */
  writers?: NormalizedModuleWriter[];
  productAccess?: {
    resource: string;
    owner: string;
    schema?: string;
    product: ProductAccess;
  }[];
};
/**
 * A module that writes a database (v3 contract, section 1): a template's module whose resolved
 * access to it is write or read & write, or a stub whose link writes it (`stubLinkUse`, with
 * another owner's store read only). Declared owner product SQL contributors remain when runtime
 * grants become read-only or empty; revoking access never moves or removes their SQL namespace.
 * An Event publisher's outbox is its template's table, not one.
 */
export type NormalizedModuleWriter = {
  module: string;
  name: string;
  kind: StudioComponentKind;
  /** The selection that covers it: its template's, or its own stub. */
  selection: string;
  database: string;
  databaseName: string;
  access: "read" | "write" | "read-write";
  /** The module's source path. */
  sourcePath: Path;
  /** The module links that write the database. */
  links: Path[];
};
/** A queue a loop stub consumes, worked out from its links as the resolver reads the design. */
export type NormalizedLoopQueue = {
  element: string;
  name: string;
  mode: "work-queue" | "topic";
  provider: string;
  link: string;
  sourcePath: Path;
};
/**
 * A store a stub reads or writes, or a queue it publishes to (tile process contract, section 6),
 * worked out from the link as the resolver reads the design. MA05's ownership is only read: a
 * database, bucket or index whose authority is another owner gives the stub read only, through
 * what that owner publishes. Nothing is written.
 */
export type NormalizedStubStore = {
  element: string;
  name: string;
  kind: "database" | "cache" | "queue" | "object-store" | "search";
  /** The link's use (`stubLinkUse`): read, write or read-write for a store, publish for a queue. */
  access: "read" | "write" | "read-write" | "publish";
  /** Another owner's authority: read only, through its published views. */
  boundary?: "published-read";
  /** The tile's saved provider, engine, queue mode and object access. */
  provider: string;
  engine?: string;
  mode?: "work-queue" | "topic";
  objects?: "private" | "public";
  link: string;
  sourcePath: Path;
};
type StubTarget = NormalizedStubModule["slots"][number]["connections"][number]["target"];
/** How a stub's link uses its target: the slot's use, narrowed by the link's own read or
 * channel. A queue link that doesn't consume publishes. */
export function stubLinkUse(use: StudioModuleSlot["use"], target: StubTarget): string {
  if (target.kind === "component") return "in-process";
  const kind = studioComponentTargetKind(target.tile);
  if (kind === "queue")
    return use === "publish" || use === "consume" ? use : (target.channel ?? "publish");
  const store =
    kind === "database" || kind === "cache" || kind === "search" || kind === "object-store";
  if (store && (use === "read-write" || use === "uses"))
    return target.access === "write" ? "read-write" : "read";
  if (use === "uses") return "request";
  return use;
}
/** One installed operation on an existing module, traced back to the saved design. */
export type NormalizedCallableCapability = {
  id: string;
  contract: GenerationCallableContract;
  selection: string;
  module: string;
  process: string;
  owner: string;
  role: "api" | "worker";
  sourcePath: Path;
  roleSourcePath: Path;
  transport: "http" | "in-process" | "delivery-consumer" | "scheduled-task";
  dependencies: string[];
  access: {
    resource: string;
    name: string;
    use: "read" | "write";
    sourcePath: Path;
  }[];
  caller:
    | { kind: "public" }
    | {
        kind: "verified-principal";
        identity: string;
        guard: string;
        sourcePath: Path;
      };
  lifecycle: { process: string; mechanism: string };
  extensionApiVersion: number;
};
export type NormalizedGeneration = {
  version: 1;
  extensionApi: typeof generationExtensionApi;
  capabilities: NormalizedCallableCapability[];
  /** Explicit product permissions in the existing ownership system; never template tables. */
  productState: {
    resource: string;
    owner: string;
    schema?: string;
    access: { host: string; product: ProductAccess; sourcePath: Path }[];
  }[];
  runtime: GenerationSelection["template"];
  preset?: GenerationSelection["template"];
  selections: NormalizedGenerationSelection[];
  localAdapterTreatments: {
    sourcePath: Path;
    declared: GenerationValue;
    actual: string;
    classification: "unsupported-intent";
    reason: string;
  }[];
  /** Present only with Runnable processes on: every application tile that runs, by ID. */
  processes?: NormalizedProcess[];
  /** Present only with Runnable processes on and a CDN tile: what each CDN fronts. */
  delivery?: NormalizedDelivery[];
};
/**
 * A CDN tile and the object storage it fronts (V3-08): its links to object storage tiles and its
 * saved origin, each with its saved access and provider. The local edge serves one public
 * bucket's objects at `/cdn/<cdn>/`.
 */
export type NormalizedDelivery = {
  cdn: string;
  name: string;
  sourcePath: Path;
  origins: {
    element: string;
    name: string;
    objects: "private" | "public";
    provider: string;
    /** The link to it, or the CDN's saved origin. */
    sourcePath: Path;
  }[];
};
const supports = (support: GenerationSupportedValues, value: GenerationValue) =>
  "values" in support
    ? support.values.includes(value)
    : typeof value === "number" &&
      Number.isInteger(value) &&
      value >= support.integer.min &&
      value <= support.integer.max;
/** Bijection on strict canonical slugs: no truncation, lossy sanitization or label-derived names. */
export function generationLocalIdentity(element: string) {
  const local = idSchema.parse(element);
  return { local, sql: local.replaceAll("-", "_") };
}
const safeOutputPath = (path: string) =>
  path.length > 0 &&
  !path.includes("\\") &&
  !path.startsWith("/") &&
  path.split("/").every((part) => /^[a-zA-Z0-9_.-]+$/.test(part) && part !== "." && part !== "..");

/** What a stub declares: its module, and each slot with the tiles or module its links reach. */
function stubModule(
  design: DesignDocument,
  component: StudioComponent,
  sourcePath: Path,
): NormalizedStubModule {
  const studio = design.architecture?.studio;
  const links = studio?.componentConnections ?? [];
  const name = (id: string) => design.elements.find((entry) => entry.id === id)?.name ?? id;
  type Connection = NormalizedStubModule["slots"][number]["connections"][number];
  const connection = (id: string): Connection[] => {
    const index = links.findIndex((link) => link.id === id);
    const link = links[index];
    if (!link) return [];
    const sourcePath: Path = ["architecture", "studio", "componentConnections", index];
    const to = link.to;
    if (to.kind === "component") {
      const target = studio?.components?.find((entry) => entry.id === to.id);
      return target
        ? [
            {
              link: link.id,
              sourcePath,
              target: {
                kind: "component",
                component: target.id,
                name: target.name,
                module: target.settings.kind,
              },
            },
          ]
        : [];
    }
    const tile = studio?.elements.find((entry) => entry.element === to.id)?.settings.kind;
    if (!tile) return [];
    const access = studioStoreAccess(design, to.via);
    // A queue link's declared use, else its direction: the host publishes into the queue.
    const channel =
      tile === "queue"
        ? (studio?.connections.find((entry) => entry.connection === to.via)?.settings.channelUse ??
          (design.connections.find((entry) => entry.id === to.via)?.from.element === component.host
            ? "publish"
            : "consume"))
        : undefined;
    return [
      {
        link: link.id,
        sourcePath,
        target: {
          kind: "element",
          element: to.id,
          name: name(to.id),
          tile,
          connection: to.via,
          ...(access && { access }),
          ...(channel && { channel }),
        },
      },
    ];
  };
  return {
    component: component.id,
    name: component.name,
    kind: component.settings.kind,
    hostName: name(component.host),
    ...(component.description && { description: component.description }),
    sourcePath,
    slots: moduleSlots(design, component.id).map(({ slot, links: filled }) => ({
      id: slot.id,
      use: slot.use,
      need: slot.need,
      targets: [...slot.targets],
      ...(slot.module && { module: slot.module }),
      ...(slot.callables && { callables: structuredClone([...slot.callables]) }),
      ...(slot.many && { many: true as const }),
      connections: filled.flatMap((item) => connection(item.id)),
    })),
  };
}

export function resolveGeneration(
  design: DesignDocument,
  installed: GenerationInstalledSupport = { templates: [] },
) {
  const findings: Finding[] = [];
  const settings: GenerationSettingDecision[] = [];
  const report = (
    code: "CONFIG_INVALID" | "CONFIG_REQUIRED" | "NEEDS_TEMPLATE",
    path: Path,
    message: string,
  ) => findings.push(finding(code, message, { path }));
  const raw = designGeneration(design);
  if (!raw) return freezeRecord({ model: undefined, findings, settings, complete: false });
  const parsed = generationSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues)
      report(
        "CONFIG_INVALID",
        ["generation", ...issue.path.map((p) => (typeof p === "number" ? p : String(p)))],
        issue.message,
      );
    return freezeRecord({ model: undefined, findings, settings, complete: false });
  }
  // Structural source checks apply even to historic documents. Readiness is resolved below only
  // for selected behavior; strict TinyURL/legacy operation evidence is a separate contract.
  findings.push(...validateDesign(design).filter(isStructural));
  const generation = parsed.data;
  const runtimeInstalled =
    !!installed.runtime &&
    sameContractRef(installed.runtime, generation.runtime) &&
    sameContractRef(generation.runtime, generationRuntime.ref);
  if (!runtimeInstalled)
    report(
      "NEEDS_TEMPLATE",
      ["generation", "runtime"],
      "Exact local runtime implementation is not installed by the host.",
    );
  if (generation.processes && !installed.processes)
    report(
      "NEEDS_TEMPLATE",
      ["generation", "processes"],
      "Runnable processes are not installed by the host.",
    );
  if (
    generation.processes &&
    (generation.preset || generation.selections.some((item) => item.target.kind === "element"))
  )
    report(
      "CONFIG_INVALID",
      ["generation", "processes"],
      "Runnable processes needs a design built from modules.",
    );
  const preset = generation.preset;
  if (
    preset &&
    (!knownGenerationPreset(preset) ||
      !installed.presets?.some((ref) => sameContractRef(ref, preset)))
  )
    report(
      "NEEDS_TEMPLATE",
      ["generation", "preset"],
      "Exact preset composition is not installed by the host.",
    );
  if (preset) {
    const definition = knownGenerationPreset(preset)?.definition;
    for (const required of definition?.templates ?? [])
      if (!generation.selections.some((selection) => sameContractRef(selection.template, required)))
        report(
          "CONFIG_REQUIRED",
          ["generation", "selections"],
          `Selected preset requires an explicit ${required.id} selection; parsing never attaches one.`,
        );
  }
  for (const template of installed.templates) {
    const entries = installed.templates.filter((entry) => sameContractRef(entry.ref, template.ref));
    if (entries.length !== 1)
      report("CONFIG_INVALID", ["generation"], "Installed template identities must be unique.");
    const keys = new Set<string>();
    for (const consumer of template.consumers) {
      if (
        keys.has(consumer.input) ||
        consumer.outputPaths.length === 0 ||
        !consumer.outputPaths.every(safeOutputPath)
      )
        report(
          "CONFIG_INVALID",
          ["generation"],
          "Installed consumer inputs must be unique and name safe relative output paths.",
        );
      keys.add(consumer.input);
    }
  }
  const ownership = designOwnership(design);
  findings.push(...ownershipFindings(design).filter(isStructural));
  const studio = design.architecture?.studio;
  const element = (id: string) => studio?.elements.find((entry) => entry.element === id);
  const elementPath = (id: string): Path => [
    "architecture",
    "studio",
    "elements",
    studio?.elements.findIndex((entry) => entry.element === id) ?? -1,
    "settings",
  ];
  const componentPath = (id: string): Path => [
    "architecture",
    "studio",
    "components",
    studio?.components?.findIndex((entry) => entry.id === id) ?? -1,
    "settings",
  ];
  const identityChoices = new Set<string>();
  const keycloakOnlyIdentities = new Set<string>();
  const providerFor = (id: string) => {
    const binding = element(id);
    return binding?.settings.kind === "identity"
      ? (binding.settings.provider ?? "oidc")
      : undefined;
  };
  // A module with a module-level selection of its own is never part of another selection.
  const ownSelection = new Set(
    generation.selections.flatMap((item) =>
      item.target.kind === "component" ? [item.target.component] : [],
    ),
  );
  /** The host's modules of `kind` linked through `dependency`; `lead` is the selection's own. */
  const traced = (
    host: string,
    dependency: GenerationDependency | undefined,
    kind: StudioComponent["settings"]["kind"],
    lead?: StudioComponent,
  ) =>
    (studio?.components ?? []).filter(
      (component) =>
        component.host === host &&
        component.settings.kind === kind &&
        (component === lead || !ownSelection.has(component.id)) &&
        !!dependency &&
        studio?.componentConnections?.some(
          (link) =>
            link.from === component.id &&
            link.to.kind === "element" &&
            link.to.id === dependency.resource &&
            link.to.via === dependency.connection,
        ),
    );
  const dependencyOf = (
    selection: GenerationSelection,
    field: string,
  ): GenerationDependency | undefined =>
    generationReferences(selection.binding).resources.find((ref) => ref.field === field)
      ?.dependency;
  const normalized: NormalizedGenerationSelection[] = [];
  const localAdapterTreatments: NormalizedGeneration["localAdapterTreatments"] = [];
  generation.selections.forEach((selection, index) => {
    const base: Path = ["generation", "selections", index];
    const known = knownGenerationTemplate(selection.template);
    const implementation =
      known && installed.templates.find((entry) => sameContractRef(entry.ref, selection.template));
    if (!implementation)
      report(
        "NEEDS_TEMPLATE",
        [...base, "template"],
        "Exact selected template implementation is not installed; catalog presence grants no support.",
      );
    if (!known || known.definition.binding !== selection.binding.kind) return;
    const capability = generationCapabilities[selection.binding.kind];
    const host = generationHost(selection);
    const hostBinding = element(host);
    const role = ownership.roles.find((entry) => entry.element === host);
    const requiredRole =
      selection.binding.kind === "scheduled-task"
        ? hostBinding?.settings.kind === "worker"
          ? "worker"
          : "api"
        : capability.role;
    // A capability without a role (the module stub) needs none.
    if (requiredRole && !role)
      report(
        "CONFIG_REQUIRED",
        [...base, "target"],
        "Selected host requires an explicit logical owner and role.",
      );
    else if (requiredRole && role && role.kind !== requiredRole)
      report(
        "CONFIG_INVALID",
        [...base, "target"],
        `Template requires an explicit ${requiredRole} role.`,
      );
    if (
      hostBinding &&
      studioDefinitionStatus(hostBinding.definition, hostBinding.settings.kind) !== "known"
    )
      report(
        "NEEDS_TEMPLATE",
        [...elementPath(host).slice(0, -1), "definition"],
        "Selected host has an unresolved studio definition.",
      );
    if (hostBinding && !capability.hosts.some((kind) => kind === hostBinding.settings.kind))
      report(
        "CONFIG_INVALID",
        [...base, "target"],
        `Template requires host kind ${capability.hosts.join(" or ")}.`,
      );
    if (selection.target.kind === "component") {
      const component = studio?.components?.find(
        (entry) =>
          entry.id === (selection.target.kind === "component" ? selection.target.component : ""),
      );
      if (
        component &&
        !capability.componentTargets.some((kind) => kind === component.settings.kind)
      )
        report(
          "CONFIG_INVALID",
          [...base, "target", "component"],
          "Component kind does not implement this template responsibility.",
        );
    }
    const row: NormalizedGenerationSelection = {
      id: selection.id,
      target: structuredClone(selection.target),
      host,
      ...(role && {
        owner: role.owner,
        roleSourcePath: ["ownership", "roles", ownership.roles.indexOf(role)],
      }),
      template: structuredClone(selection.template),
      binding: structuredClone(selection.binding),
      sourcePath: base,
      inputs: {},
      resources: [],
      policies: Object.values(generationPolicies)
        .filter((policy) =>
          known.definition.policies.some((ref) => sameContractRef(ref, policy.ref)),
        )
        .map((policy) => structuredClone(policy)),
    };
    normalized.push(row);
    if (selection.binding.kind === "browser-session") {
      if (
        studio?.components?.some(
          (c) =>
            c.host === host &&
            [
              "auth-guard",
              "webhook-receiver",
              "favorites",
              "rate-limiter",
              "multipart-uploads",
            ].includes(c.settings.kind),
        )
      )
        report(
          "CONFIG_INVALID",
          [...base, "target"],
          "Browser session cannot share a Service with bearer Auth guard, webhook ingress or JWT-only Required-user templates. Forwarding requires a separate matching-Identity bearer-guard callee.",
        );
    }
    if (
      selection.binding.kind === "webhook-receiver" &&
      studio?.components?.some(
        (c) =>
          c.host === host && c.settings.kind === "auth-guard" && c.settings.signIn !== "optional",
      )
    )
      report(
        "CONFIG_INVALID",
        [...base, "target"],
        "Webhook ingress is incompatible with a Required user Auth guard; use a separate Service.",
      );
    if (
      ["browser-session", "scheduled-task", "webhook-receiver"].includes(selection.binding.kind) &&
      !generation.processes
    )
      report(
        "CONFIG_REQUIRED",
        ["generation", "processes"],
        "Scheduled tasks and webhook receivers require Runnable processes for their lifecycle.",
      );
    if (["module-stub", "scheduled-task", "webhook-receiver"].includes(selection.binding.kind)) {
      const target = selection.target;
      const component =
        target.kind === "component"
          ? studio?.components?.find((entry) => entry.id === target.component)
          : undefined;
      if (target.kind !== "component")
        report("CONFIG_INVALID", [...base, "target"], "A module stub must target a module.");
      if (component)
        row.module = stubModule(design, component, componentPath(component.id).slice(0, -1));
    }
    const consumerFor = (input: string, consumer: string) =>
      implementation?.consumers.find(
        (entry) =>
          entry.input === input &&
          entry.consumer === consumer &&
          entry.outputPaths.length > 0 &&
          entry.outputPaths.every(safeOutputPath),
      );
    for (const [input, consumer] of [
      ["binding", selection.binding.kind],
      ...row.policies.map((policy) => [`policy.${policy.ref.id}`, selection.binding.kind]),
    ]) {
      if (input && consumer && implementation && !consumerFor(input, consumer))
        report(
          "NEEDS_TEMPLATE",
          [...base, "template"],
          `Installed template has no actual output consumer for ${input}.`,
        );
    }
    for (const requirement of capability.resources) {
      const dependency = dependencyOf(selection, requirement.field);
      if (!dependency) continue; // Strict binding schema owns required fields.
      const resource = ownership.resources.find((entry) => entry.element === dependency.resource);
      const binding = element(dependency.resource);
      const path: Path = [...base, "binding", requirement.field];
      if (binding && studioDefinitionStatus(binding.definition, binding.settings.kind) !== "known")
        report(
          "NEEDS_TEMPLATE",
          [...elementPath(dependency.resource).slice(0, -1), "definition"],
          "Bound resource has an unresolved studio definition.",
        );
      if (requirement.access) {
        const grant = ownership.grants.find(
          (entry) => entry.role === host && entry.resource === dependency.resource,
        );
        const access = ownership.dependencies.find(
          (entry) => entry.connection === dependency.connection,
        );
        if (!resource)
          report("CONFIG_REQUIRED", path, "Selected store needs an explicit resource authority.");
        else if (resource.kind !== requirement.authority)
          report(
            "CONFIG_INVALID",
            path,
            `Store requires ${requirement.authority} authority semantics.`,
          );
        if (!grant || !access)
          report(
            "CONFIG_REQUIRED",
            path,
            `Selection requires explicit ${requirement.access} role grant and dependency access; reads never invent permission.`,
          );
        if (
          (grant && !accessAllows(grant.access, requirement.access)) ||
          (access && !accessAllows(access.access, requirement.access)) ||
          (grant && access && !accessAllows(grant.access, access.access))
        )
          report(
            "CONFIG_INVALID",
            path,
            `Declared grant/dependency must allow ${requirement.access}.`,
          );
        if (
          resource &&
          role &&
          role.owner !== resource.authority &&
          (requirement.access !== "read" || grant?.boundary !== "published-read")
        )
          report(
            "CONFIG_INVALID",
            path,
            "Foreign authority permits only an explicitly published read boundary.",
          );
        row.resources.push({
          field: requirement.field,
          element: dependency.resource,
          name:
            design.elements.find((entry) => entry.id === dependency.resource)?.name ??
            dependency.resource,
          connection: dependency.connection,
          sourcePath: path,
          permissionPaths: [
            ...(resource
              ? [["ownership", "resources", ownership.resources.indexOf(resource)]]
              : []),
            ...(grant ? [["ownership", "grants", ownership.grants.indexOf(grant)]] : []),
            ...(access
              ? [["ownership", "dependencies", ownership.dependencies.indexOf(access)]]
              : []),
          ],
          identity: generationLocalIdentity(dependency.resource),
          ...(resource && { authority: resource.authority }),
          access: requirement.access,
          ...(grant && {
            declaredAccess: grant.access,
            ...(grant.boundary && { boundary: grant.boundary }),
          }),
        });
      } else
        row.resources.push({
          field: requirement.field,
          element: dependency.resource,
          name:
            design.elements.find((entry) => entry.id === dependency.resource)?.name ??
            dependency.resource,
          connection: dependency.connection,
          sourcePath: path,
          permissionPaths: [],
          identity: generationLocalIdentity(dependency.resource),
          channel: requirement.channel,
        });
      const connectionIndex = design.connections.findIndex(
        (entry) => entry.id === dependency.connection,
      );
      const connection = design.connections[connectionIndex];
      if (connection) {
        // Fixed local adapter treatment is explicit; inherited HTTPS/mTLS intent is never honored
        // merely because an S3/OpenSearch client will eventually be emitted.
        const protocol =
          requirement.kind === "database"
            ? "SQL"
            : requirement.kind === "cache"
              ? "Redis"
              : requirement.kind === "queue"
                ? "Messaging"
                : "HTTP";
        for (const [field, supported] of [
          ["protocol", protocol],
          ["security", "Private network"],
          ["interaction", requirement.channel ? "Asynchronous" : "Request / response"],
        ] as const)
          if (connection.planned[field] !== supported)
            report(
              "NEEDS_TEMPLATE",
              ["connections", connectionIndex, "planned", field],
              `Local preset supports ${supported}; declared ${connection.planned[field]} remains unsupported and is preserved.`,
            );
        const connectionSettings = studio?.connections.find(
          (entry) => entry.connection === dependency.connection,
        )?.settings;
        for (const field of ["timeoutMs", "retry"] as const)
          if (connectionSettings?.[field] !== undefined)
            report(
              "NEEDS_TEMPLATE",
              [
                "architecture",
                "studio",
                "connections",
                studio?.connections.findIndex(
                  (entry) => entry.connection === dependency.connection,
                ) ?? -1,
                "settings",
                field,
              ],
              "Connection override has no selected implementation consumer.",
            );
      }
    }
    const consumedPaths = new Set<string>();
    const remember = (path: Path) => consumedPaths.add(JSON.stringify(path));
    // A module-level selection's lead is the module source of a field it fills itself (the
    // Lifecycle writer's state); its other fields read the parts their links trace.
    const lead =
      selection.target.kind === "component"
        ? studio?.components?.find(
            (entry) =>
              entry.id ===
              (selection.target.kind === "component" ? selection.target.component : ""),
          )
        : undefined;
    const moduleSources = (
      dependency: GenerationDependency | undefined,
      kind: StudioComponentKind,
    ) =>
      lead && traced(host, dependency, lead.settings.kind, lead).includes(lead)
        ? [lead]
        : traced(host, dependency, kind, lead);
    const readRule = (rule: GenerationSettingRule) => {
      const dependency = rule.field ? dependencyOf(selection, rule.field) : undefined;
      if (rule.field && !dependency) return;
      let values: { value: unknown; path: Path }[] = [];
      if (rule.source === "host")
        values = [
          {
            value: hostBinding?.settings[rule.setting as keyof typeof hostBinding.settings],
            path: [...elementPath(host), rule.setting],
          },
        ];
      if (rule.source === "resource" && dependency) {
        const target = element(dependency.resource)?.settings;
        values = [
          {
            value: target?.[rule.setting as keyof typeof target],
            path: [...elementPath(dependency.resource), rule.setting],
          },
        ];
      }
      // A component rule with no field reads the selection's own lead (the Auth guard's Sign-in).
      if (rule.source === "component" && rule.component && !rule.field)
        values =
          lead?.settings.kind === rule.component
            ? [
                {
                  value: lead.settings[rule.setting as keyof typeof lead.settings],
                  path: [...componentPath(lead.id), rule.setting],
                },
              ]
            : [];
      else if (rule.source === "component" && rule.component)
        values = moduleSources(dependency, rule.component).map((component) => ({
          value: component.settings[rule.setting as keyof typeof component.settings],
          path: [...componentPath(component.id), rule.setting],
        }));
      if (values.length > 1)
        report(
          "CONFIG_INVALID",
          base,
          `Ambiguous component source for ${rule.input}; bind one responsibility per connection.`,
        );
      const source = values[0];
      const rawValue = source?.value ?? rule.default;
      const value =
        typeof rawValue === "string" || typeof rawValue === "number" ? rawValue : undefined;
      if (value === undefined && !rule.required) return;
      const paths =
        source && (source.value !== undefined || rule.input === "webhook.signatureFormat")
          ? [source.path]
          : [];
      if (source) remember(source.path);
      if (rule.mirror)
        for (const component of traced(
          host,
          dependencyOf(selection, rule.mirror.field),
          rule.mirror.component,
          lead,
        )) {
          const mirrorValue =
            component.settings[rule.mirror.setting as keyof typeof component.settings];
          const mirrorPath = [...componentPath(component.id), rule.mirror.setting];
          remember(mirrorPath);
          if (mirrorValue !== undefined) {
            paths.push(mirrorPath);
            if (mirrorValue !== value)
              report(
                "CONFIG_INVALID",
                mirrorPath,
                `${rule.input} is authoritative at ${JSON.stringify(source?.path)}; duplicate declarations must agree.`,
              );
          }
        }
      const supported = value !== undefined && supports(rule.supported, value);
      const consumer = consumerFor(rule.input, rule.consumer);
      const decision: GenerationSettingDecision = {
        selection: selection.id,
        input: rule.input,
        sourcePaths: paths,
        origin:
          source?.value !== undefined
            ? "source"
            : rule.default !== undefined
              ? "descriptor-default"
              : "missing",
        ...(value !== undefined && { value }),
        supported: rule.supported,
        consumer: rule.consumer,
        outputPaths: [...(consumer?.outputPaths ?? [])],
        status:
          value === undefined
            ? "missing"
            : !supported
              ? "unsupported"
              : rule.userNeed
                ? "supported"
                : "fixed",
        ...(rule.userNeed && { userNeed: rule.userNeed }),
        // An unsupported saved value keeps its control: the control is how it is put right, and
        // the edit command still accepts only a supported value (V3-18).
        normalControl:
          !!rule.userNeed &&
          paths.length > 0 &&
          !!consumer &&
          runtimeInstalled &&
          value !== undefined &&
          !!hostBinding &&
          studioDefinitionStatus(hostBinding.definition, hostBinding.settings.kind) === "known",
      };
      settings.push(decision);
      if (value === undefined)
        report(
          "CONFIG_REQUIRED",
          source?.path ?? base,
          `Provide the authoritative ${rule.input} setting.`,
        );
      else if (!supported)
        report(
          "NEEDS_TEMPLATE",
          source?.path ?? base,
          `Unsupported ${rule.input}=${value}; supported values are ${JSON.stringify(rule.supported)}. Source is preserved.${selection.binding.kind === "rate-limiter" && rule.setting === "key" ? " A pure policy over verified subject facts is required. Address keys need an installed trusted-address capability; forwarding headers and unverified API keys are not trusted." : ""}`,
        );
      else {
        row.inputs[rule.input] = value;
        if (implementation && !consumer)
          report(
            "NEEDS_TEMPLATE",
            source?.path ?? base,
            `Installed template has no actual output consumer for ${rule.input}.`,
          );
      }
    };
    capability.settings.forEach(readRule);
    // Report every selected setting with no consumer, rather than copying an arbitrary intent
    // map into generated JSON. Adapters delegate their host settings to the selected mechanism; a
    // module stub and the guard's sign-in read none of them.
    const mechanism = ![
      "youtube-upload",
      "youtube-watch",
      "youtube-search",
      "module-stub",
      "verified-identity",
      "scheduled-task",
      "webhook-receiver",
    ].includes(selection.binding.kind);
    const audit = (value: object, path: Path, ignored: string[] = []) => {
      for (const key of Object.keys(value))
        if (
          key !== "kind" &&
          !ignored.includes(key) &&
          !consumedPaths.has(JSON.stringify([...path, key]))
        )
          report(
            "NEEDS_TEMPLATE",
            [...path, key],
            "Declared setting has no selected template consumer and remains unsupported.",
          );
    };
    if (mechanism && hostBinding) audit(hostBinding.settings, elementPath(host), ["frontDoor"]);
    for (const requirement of capability.resources) {
      const dependency = dependencyOf(selection, requirement.field);
      if (!dependency) continue;
      const target = element(dependency.resource);
      if (target) audit(target.settings, elementPath(dependency.resource));
      for (const kind of [
        "data-access",
        "event-publisher",
        "event-consumer",
        "cache-reader",
      ] as const)
        for (const component of traced(host, dependency, kind, lead)) {
          const ignored = kind === "cache-reader" ? ["pattern", "stampede"] : [];
          audit(component.settings, componentPath(component.id), ignored);
          if (kind === "cache-reader" && component.settings.kind === "cache-reader") {
            for (const [key, expected] of [
              ["pattern", "cache-aside"],
              ["stampede", "single-flight"],
            ] as const)
              if (component.settings[key] !== expected)
                report(
                  "NEEDS_TEMPLATE",
                  [...componentPath(component.id), key],
                  `Positive cache requires fixed ${expected}.`,
                );
          }
        }
    }
    // Resolve the same Identity used by browser sessions and bearer verification. A module-level multipart's guard leads its
    // own sign-in selection, which checks it; tile-level multipart (frozen v2) checks it here.
    const verifies =
      selection.binding.kind === "verified-identity" ||
      selection.binding.kind === "browser-session" ||
      (selection.binding.kind === "owned-multipart" &&
        !ownSelection.has(selection.binding.identity.guard));
    if (
      selection.binding.kind === "owned-multipart" ||
      selection.binding.kind === "browser-session" ||
      selection.binding.kind === "verified-identity"
    ) {
      const identity = selection.binding.identity;
      const guard = studio?.components?.find((entry) => entry.id === identity.guard);
      if (
        verifies &&
        selection.binding.kind === "owned-multipart" &&
        guard?.settings.kind === "auth-guard" &&
        guard.settings.credential !== "jwt"
      )
        report(
          "NEEDS_TEMPLATE",
          [...componentPath(guard.id), "credential"],
          "Local verified-identity adapter supports JWT only.",
        );
      const identityBinding = element(identity.element);
      const provider = providerFor(identity.element);
      if (verifies && runtimeInstalled && implementation) identityChoices.add(identity.element);
      if (
        ((guard?.settings.kind === "auth-guard" && guard.settings.credential === "jwt") ||
          guard?.settings.kind === "browser-session") &&
        identityBinding?.settings.kind === "identity" &&
        (provider === "oidc" || provider === "auth0")
      )
        row.identity = {
          element: identity.element,
          guard: guard.id,
          provider: provider === "auth0" ? "auth0" : "keycloak",
          credential: guard.settings.kind === "browser-session" ? "session" : "jwt",
          sourcePaths: [
            [...base, "binding", "identity"],
            [
              ...componentPath(guard.id),
              guard.settings.kind === "browser-session" ? "kind" : "credential",
            ],
            identityBinding.settings.provider === undefined
              ? elementPath(identity.element)
              : [...elementPath(identity.element), "provider"],
          ],
        };
      if (verifies && identityBinding?.settings.kind === "identity") {
        if (provider !== "oidc" && provider !== "auth0")
          report(
            "NEEDS_TEMPLATE",
            [...elementPath(identity.element), "provider"],
            "Select Keycloak or Auth0 for this Identity.",
          );
        if (identityBinding.settings.execution !== "docker")
          report(
            "NEEDS_TEMPLATE",
            [...elementPath(identity.element), "execution"],
            "Identity requires the Studio Docker setting; the Auth0 provider itself runs in a hosted tenant.",
          );
        if (provider === "auth0" && selection.target.kind === "element")
          report(
            "NEEDS_TEMPLATE",
            [...elementPath(identity.element), "provider"],
            "Auth0 requires the module-authored sign-in template; this tile-level recipe uses Keycloak.",
          );
        const identityRole = ownership.roles.find((entry) => entry.element === identity.element);
        if (!identityRole)
          report(
            "CONFIG_REQUIRED",
            [...base, "binding", "identity"],
            "Identity requires an explicit vendor API role and authority.",
          );
        else if (identityRole.kind !== "api")
          report(
            "CONFIG_INVALID",
            [...base, "binding", "identity"],
            "Identity vendor requires an API role.",
          );
        if (studioDefinitionStatus(identityBinding.definition, "identity") !== "known")
          report(
            "NEEDS_TEMPLATE",
            [...elementPath(identity.element).slice(0, -1), "definition"],
            "Identity vendor has an unresolved studio definition.",
          );
        for (const key of Object.keys(identityBinding.settings)) {
          if (["kind", "execution", "provider", "language"].includes(key)) continue;
          const value = identityBinding.settings[key as keyof typeof identityBinding.settings];
          const fixed =
            key === "frontDoor"
              ? "none"
              : key === "exposure"
                ? "public"
                : key === "minReplicas" || key === "maxReplicas"
                  ? 1
                  : undefined;
          if (fixed === undefined || value !== fixed)
            report(
              "NEEDS_TEMPLATE",
              [...elementPath(identity.element), key],
              "Only public exposure and the Identity provider's own replica policy are supported.",
            );
        }
        // One note per Identity: every guard that verifies it shares the same Keycloak vendor.
        const sourcePath = [...elementPath(identity.element), "language"];
        if (
          !localAdapterTreatments.some(
            (entry) => JSON.stringify(entry.sourcePath) === JSON.stringify(sourcePath),
          )
        )
          localAdapterTreatments.push({
            sourcePath,
            declared: identityBinding.settings.language,
            actual: provider === "auth0" ? "auth0" : "keycloak",
            classification: "unsupported-intent",
            reason:
              provider === "auth0"
                ? "Hosted Auth0 supplies the Identity protocol. Service-language metadata does not configure the hosted provider."
                : "Fixed local OIDC vendor substitution. Source requires service-language metadata; neither TypeScript nor Go Identity implementation is provided or claimed.",
          });
      }
    }
    if (selection.binding.kind === "positive-cache-read") {
      const cache = ownership.resources.find(
        (entry) =>
          entry.element ===
          (selection.binding.kind === "positive-cache-read"
            ? selection.binding.cache.resource
            : ""),
      );
      if (cache?.kind === "projection" && cache.source !== selection.binding.source.resource)
        report(
          "CONFIG_INVALID",
          [...base, "binding", "cache"],
          "Cache projection must reference this reader's selected authoritative source.",
        );
    }
    if (selection.binding.kind === "youtube-upload") {
      const binding = selection.binding;
      const lifecycle = generation.selections.find((entry) => entry.id === binding.lifecycle);
      if (lifecycle?.binding.kind === "asset-lifecycle" && !lifecycle.binding.publication)
        report(
          "CONFIG_REQUIRED",
          [...base, "binding", "lifecycle"],
          "YouTube lifecycle requires committed publication output.",
        );
    }
  });
  // A raw/imported selection must obey the same physical store requirement as module authoring.
  for (const reader of normalized) {
    if (reader.binding.kind !== "positive-cache-read") continue;
    const cache = reader.binding.cache.resource;
    const limiter = normalized.find(
      (item) => item.binding.kind === "rate-limiter" && item.binding.cache.resource === cache,
    );
    if (limiter)
      report(
        "CONFIG_INVALID",
        [...reader.sourcePath, "binding", "cache"],
        `Cache reader ${reader.id} and Rate limiter ${limiter.id} cannot share ${cache}: cache reads require LRU eviction; admission requires no eviction. Connect separate caches.`,
      );
  }
  for (const selection of normalized)
    for (const slot of selection.module?.slots ?? [])
      for (const link of slot.connections) {
        const target = link.target;
        if (target.kind !== "element") continue;
        const index =
          studio?.connections.findIndex((item) => item.connection === target.connection) ?? -1;
        const connection = studio?.connections[index];
        for (const field of ["timeoutMs", "retry"] as const)
          if (connection?.settings[field] !== undefined)
            report(
              "NEEDS_TEMPLATE",
              ["architecture", "studio", "connections", index, "settings", field],
              `Module ${selection.module?.component} link ${link.link} has no installed consumer for ${field}; generated adapters own request budgets and safe recovery.`,
            );
      }
  for (const [index, link] of (studio?.componentConnections ?? []).entries()) {
    const source = studio?.components?.find((component) => component.id === link.from);
    if (
      source?.settings.kind === "data-access" &&
      ["admission", "read"].includes(moduleLinkSlot(design, link)?.id ?? "") &&
      !normalized.some(
        (selection) =>
          selection.binding.kind === "module-stub" &&
          selection.target.kind === "component" &&
          selection.target.component === source.id,
      )
    )
      report(
        "CONFIG_INVALID",
        ["architecture", "studio", "componentConnections", index],
        `Module ${source.id} has no standalone product operation for ${moduleLinkSlot(design, link)?.id}; template parts receive no callable handle. Connect from Custom or a standalone Data access instead.`,
      );
  }
  // Finish diagnostic checks even when an earlier setting is invalid. A repair must not mistake
  // newly revealed existing requirements for new incompatibility. Invalid models are withheld
  // from renderers at the return boundary below.
  const processes = generation.processes
    ? normalizedProcesses(design, normalized, settings)
    : undefined;
  for (const component of studio?.components ?? []) {
    const kind = component.settings.kind;
    if (kind !== "event-consumer" && kind !== "scheduled-task") continue;
    const rules = generationRetentionSettings[kind];
    const values =
      component.settings.kind === "event-consumer"
        ? [component.settings.replayDays, component.settings.receiptDays]
        : [component.settings.keepDailyTotalsMonths];
    const selected = normalized.find((item) => item.module?.component === component.id);
    const process = processes?.find((item) => item.tile === component.host);
    const stub = process?.stubs.find((item) => item.module === component.id);
    const template =
      selected && installed.templates.find((item) => sameContractRef(item.ref, selected.template));
    const ownedState = selected?.module?.slots.find((slot) => slot.id === "state")?.connections[0]
      ?.target;
    const resource = ownedState?.kind === "element" ? ownedState.element : undefined;
    const stateStore = stub?.stores?.find((store) => store.element === resource);
    const grant = ownership.grants.find(
      (item) => item.role === component.host && item.resource === resource,
    );
    const access =
      ownedState?.kind === "element"
        ? ownership.dependencies.find((item) => item.connection === ownedState.connection)
        : undefined;
    const usable =
      stateStore?.kind === "database" &&
      ["unspecified", "postgresql"].includes(stateStore.engine ?? "unspecified") &&
      ["unspecified", "self-hosted"].includes(stateStore.provider) &&
      stateStore.access !== "read" &&
      stateStore.boundary !== "published-read" &&
      grant &&
      access &&
      accessAllows(grant.access, "read-write") &&
      accessAllows(access.access, "read-write") &&
      (kind === "event-consumer"
        ? selected?.binding.kind === "module-stub" && stub?.role === "loop"
        : selected?.binding.kind === "scheduled-task" &&
          stub?.role === "scheduled-task" &&
          grant.product?.tables.some((table) => table.operations.includes("DELETE")));
    const configured = values.some((value) => value !== undefined);
    const effective =
      kind === "event-consumer"
        ? [values[0] ?? receiptDayDefaults.replayDays, values[1] ?? receiptDayDefaults.receiptDays]
        : values;
    const path = componentPath(component.id);
    for (const [index, rule] of rules.entries()) {
      const source = [...path, rule.setting];
      const consumer = template?.consumers.find(
        (item) =>
          item.input === rule.input &&
          item.consumer === rule.consumer &&
          item.outputPaths.length > 0 &&
          item.outputPaths.every(safeOutputPath),
      );
      if (!usable || !selected) {
        if (values[index] !== undefined)
          report(
            "CONFIG_INVALID",
            source,
            kind === "event-consumer"
              ? "Receipt retention requires a standalone Event consumer connected to a channel and writable owned PostgreSQL state."
              : "Daily-total retention requires a runnable Scheduled task with writable owned PostgreSQL state and a declared product DELETE grant.",
          );
        continue;
      }
      if (!runtimeInstalled || !installed.processes || !consumer) {
        if (template && values[index] !== undefined)
          report(
            "NEEDS_TEMPLATE",
            [...selected.sourcePath, "template"],
            "The installed template does not consume this retention setting.",
          );
        continue;
      }
      const value = configured ? effective[index] : undefined;
      if (value !== undefined) selected.inputs[rule.input] = value;
      settings.push({
        selection: selected.id,
        input: rule.input,
        sourcePaths: [source],
        origin:
          values[index] !== undefined
            ? "source"
            : value !== undefined
              ? "descriptor-default"
              : "missing",
        ...(value !== undefined && { value }),
        supported: rule.supported,
        consumer: rule.consumer,
        outputPaths: [...consumer.outputPaths],
        status: "supported",
        userNeed: rule.userNeed,
        canClear: true,
        normalControl: true,
      });
    }
  }
  const model: NormalizedGeneration = {
    version: 1,
    extensionApi: structuredClone(generationExtensionApi),
    capabilities: [],
    productState: ownership.resources
      .filter(
        (resource) =>
          studio?.elements.some(
            (item) => item.element === resource.element && item.settings.kind === "database",
          ) &&
          ((resource.kind === "source" && resource.productNamespace) ||
            ownership.grants.some((grant) => grant.resource === resource.element && grant.product)),
      )
      .map((resource) => ({
        resource: resource.element,
        owner: resource.authority,
        ...(resource.kind === "source" && resource.productNamespace === "owner"
          ? { schema: `p_${generationLocalIdentity(resource.authority).sql}` }
          : {}),
        access: ownership.grants.flatMap((grant, index) =>
          grant.resource === resource.element && grant.product
            ? [
                {
                  host: grant.role,
                  product: structuredClone(grant.product),
                  sourcePath: ["ownership", "grants", index],
                },
              ]
            : [],
        ),
      })),
    runtime: structuredClone(generation.runtime),
    ...(generation.preset && { preset: structuredClone(generation.preset) }),
    selections: normalized,
    localAdapterTreatments,
    ...(processes && { processes }),
  };
  if (processes)
    settings.push(
      ...processSettings(design, processes, settings, runtimeInstalled && !!installed.processes),
      ...stubQueueSettings(
        design,
        processes,
        normalized,
        runtimeInstalled && !!installed.processes,
      ),
    );
  if (model?.processes) {
    for (const selection of normalized) {
      if (
        selection.binding.kind === "positive-cache-read" &&
        selection.inputs["reader.transport"] !== "in-process" &&
        model.processes.some(
          (process) => process.tile === selection.host && process.exposure === "internal",
        )
      )
        report(
          "NEEDS_TEMPLATE",
          selection.sourcePath,
          "HTTP Cache reader exposure on an internal service has no workload-authenticated template adapter; select in-process and call it through an authenticated route module.",
        );
    }
    // A workload selector provisions the finite local client-credentials contract without an
    // Auth guard or browser. Saved source is readable; runnable generation reports missing setup.
    for (const process of model.processes) {
      const links = (studio?.componentConnections ?? []).flatMap((link, index) => {
        const module = studio?.components?.find((module) => module.id === link.from);
        return module?.host === process.tile &&
          link.slot === "workload" &&
          link.to.kind === "element"
          ? [
              {
                target: { kind: "element" as const, element: link.to.id },
                sourcePath: ["architecture", "studio", "componentConnections", index],
              },
            ]
          : [];
      });
      const issuers = [
        ...new Set(
          links.flatMap((link) => (link.target.kind === "element" ? [link.target.element] : [])),
        ),
      ];
      if (issuers.length > 1)
        report(
          "CONFIG_INVALID",
          process.sourcePath,
          "A process must select one Workload identity issuer; disconnect the conflicting workload links.",
        );
      const issuer = issuers[0];
      if (!issuer) continue;
      const selected = element(issuer);
      const provider = providerFor(issuer);
      if (runtimeInstalled && installed.processes) identityChoices.add(issuer);
      if (
        selected?.settings.kind !== "identity" ||
        (provider !== "oidc" && provider !== "auth0") ||
        selected.settings.execution !== "docker"
      ) {
        report(
          "NEEDS_TEMPLATE",
          [
            ...elementPath(issuer),
            selected?.settings.kind === "identity" && selected.settings.execution !== "docker"
              ? "execution"
              : "provider",
          ],
          "Workload identity requires an Identity with Keycloak or Auth0 and the Studio Docker setting.",
        );
        continue;
      }
      process.workload = {
        identity: issuer,
        ...(provider === "auth0" && { provider: "auth0" as const }),
        client: `jeeves-workload-${process.tile}`,
        audience: `jeeves-service-${process.tile}`,
        sourcePaths: [
          ...links.map((link) => link.sourcePath),
          ...(provider === "auth0" ? [[...elementPath(issuer), "provider"]] : []),
        ],
      };
    }
    for (const process of model.processes) {
      const calls = normalized
        .filter((s) => s.host === process.tile)
        .flatMap((s) =>
          (s.module?.slots ?? []).flatMap((slot) =>
            slot.connections.flatMap((link) => {
              const target = link.target;
              if (
                target.kind !== "element" ||
                studioComponentTargetKind(target.tile) !== "application"
              )
                return [];
              const destination = model.processes?.find((p) => p.tile === target.element);
              const operations =
                destination?.stubs
                  .filter((stub) => stub.role === "route")
                  .map((stub) => stub.module) ?? [];
              if (
                !process.workload ||
                !destination?.workload ||
                process.workload.identity !== destination.workload.identity
              )
                report(
                  "CONFIG_REQUIRED",
                  link.sourcePath,
                  `Authenticated service call ${process.tile} → ${target.element} requires both processes to connect a module workload slot to the same installed Identity; Private network does not replace workload identity.`,
                );
              if (destination?.shape !== "http" || !operations.length)
                report(
                  "NEEDS_TEMPLATE",
                  link.sourcePath,
                  `Service call ${target.element} requires an HTTP process with a route stub; no installed cross-process adapter exists for its other operations.`,
                );
              const sourceSession = normalized.find(
                (entry) => entry.host === process.tile && entry.binding.kind === "browser-session",
              );
              const targetSession = normalized.find(
                (entry) =>
                  entry.host === target.element && entry.binding.kind === "browser-session",
              );
              const userGuard = normalized.find(
                (s) => s.host === target.element && s.binding.kind === "verified-identity",
              );
              const sourceGuard = normalized.find(
                (s) => s.host === process.tile && s.binding.kind === "verified-identity",
              );
              const sessionRefusal = sessionForwardingRefusal(
                sourceSession?.identity?.element,
                userGuard?.identity?.element,
                !!targetSession,
              );
              if (sessionRefusal) report("NEEDS_TEMPLATE", link.sourcePath, sessionRefusal);
              const callerRole = process.stubs.find(
                (stub) => stub.module === s.module?.component,
              )?.role;
              if (sourceSession && callerRole && !["route", "library"].includes(callerRole))
                report(
                  "NEEDS_TEMPLATE",
                  link.sourcePath,
                  "Browser session forwarding requires an authorized request scope; background work cannot retain user authority.",
                );
              if (
                userGuard &&
                userGuard.inputs["guard.signIn"] !== "optional" &&
                (!sourceGuard || sourceGuard.identity?.element !== userGuard.identity?.element) &&
                (!sourceSession || sourceSession.identity?.element !== userGuard.identity?.element)
              )
                report(
                  "CONFIG_REQUIRED",
                  link.sourcePath,
                  `Service call ${target.element} requires an end-user credential as well as workload identity; connect a matching caller Auth guard or Browser session and callee Auth guard to verify and privately forward the user identity.`,
                );
              if (destination)
                destination.workloadCallers = [
                  ...new Set([...(destination.workloadCallers ?? []), process.tile]),
                ].sort();
              return [
                {
                  module: s.module?.component ?? s.id,
                  target: target.element,
                  operations,
                  forwardUser:
                    !!userGuard &&
                    !!sourceGuard &&
                    sourceGuard.identity?.element === userGuard.identity?.element,
                  ...(sourceSession &&
                  userGuard &&
                  sourceSession.identity?.element === userGuard.identity?.element
                    ? { sessionUser: true as const }
                    : {}),
                  sourcePath: link.sourcePath,
                },
              ];
            }),
          ),
        );
      if (calls.length) process.serviceCalls = calls;
      if (new Set(calls.map((call) => call.target)).size > 16)
        report(
          "NEEDS_TEMPLATE",
          process.sourcePath,
          "A workload supports at most 16 declared service audiences per process; reduce the service targets.",
        );
    }
    for (const process of model.processes) {
      const access = model.productState.flatMap((state) =>
        state.access
          .filter((entry) => entry.host === process.tile)
          .map((entry) => ({
            resource: state.resource,
            owner: state.owner,
            schema: state.schema,
            product: entry.product,
          })),
      );
      if (access.length) process.productAccess = access;
    }
    for (const selection of normalized) {
      if (
        selection.binding.kind === "positive-cache-read" &&
        selection.target.kind === "component"
      ) {
        const contract = cacheReaderCallableContracts[0];
        const implementation = installed.callables?.find(
          (item) =>
            item.contract.id === contract.id && !callableContractRefusal(contract, item.contract),
        );
        if (!implementation)
          report(
            "NEEDS_TEMPLATE",
            [...selection.sourcePath, "template"],
            `Required callable ${contract.id}@1 is not installed.`,
          );
        const role = ownership.roles.find((item) => item.element === selection.host);
        if (implementation && role)
          model.capabilities.push({
            id: `${selection.target.component}.${contract.id}`,
            contract: structuredClone(contract),
            selection: selection.id,
            module: selection.target.component,
            process: selection.host,
            owner: role.owner,
            role: role.kind,
            sourcePath: structuredClone(selection.sourcePath),
            roleSourcePath: ["ownership", "roles", ownership.roles.indexOf(role)],
            transport:
              selection.inputs["reader.transport"] === "in-process" ? "in-process" : "http",
            dependencies: [],
            access: selection.resources.map((r) => ({
              resource: r.element,
              name: r.field === "source" ? "cache-reader.public-source" : "cache-reader.entries",
              use: r.field === "source" ? ("read" as const) : ("write" as const),
              sourcePath: r.sourcePath,
            })),
            caller: { kind: "public" },
            lifecycle: { process: selection.host, mechanism: "src/runtime/process.ts" },
            extensionApiVersion: generationExtensionApi.version,
          });
      }
      if (
        !["favorites", "rate-limiter"].includes(selection.binding.kind) ||
        selection.target.kind !== "component"
      )
        continue;
      if (selection.binding.kind !== "favorites" && selection.binding.kind !== "rate-limiter")
        continue;
      const binding = selection.binding;
      const identity = normalized.find(
        (item) =>
          item.binding.kind === "verified-identity" &&
          item.host === selection.host &&
          item.inputs["guard.signIn"] === "required" &&
          item.target.kind === "component" &&
          item.target.component === binding.identity.guard,
      );
      for (const contract of selection.binding.kind === "rate-limiter"
        ? rateLimiterCallableContracts
        : generationCallableContracts) {
        const implementation = installed.callables?.find(
          (item) =>
            item.contract.id === contract.id && !callableContractRefusal(contract, item.contract),
        );
        if (!implementation)
          report(
            "NEEDS_TEMPLATE",
            [...selection.sourcePath, "template"],
            `Required callable ${contract.id}@${contract.version} is not installed for module ${selection.target.component}.`,
          );
        if (!identity)
          report(
            "CONFIG_REQUIRED",
            [...selection.sourcePath, "binding", "identity"],
            `Callable ${contract.id} requires a verified-identity selection for guard ${binding.identity.guard}.`,
          );
        const role = ownership.roles.find((item) => item.element === selection.host);
        const state = selection.resources.find(
          (item) => item.field === (binding.kind === "rate-limiter" ? "cache" : "state"),
        );
        if (!implementation || !identity || !role || !state) continue;
        model.capabilities.push({
          id: `${selection.target.component}.${contract.id}`,
          contract: structuredClone(contract),
          selection: selection.id,
          module: selection.target.component,
          process: selection.host,
          owner: role.owner,
          role: role.kind,
          sourcePath: structuredClone(selection.sourcePath),
          roleSourcePath: ["ownership", "roles", ownership.roles.indexOf(role)],
          transport: binding.kind === "rate-limiter" ? "in-process" : "http",
          dependencies: [identity.id],
          access: [
            {
              resource: state.element,
              name: binding.kind === "rate-limiter" ? "rate-limiter.admission" : "favorites.items",
              use:
                binding.kind === "rate-limiter"
                  ? "write"
                  : contract.effect === "read"
                    ? "read"
                    : "write",
              sourcePath: state.sourcePath,
            },
          ],
          caller: {
            kind: "verified-principal",
            identity: binding.identity.element,
            guard: binding.identity.guard,
            sourcePath: [...selection.sourcePath, "binding", "identity"],
          },
          lifecycle: { process: selection.host, mechanism: "src/runtime/process.ts" },
          extensionApiVersion: generationExtensionApi.version,
        });
      }
    }
    for (const selection of normalized)
      for (const slot of selection.module?.slots ?? []) {
        if (!slot.callables) continue;
        for (const connection of slot.connections)
          for (const required of slot.callables) {
            const target = connection.target;
            const actual = model.capabilities.find(
              (capability) =>
                target.kind === "component" &&
                capability.module === target.component &&
                capability.contract.id === required.id,
            );
            const installedContract = installed.callables?.find(
              (item) => item.contract.id === required.id,
            )?.contract;
            const reason =
              installedContract && callableContractRefusal(required, installedContract);
            if (reason || !actual)
              report(
                "NEEDS_TEMPLATE",
                connection.sourcePath,
                reason ||
                  `No installed in-process adapter for ${required.id}@${required.version}; complete its callee and enable Runnable processes.`,
              );
          }
      }
    model.capabilities.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const delivery = normalizedDelivery(design);
    if (delivery.length) model.delivery = delivery;
  }
  for (const id of identityChoices) {
    if (keycloakOnlyIdentities.has(id)) continue;
    const binding = element(id);
    if (binding?.settings.kind !== "identity") continue;
    const value = binding.settings.provider ?? "oidc";
    settings.push({
      input: "identity.provider",
      sourcePaths: [[...elementPath(id), "provider"]],
      origin: binding.settings.provider === undefined ? "descriptor-default" : "source",
      value,
      supported: { values: ["oidc", "auth0"] },
      consumer: "identity.provider",
      outputPaths: ["compose.yaml", "deploy/README.md", "deploy/contract.json"],
      status: value === "oidc" || value === "auth0" ? "supported" : "unsupported",
      userNeed: "Choose a sign-in and service-credential issuer.",
      normalControl: studioDefinitionStatus(binding.definition, "identity") === "known",
    });
  }
  const validModel = findings.some(isStructural) ? undefined : model;
  // A refused model hides every control, except one whose own saved value a finding names (out of
  // range, unsupported, or disagreeing with its mirror): that control is the way to fix it, by
  // mouse and by chat (V3-18). Everything else waits until the model resolves.
  if (!validModel) {
    const named = new Set(
      findings.flatMap((item) => (item.target.path ? [JSON.stringify(item.target.path)] : [])),
    );
    for (const decision of settings)
      decision.normalControl =
        decision.normalControl &&
        decision.sourcePaths.some((path) => named.has(JSON.stringify(path)));
  }
  return freezeRecord({
    model: validModel,
    findings,
    settings,
    complete: !!validModel && findings.length === 0 && normalized.length > 0,
  });
}

/**
 * The tile settings each process consumes itself (v3 contract, section 4): where no template on
 * the tile consumes Request timeout and Concurrency limit (an HTTP process) or Concurrency (a
 * Worker's), the process does, so they are the tile's normal controls. Unsaved, each shows what
 * the process runs; a Video HLS worker's fixed 1 has its template's decision and stays hidden.
 */
function processSettings(
  design: DesignDocument,
  processes: readonly NormalizedProcess[],
  decisions: readonly GenerationSettingDecision[],
  installed: boolean,
): GenerationSettingDecision[] {
  const studio = design.architecture?.studio;
  return processes.flatMap((process) => {
    const binding = studio?.elements.find((entry) => entry.element === process.tile);
    const current = { ...process.http, ...process.worker };
    const hosted = new Set([...process.templates, ...process.stubs].map((item) => item.selection));
    const frontDoor: GenerationSettingDecision[] =
      process.shape === "http" && process.exposure === "public"
        ? [
            {
              process: process.tile,
              input: "process.frontDoor",
              sourcePaths: [[...process.sourcePath, "settings", "frontDoor"]],
              origin:
                binding &&
                "frontDoor" in binding.settings &&
                binding.settings.frontDoor !== undefined
                  ? "source"
                  : "descriptor-default",
              value: process.frontDoor ?? "none",
              supported: { values: ["required", "none"] },
              consumer: "tile-process.frontDoor",
              outputPaths: [`src/processes/${process.tile}.ts`],
              status: "supported",
              userNeed: "Require requests to pass through the front door.",
              normalControl:
                installed &&
                !!binding &&
                "exposure" in binding.settings &&
                binding.settings.exposure === "public" &&
                studioDefinitionStatus(binding.definition, binding.settings.kind) === "known",
            },
          ]
        : [];
    return [
      ...frontDoor,
      ...generationProcessSettings[process.shape === "http" ? "http" : "worker"].flatMap(
        (rule): GenerationSettingDecision[] => {
          const value = current[rule.setting as keyof typeof current];
          const scheduledOnly =
            process.stubs.some((stub) => stub.role === "scheduled-task") &&
            !process.stubs.some((stub) => stub.role === "loop") &&
            process.templates.length === 0;
          if (
            (rule.setting === "concurrency" && scheduledOnly) ||
            !value ||
            value.origin === "template" ||
            !generationProcessSettingKinds[rule.setting]?.includes(process.kind) ||
            decisions.some(
              (item) =>
                item.input === `host.${rule.setting}` &&
                item.selection !== undefined &&
                hosted.has(item.selection),
            )
          )
            return [];
          return [
            {
              process: process.tile,
              input: `process.${rule.setting}`,
              sourcePaths: [[...process.sourcePath, "settings", rule.setting]],
              origin: value.origin === "tile" ? "source" : "descriptor-default",
              value: value.value,
              supported: rule.supported,
              consumer: `tile-process.${rule.setting}`,
              outputPaths: [`src/processes/${process.tile}.ts`],
              status: supports(rule.supported, value.value) ? "supported" : "unsupported",
              userNeed: rule.userNeed,
              normalControl:
                installed &&
                !!binding &&
                studioDefinitionStatus(binding.definition, binding.settings.kind) === "known",
            },
          ];
        },
      ),
    ];
  });
}

/** The Queue tiles a template's selection publishes to or consumes, by element ID: their provider
 * is the template's, fixed, so a stub's link to one is provisioned as the template's is. */
export function generationTemplateQueues(
  selections: readonly NormalizedGenerationSelection[],
): Set<string> {
  return new Set(
    selections.flatMap((selection) =>
      selection.binding.kind === "module-stub"
        ? []
        : selection.resources.flatMap((resource) => (resource.channel ? [resource.element] : [])),
    ),
  );
}

/**
 * A Queue tile's Provider (QG07): with Runnable processes on, a queue whose every user is a stub
 * is provisioned by its stubs' processes, so Provider is the queue's normal control, with the
 * values its processes run (`generationStubQueueProvider`): unspecified or self-hosted (RabbitMQ)
 * or google-cloud (a Pub/Sub topic). A queue a template uses has no such control.
 */
function stubQueueSettings(
  design: DesignDocument,
  processes: readonly NormalizedProcess[],
  selections: readonly NormalizedGenerationSelection[],
  installed: boolean,
): GenerationSettingDecision[] {
  const studio = design.architecture?.studio;
  const templated = generationTemplateQueues(selections);
  const users = new Map<string, Set<string>>();
  for (const process of processes)
    for (const stub of process.stubs)
      for (const queue of [
        ...(stub.consumes ?? []),
        ...(stub.stores ?? []).filter((store) => store.kind === "queue"),
      ]) {
        const tiles = users.get(queue.element) ?? new Set<string>();
        tiles.add(process.tile);
        users.set(queue.element, tiles);
      }
  return [...users]
    .filter(([queue]) => !templated.has(queue))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap(([queue, tiles]): GenerationSettingDecision[] => {
      const index = studio?.elements.findIndex((entry) => entry.element === queue) ?? -1;
      const binding = studio?.elements[index];
      if (binding?.settings.kind !== "queue") return [];
      const value = binding.settings.provider;
      return [
        {
          input: "queue.provider",
          sourcePaths: [["architecture", "studio", "elements", index, "settings", "provider"]],
          origin: "source",
          value,
          supported: generationStubQueueProvider.supported,
          consumer: "stub-channel.provider",
          outputPaths: [
            "compose.yaml",
            "infra/local.json",
            "src/runtime/module-clients.ts",
            ...[...tiles].sort().map((tile) => `src/processes/${tile}.ts`),
          ],
          status: supports(generationStubQueueProvider.supported, value)
            ? "supported"
            : "unsupported",
          userNeed: generationStubQueueProvider.userNeed,
          normalControl:
            installed && studioDefinitionStatus(binding.definition, "queue") === "known",
        },
      ];
    });
}

/** Every CDN tile and the object storage it fronts: its links to object storage, then its saved
 * origin when that is object storage it doesn't link to (V3-08). */
function normalizedDelivery(design: DesignDocument): NormalizedDelivery[] {
  const studio = design.architecture?.studio;
  const elements = studio?.elements ?? [];
  const name = (id: string) => design.elements.find((entry) => entry.id === id)?.name ?? id;
  const bucket = (id: string) => {
    const settings = elements.find((entry) => entry.element === id)?.settings;
    return settings?.kind === "object-store" ? settings : undefined;
  };
  const rows: NormalizedDelivery[] = [];
  elements.forEach((binding, index) => {
    const settings = binding.settings;
    if (settings.kind !== "cdn") return;
    const cdn = binding.element;
    const origins: NormalizedDelivery["origins"] = [];
    const add = (element: string, sourcePath: Path) => {
      const target = bucket(element);
      if (!target || origins.some((item) => item.element === element)) return;
      origins.push({
        element,
        name: name(element),
        objects: target.access,
        provider: target.provider,
        sourcePath,
      });
    };
    design.connections.forEach((connection, at) => {
      if (connection.from.element === cdn) add(connection.to.element, ["connections", at]);
    });
    if (settings.origin)
      add(settings.origin, ["architecture", "studio", "elements", index, "settings", "origin"]);
    origins.sort((a, b) => (a.element < b.element ? -1 : a.element > b.element ? 1 : 0));
    rows.push({
      cdn,
      name: name(cdn),
      sourcePath: ["architecture", "studio", "elements", index],
      origins,
    });
  });
  return rows.sort((a, b) => (a.cdn < b.cdn ? -1 : a.cdn > b.cdn ? 1 : 0));
}

/**
 * A store or published channel a stub links to (tile process contract, section 6), with the
 * link's access and the tile's saved provider. A consumed queue is the stub's loop instead
 * (`consumes`); identity, CDN, external API and application tiles are never provisioned.
 */
function stubStore(
  design: DesignDocument,
  host: string,
  use: StudioModuleSlot["use"],
  target: StubTarget,
  link: string,
  sourcePath: Path,
): NormalizedStubStore | undefined {
  if (target.kind !== "element" || target.channel === "consume") return undefined;
  const settings = design.architecture?.studio?.elements.find(
    (entry) => entry.element === target.element,
  )?.settings;
  if (
    settings?.kind !== "database" &&
    settings?.kind !== "cache" &&
    settings?.kind !== "queue" &&
    settings?.kind !== "object-store" &&
    settings?.kind !== "search"
  )
    return undefined;
  const base = {
    element: target.element,
    name: target.name,
    provider: settings.provider,
    link,
    sourcePath: structuredClone(sourcePath),
  };
  if (settings.kind === "queue")
    return { ...base, kind: "queue", access: "publish", mode: settings.mode };
  if (settings.kind === "cache")
    return { ...base, kind: "cache", access: storeAccess(use, target), engine: settings.engine };
  // MA05's ownership, only read: another owner's database, bucket or index is read only.
  const ownership = designOwnership(design);
  const authority = ownership.resources.find((entry) => entry.element === target.element);
  const owner = ownership.roles.find((entry) => entry.element === host)?.owner;
  const foreign = !!authority && authority.authority !== owner;
  const grant = ownership.grants.find(
    (entry) => entry.role === host && entry.resource === target.element,
  );
  const access = foreign
    ? ("read" as const)
    : grant?.product
      ? grant.access
      : storeAccess(use, target);
  const narrowed = {
    ...base,
    access,
    ...(foreign && { boundary: "published-read" as const }),
  };
  return settings.kind === "object-store"
    ? { ...narrowed, kind: "object-store", objects: settings.access }
    : { ...narrowed, kind: settings.kind, engine: settings.engine };
}
const storeAccess = (
  use: StudioModuleSlot["use"],
  target: StubTarget,
): "read" | "write" | "read-write" => {
  const access = stubLinkUse(use, target);
  return access === "write" || access === "read-write" ? access : "read";
};

/**
 * Every application tile's process, sorted by ID (tile process contract, sections 2 and 4),
 * including tiles with no modules. An HTTP limit comes from a template on the tile that consumes
 * it, else it is the fixed initial value.
 */
function normalizedProcesses(
  design: DesignDocument,
  selections: readonly NormalizedGenerationSelection[],
  settings: readonly GenerationSettingDecision[],
): NormalizedProcess[] {
  const studio = design.architecture?.studio;
  const entries = new Set((studio?.entries ?? []).map((entry) => entry.element));
  const rows: NormalizedProcess[] = [];
  (studio?.elements ?? []).forEach((binding, index) => {
    const kind = binding.settings.kind;
    if (!Object.hasOwn(generationProcessShapes, kind)) return;
    const processKind = kind as GenerationProcessKind;
    const shape = generationProcessShapes[processKind];
    const tile = binding.element;
    const hosted = selections.filter((item) => item.host === tile);
    // A template on the tile that consumes the setting decides it; else the tile's saved value,
    // which only the process consumes; else the initial value (v3 contract, section 4).
    const limit = (
      setting: "requestTimeoutMs" | "concurrencyLimit" | "concurrency",
      initial: number,
    ): NormalizedProcessSetting => {
      const decision = settings.find(
        (item) =>
          item.input === `host.${setting}` &&
          typeof item.value === "number" &&
          hosted.some((selection) => selection.id === item.selection),
      );
      if (decision && typeof decision.value === "number")
        return {
          value: decision.value,
          origin: "template",
          ...(decision.selection && { selection: decision.selection }),
          sourcePaths: structuredClone(decision.sourcePaths),
        };
      const saved = generationProcessSettingKinds[setting]?.includes(processKind)
        ? (binding.settings as unknown as Record<string, unknown>)[setting]
        : undefined;
      return typeof saved === "number"
        ? {
            value: saved,
            origin: "tile",
            sourcePaths: [["architecture", "studio", "elements", index, "settings", setting]],
          }
        : { value: initial, origin: "fixed", sourcePaths: [] };
    };
    const saved = "exposure" in binding.settings ? binding.settings.exposure : undefined;
    const writers = moduleWriters(design, tile, hosted);
    rows.push({
      tile,
      name: design.elements.find((element) => element.id === tile)?.name ?? tile,
      kind: processKind,
      shape,
      ...(shape === "http" && {
        exposure: entries.has(tile) || saved === "public" ? "public" : "internal",
        ...((entries.has(tile) || saved === "public") &&
          "frontDoor" in binding.settings &&
          binding.settings.frontDoor === "required" && { frontDoor: "required" as const }),
        http: {
          requestTimeoutMs: limit(
            "requestTimeoutMs",
            generationProcessHttpDefaults.requestTimeoutMs,
          ),
          concurrencyLimit: limit(
            "concurrencyLimit",
            generationProcessHttpDefaults.concurrencyLimit,
          ),
        },
      }),
      ...(shape === "worker" && { worker: { concurrency: limit("concurrency", 1) } }),
      sourcePath: ["architecture", "studio", "elements", index],
      templates: hosted
        .filter(
          (item) =>
            !["module-stub", "scheduled-task", "webhook-receiver"].includes(item.binding.kind),
        )
        .map((item) => {
          const target = item.target.kind === "component" ? item.target.component : undefined;
          const lead = target
            ? studio?.components?.find((component) => component.id === target)
            : undefined;
          return {
            selection: item.id,
            template: structuredClone(item.template),
            ...(lead && {
              lead: { module: lead.id, name: lead.name, kind: lead.settings.kind },
            }),
          };
        }),
      stubs: hosted.flatMap((item) => {
        if (!item.module) return [];
        const consumes = item.module.slots.flatMap((slot) =>
          slot.connections.flatMap(({ link, sourcePath, target }): NormalizedLoopQueue[] => {
            if (target.kind !== "element" || target.channel !== "consume") return [];
            const settings = studio?.elements.find(
              (entry) => entry.element === target.element,
            )?.settings;
            if (settings?.kind !== "queue") return [];
            return [
              {
                element: target.element,
                name: target.name,
                mode: settings.mode,
                provider: settings.provider,
                link,
                sourcePath: structuredClone(sourcePath),
              },
            ];
          }),
        );
        const stores = item.module.slots.flatMap((slot) =>
          slot.connections.flatMap(
            ({ link, sourcePath, target }) =>
              stubStore(design, tile, slot.use, target, link, sourcePath) ?? [],
          ),
        );
        return [
          {
            module: item.module.component,
            selection: item.id,
            ...(["scheduled-task", "webhook-receiver"].includes(item.binding.kind)
              ? {
                  role: item.binding.kind as "scheduled-task" | "webhook-receiver",
                }
              : consumes.length
                ? { role: "loop" as const, consumes }
                : { role: shape === "http" ? ("route" as const) : ("library" as const) }),
            ...(stores.length && { stores }),
          },
        ];
      }),
      ...(writers.length && { writers }),
    });
  });
  return rows.sort((a, b) => (a.tile < b.tile ? -1 : a.tile > b.tile ? 1 : 0));
}

/**
 * The modules in a tile that write a database (v3 contract, section 1), sorted by module and
 * database. A template's module is one whose link fills a database field its template writes; a
 * stub's is each of its links that writes one, worked out as its stores are. Neither counts an
 * Event publisher's outbox.
 */
function moduleWriters(
  design: DesignDocument,
  tile: string,
  hosted: readonly NormalizedGenerationSelection[],
): NormalizedModuleWriter[] {
  const studio = design.architecture?.studio;
  const components = studio?.components ?? [];
  const links = studio?.componentConnections ?? [];
  const name = (id: string) => design.elements.find((entry) => entry.id === id)?.name ?? id;
  const own = new Map(
    hosted.flatMap((item) =>
      item.target.kind === "component" ? [[item.target.component, item.id] as const] : [],
    ),
  );
  const rows = new Map<string, NormalizedModuleWriter>();
  const add = (
    component: StudioComponent,
    selection: string,
    database: string,
    access: "read" | "write" | "read-write",
    link: Path,
  ) => {
    const key = `${component.id}\u0000${database}`;
    const prior = rows.get(key);
    if (prior) {
      if (prior.access !== access) prior.access = "read-write";
      prior.links.push(link);
      return;
    }
    rows.set(key, {
      module: component.id,
      name: component.name,
      kind: component.settings.kind,
      selection,
      database,
      databaseName: name(database),
      access,
      sourcePath: ["architecture", "studio", "components", components.indexOf(component)],
      links: [link],
    });
  };
  for (const item of hosted) {
    if (item.binding.kind === "module-stub") {
      const module = item.module;
      const component = components.find((entry) => entry.id === module?.component);
      if (!module || !component) continue;
      for (const slot of module.slots) {
        if (slot.id === "outbox") continue;
        for (const { link, sourcePath, target } of slot.connections) {
          const store = stubStore(design, tile, slot.use, target, link, sourcePath);
          if (store?.kind !== "database" || store.access === "publish") continue;
          const ownership = designOwnership(design);
          const state = ownership.resources.find((resource) => resource.element === store.element);
          const role = ownership.roles.find((role) => role.element === tile);
          const productSql =
            state?.kind === "source" &&
            state.productNamespace === "owner" &&
            role?.owner === state.authority;
          if (store.access === "read" && !productSql) continue;
          add(component, item.id, store.element, store.access, sourcePath);
        }
      }
      continue;
    }
    const requirements = generationCapabilities[item.binding.kind].resources;
    for (const resource of item.resources) {
      const requirement = requirements.find((entry) => entry.field === resource.field);
      if (
        requirement?.kind !== "database" ||
        (resource.access !== "write" && resource.access !== "read-write")
      )
        continue;
      links.forEach((link, index) => {
        const component = components.find((entry) => entry.id === link.from);
        if (
          !component ||
          component.host !== tile ||
          (own.get(component.id) ?? item.id) !== item.id ||
          link.to.kind !== "element" ||
          link.to.id !== resource.element ||
          link.to.via !== resource.connection ||
          moduleLinkSlot(design, link)?.id === "outbox"
        )
          return;
        add(component, item.id, resource.element, resource.access as "write" | "read-write", [
          "architecture",
          "studio",
          "componentConnections",
          index,
        ]);
      });
    }
  }
  return [...rows.values()].sort((a, b) => {
    const left = `${a.module}\u0000${a.database}`;
    const right = `${b.module}\u0000${b.database}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

/** Known declarations without an installed implementation remain explicit custom work in a
 * partial export. Unknown refs, invalid bindings and unsupported settings still block export. */
export function generationExportBlockers(
  design: DesignDocument,
  installed: GenerationInstalledSupport,
) {
  const generation = designGeneration(design);
  return resolveGeneration(design, installed).findings.filter((entry) => {
    const path = entry.target.path;
    if (entry.code !== "NEEDS_TEMPLATE" || !generation || !path) return true;
    if (path.length === 2 && path[0] === "generation" && path[1] === "preset") {
      const ref = generation.preset;
      return (
        !ref ||
        !knownGenerationPreset(ref) ||
        !!installed.presets?.some((installedRef) => sameContractRef(installedRef, ref))
      );
    }
    if (
      path.length === 4 &&
      path[0] === "generation" &&
      path[1] === "selections" &&
      typeof path[2] === "number" &&
      path[3] === "template"
    ) {
      const ref = generation.selections[path[2]]?.template;
      return (
        !ref ||
        !knownGenerationTemplate(ref) ||
        installed.templates.some((template) => sameContractRef(template.ref, ref))
      );
    }
    return true;
  });
}
