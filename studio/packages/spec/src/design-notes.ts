/**
 * The page builders read instead of the Studio: one Markdown page for a blueprint (version 2 or 3,
 * as `GET /projects/:id/blueprint` serves it). At the top, the growth marks (`growth-marks.ts`) and
 * the questions still open; then the design as a whole, each tile with its modules, and each link
 * or lane entry that has something to say: a database's settings, where a queue is kept, a link's
 * time limits, a tile's marks, its note (`note.ts`) and its questions (`studio-questions.ts`) with
 * their answers.
 *
 * It reads only what the blueprint serves, and imports nothing but the product lists' words
 * (`studio-products.ts`, plain data), so plain Node runs it: `pnpm design-notes <blueprint.json>`
 * (`design-notes-cli.ts`).
 */

import type {
  BlueprintGrowthMark,
  BlueprintQuestion,
  DesignBlueprint as BlueprintV2,
  DesignBlueprintV3,
} from "./studio-blueprint.ts";
import {
  studioBrowserProducts,
  studioCacheEngineProducts,
  studioCacheProviderProducts,
  studioCdnProducts,
  studioDatabaseEngineProducts,
  studioDatabaseProviderProducts,
  studioExternalApiProducts,
  studioGatewayProducts,
  studioHostProducts,
  studioIdentityProducts,
  studioNotificationProducts,
  studioObjectStoreProducts,
  studioPaymentProducts,
  studioQueueProducts,
  studioSearchEngineProducts,
  studioSearchProviderProducts,
} from "./studio-products.ts";

/** Version 2 or 3: the parts read here are the same in both. */
type DesignBlueprint = Omit<BlueprintV2, "blueprint"> & { blueprint: 2 | 3 };
export type DesignNotesBlueprint = BlueprintV2 | DesignBlueprintV3;

type Piece = {
  note?: string;
  questions?: BlueprintQuestion[];
  /** A tile's growth marks (`growth-marks.ts`). */
  marks?: BlueprintGrowthMark[];
  /** A tile's products (`productWords`) and a database's settings (`databaseSettingsWords`). */
  settingsWords?: string;
  /** Where a queue is kept, or the queues a database keeps, in words (`keptInWords`). */
  keptWords?: string;
  /** A link's time limits in words (`linkTimeLimitWords`). */
  limitWords?: string;
};

/** A growth mark's name (`growthMarkNames`, which this page can't import). */
const markWords = { "growth-ceiling": "Growth ceiling", "single-holder": "Single holder" } as const;

const stateWords = {
  open: "Open",
  answered: "Answered",
  "does-not-apply": "Does not apply",
} as const;

/** A note as a Markdown quote, line breaks kept. */
const quote = (text: string) =>
  text
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
/** Free text under a list item, indented so its lines stay in the item. */
const indented = (text: string, by = "    ") =>
  text
    .replace(/\n+$/, "")
    .split("\n")
    .map((line, index) => (index === 0 ? line : line ? `${by}${line}` : ""))
    .join("\n");
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * A database's Split, Copies, When the primary stops and Backups in the inspector's words
 * (`studioPerformanceFields`; `design-notes.test.ts` checks they agree), or nothing when none is
 * chosen: "Split: Split by a key (customer_id, 4 stores). Copies: Synchronous, 1 must confirm."
 */
export function databaseSettingsWords(settings: Readonly<Record<string, unknown>>): string {
  const words: Record<string, Record<string, string>> = {
    split: { "one-store": "One store", "by-key": "Split by a key" },
    copies: { none: "None", asynchronous: "Asynchronous", synchronous: "Synchronous" },
    primaryStops: {
      "writes-refused": "Writes refused until it is back",
      "copy-promoted": "A copy is promoted",
      "no-single-primary": "No single primary",
    },
    backups: {
      none: "None",
      "point-in-time": "Continuous, restore to a point in time",
      snapshots: "Snapshots",
    },
  };
  const said = (key: string) => {
    const value = settings[key];
    return typeof value === "string" ? (words[key]?.[value] ?? value) : undefined;
  };
  const parts: string[] = [];
  const split = said("split");
  if (split) {
    const details = [
      settings.partitionKey !== undefined && `by ${settings.partitionKey}`,
      settings.splitStores !== undefined && `${settings.splitStores} stores`,
    ].filter(Boolean);
    parts.push(`Split: ${split}${details.length ? ` (${details.join(", ")})` : ""}.`);
  }
  if (settings.readReplicas !== undefined) parts.push(`Read replicas: ${settings.readReplicas}.`);
  const copies = said("copies");
  if (copies)
    parts.push(
      `Copies: ${copies}${settings.confirmingCopies !== undefined ? `, ${settings.confirmingCopies} must confirm each write` : ""}.`,
    );
  const stops = said("primaryStops");
  if (stops)
    parts.push(
      `When the primary stops: ${stops}${settings.promotedBy !== undefined ? `, by ${settings.promotedBy}` : ""}.`,
    );
  const backups = said("backups");
  if (backups) parts.push(`Backups: ${backups}.`);
  return parts.join(" ");
}

type Words = Readonly<Record<string, string>>;
/** Each kind's product settings: the inspector's label and the list whose words it shows. */
const productSettings: Readonly<Record<string, readonly [string, string, Words][]>> = {
  gateway: [["provider", "Gateway product", studioGatewayProducts]],
  database: [
    ["engine", "Engine", studioDatabaseEngineProducts],
    ["provider", "Provider", studioDatabaseProviderProducts],
  ],
  cache: [
    ["engine", "Engine", studioCacheEngineProducts],
    ["provider", "Provider", studioCacheProviderProducts],
  ],
  queue: [["provider", "Provider", studioQueueProducts]],
  "object-store": [["provider", "Provider", studioObjectStoreProducts]],
  search: [
    ["engine", "Engine", studioSearchEngineProducts],
    ["provider", "Provider", studioSearchProviderProducts],
  ],
  cdn: [["provider", "Provider", studioCdnProducts]],
  identity: [["provider", "Identity provider", studioIdentityProducts]],
  notification: [["provider", "Delivery provider", studioNotificationProducts]],
  billing: [["provider", "Payment provider", studioPaymentProducts]],
  browser: [["provider", "Hosting provider", studioBrowserProducts]],
  external: [
    ["provider", "Provider", Object.assign({}, ...Object.values(studioExternalApiProducts))],
  ],
};
const noProduct: Words = { "self-hosted": "Self-hosted", external: "External" };

/**
 * The products a tile names, in the inspector's words, or nothing when none is named: "Engine:
 * PostgreSQL. Provider: Self-hosted." A name typed because no list held it is given as typed;
 * Unspecified is left out. An application run on a managed host names its Host too.
 */
export function productWords(kind: string, settings: Readonly<Record<string, unknown>>): string {
  const rows: (readonly [string, string, Words])[] = [
    ...(productSettings[kind] ?? []),
    ...(settings.execution === "managed" ? [["host", "Host", studioHostProducts] as const] : []),
  ];
  return rows
    .flatMap(([key, label, words]) => {
      const value = settings[key];
      if (typeof value !== "string" || !value || value === "unspecified") return [];
      return [`${label}: ${words[value] ?? noProduct[value] ?? value}.`];
    })
    .join(" ");
}

/** "Orders", "Orders and Refunds", "Orders, Refunds and Audit". */
const list = (words: readonly string[]) =>
  words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/**
 * A queue kept in a database (its link into one), in words, for the queue and for the database:
 * "Kept in Ledger: its messages are rows there, which Payments writes inside its own transactions
 * and Settler drains." and "Keeps the messages of Settlements."
 */
export function keptInWords(
  blueprint: Pick<DesignNotesBlueprint, "services" | "resources" | "connections">,
): {
  queues: Map<string, string>;
  databases: Map<string, string>;
} {
  const kind = new Map(blueprint.resources.map((item) => [item.id, item.kind]));
  const name = new Map(blueprint.resources.map((item) => [item.id, item.name]));
  const services = new Map<string, string>();
  const queues = new Map<string, string>();
  const kept = new Map<string, string[]>();
  const named = (id: string) => name.get(id) ?? services.get(id) ?? id;
  for (const item of blueprint.services) services.set(item.id, item.name);
  for (const link of blueprint.connections) {
    if (kind.get(link.from.id) !== "queue" || kind.get(link.to.id) !== "database") continue;
    const queue = link.from.id;
    const database = link.to.id;
    kept.set(database, [...(kept.get(database) ?? []), named(queue)]);
    const ends = (use: string, side: "from" | "to") =>
      blueprint.connections
        .filter(
          (item) => item.channelUse === use && item[side === "from" ? "to" : "from"].id === queue,
        )
        .map((item) => named(item[side].id));
    const writers = ends("publish", "from");
    const drainers = ends("consume", "to");
    const write = writers.length
      ? `${list(writers)} ${writers.length === 1 ? "writes" : "write"} inside ${writers.length === 1 ? "its" : "their"} own transactions`
      : "";
    const drain = drainers.length
      ? `${list(drainers)} ${drainers.length === 1 ? "drains" : "drain"}`
      : "";
    const who = [write, drain].filter(Boolean).join(" and ");
    queues.set(
      queue,
      `Kept in ${named(database)}: its messages are rows there${who ? `, which ${who}` : ""}.`,
    );
  }
  const databases = new Map(
    [...kept].map(([database, names]) => [database, `Keeps the messages of ${list(names)}.`]),
  );
  return { queues, databases };
}

/**
 * A link's time limits in words (`studio-link-settings.ts`), or nothing when it has none:
 * "Timeout: 2000 ms. Tries again: up to 2 more times, 200 ms apart."
 */
export function linkTimeLimitWords(connection: {
  timeoutMs?: number;
  retry?: { mode: string; attempts?: number; delayMs?: number };
}): string {
  const parts: string[] = [];
  if (connection.timeoutMs !== undefined) parts.push(`Timeout: ${connection.timeoutMs} ms.`);
  const retry = connection.retry;
  if (retry?.mode === "none") parts.push("Tries again: never.");
  if (retry?.mode === "fixed" && retry.attempts !== undefined)
    parts.push(
      `Tries again: up to ${retry.attempts} more ${retry.attempts === 1 ? "time" : "times"}${retry.delayMs !== undefined ? `, ${retry.delayMs} ms apart` : ""}.`,
    );
  return parts.join(" ");
}

/** Why a file can't be read as a blueprint, in plain words, or undefined when it can. */
export function designNotesProblem(value: unknown): string | undefined {
  const blueprint = value as Partial<DesignBlueprint> & { code?: string };
  if (blueprint?.code === "UNSUPPORTED_BLUEPRINT_CONTENT")
    return "This file is Munkee's refusal to serve blueprint version 2 for this design. Fetch it again with ?version=3.";
  if (blueprint?.blueprint !== 2 && (blueprint?.blueprint as unknown) !== 3)
    return `Not a Munkee blueprint: "blueprint" is ${JSON.stringify(blueprint?.blueprint)}, expected 2 or 3.`;
  for (const key of ["services", "resources", "externals", "connections", "entries", "actions"])
    if (!Array.isArray((blueprint as Record<string, unknown>)[key]))
      return `Not a Munkee blueprint: "${key}" is missing.`;
  if (!Array.isArray(blueprint.openQuestions))
    return 'This blueprint has no "openQuestions": it was served by a Munkee from before questions. Fetch it again.';
  return undefined;
}

/** The Markdown page for a blueprint. */
export function designNotesMarkdown(blueprint: DesignNotesBlueprint | DesignBlueprint): string {
  const problem = designNotesProblem(blueprint);
  if (problem) throw new Error(problem);
  const tiles = new Map<string, { name: string; kind: string }>([
    ...blueprint.services.map((item) => [item.id, { name: item.name, kind: item.kind }] as const),
    ...blueprint.resources.map((item) => [item.id, { name: item.name, kind: item.kind }] as const),
    ...blueprint.externals.map(
      (item) =>
        [
          item.id,
          { name: item.name, kind: item.source === "element" ? "external API" : "outside system" },
        ] as const,
    ),
  ]);
  const modules = new Map(
    blueprint.services.flatMap((service) =>
      service.components.map((item) => [item.id, { name: item.name, host: service.name }] as const),
    ),
  );
  const nameOf = (id: string) =>
    tiles.get(id)?.name ??
    (modules.has(id) ? `${modules.get(id)?.host} › ${modules.get(id)?.name}` : id);
  const linkName = (connection: DesignBlueprint["connections"][number]) =>
    `${connection.from.kind === "system" ? "The system" : nameOf(connection.from.id)} → ${connection.to.kind === "system" ? "the system" : nameOf(connection.to.id)}`;
  const connectionName = new Map(blueprint.connections.map((item) => [item.id, linkName(item)]));
  const onName = (on: DesignBlueprint["openQuestions"][number]["on"]) =>
    on.kind === "system"
      ? "The whole design"
      : on.kind === "connection"
        ? (connectionName.get(on.id) ?? on.id)
        : nameOf(on.id);

  const all = [
    blueprint.system,
    ...blueprint.services.flatMap((item) => [item, ...item.components]),
    ...blueprint.resources,
    ...blueprint.externals,
    ...blueprint.connections,
  ].flatMap((piece: Piece) => piece.questions ?? []);
  const count = (state: BlueprintQuestion["state"]) =>
    all.filter((item) => item.state === state).length;

  const out: string[] = [];
  const title = blueprint.system.name || "this design";
  out.push(`# Design notes for ${title}`, "");
  out.push(
    `From the blueprint at revision ${blueprint.revision} (version ${blueprint.blueprint}). ` +
      `The design raises ${plural(all.length, "question")}: ${count("open")} still open, ` +
      `${count("answered")} answered and ${count("does-not-apply")} marked as not applying. ` +
      "An open question is something nobody has decided yet: decide it, say what you decided, " +
      "and ask for it to be answered in the design.",
    "",
  );

  // The growth marks: facts about the graph that hold however the questions are answered.
  const marked = [...blueprint.services, ...blueprint.resources].flatMap((tile) =>
    (tile.marks ?? []).map((mark) => ({ tile, mark })),
  );
  out.push("## Growth ceilings and single holders", "");
  if (marked.length) {
    out.push(
      "Facts about the design as drawn: work that goes to a part whose count cannot grow, however many copies the parts around it run, and data that one store holds alone. " +
        "They go only when the design changes; an answer to the question named may say why one is acceptable.",
      "",
    );
    for (const { tile, mark } of marked)
      out.push(
        `- **${tile.name}**: ${markWords[mark.mark]}. ${mark.says}${mark.question ? ` (\`${mark.question}\`${mark.explained ? ", answered" : ", open"})` : ""}`,
      );
  } else
    out.push(
      "None: no part whose count cannot grow caps parts with more copies, and no database holds its data alone.",
    );
  out.push("");

  out.push("## Open questions", "");
  if (blueprint.openQuestions.length) {
    for (const item of blueprint.openQuestions)
      out.push(`- **${onName(item.on)}**: ${item.ask} (\`${item.key}\`)`);
  } else out.push("None: every question this design raises is answered or marked as not applying.");
  out.push("");

  const questions = (piece: Piece) => {
    const lines: string[] = [];
    for (const item of piece.questions ?? []) {
      const others = item.about.slice(1).map(nameOf);
      lines.push(
        `- **${item.ask}**${others.length ? ` (with ${others.join(", ")})` : ""} ${stateWords[item.state]}. \`${item.key}\``,
      );
      if (item.state === "does-not-apply" && item.doesNotApply)
        lines.push(`  - Does not apply here: ${indented(item.doesNotApply)}`);
      if (item.answer) lines.push(`  - Answer: ${indented(item.answer)}`);
      if (item.settingsAnswer)
        lines.push(
          `  - ${item.answer ? "The design also answers" : "The design answers"}: ${item.settingsAnswer}`,
        );
      if (item.known?.length)
        lines.push(
          `  - The design's settings say: ${item.known.join("; ")}.` +
            (item.confirmSettings && item.state === "open"
              ? " Nobody has confirmed them, and Munkee may have filled them in itself."
              : ""),
        );
      if (item.concerns?.length) lines.push(`  - About: ${item.concerns.map(nameOf).join(", ")}.`);
      if (item.state === "open") {
        lines.push(
          `  - Why it matters: ${item.why}`,
          `  - A complete answer: ${item.completeAnswer}`,
        );
        for (const choice of item.choices ?? [])
          lines.push(`  - Choice: ${choice.choice}. ${choice.when}`);
      }
    }
    return lines;
  };
  // Where else each tile and module is asked about: a link's questions, the design's, another
  // piece's that name it, so a builder reading one piece's section finds them all.
  const askedElsewhere = new Map<string, Set<string>>();
  const placed: [string, string | undefined, Piece][] = [
    ["The whole design", undefined, blueprint.system],
    ...blueprint.services.flatMap((service): [string, string, Piece][] => [
      [service.name, service.id, service],
      ...service.components.map((item): [string, string, Piece] => [
        `${service.name} › ${item.name}`,
        item.id,
        item,
      ]),
    ]),
    ...[...blueprint.resources, ...blueprint.externals].map((item): [string, string, Piece] => [
      item.name,
      item.id,
      item,
    ]),
    ...blueprint.connections.map((item): [string, string | undefined, Piece] => [
      linkName(item),
      undefined,
      item,
    ]),
  ];
  for (const [where, own, piece] of placed)
    for (const item of piece.questions ?? [])
      for (const id of new Set([...item.about, ...(item.concerns ?? [])]))
        if (id !== own) askedElsewhere.set(id, (askedElsewhere.get(id) ?? new Set()).add(where));

  const section = (heading: string, piece: Piece, always: boolean, level = "##", id?: string) => {
    if (
      !always &&
      !piece.note &&
      !piece.questions?.length &&
      !piece.marks?.length &&
      !piece.limitWords
    )
      return;
    out.push(`${level} ${heading}`, "");
    if (piece.settingsWords) out.push(`Settings: ${piece.settingsWords}`, "");
    if (piece.keptWords) out.push(piece.keptWords, "");
    if (piece.limitWords) out.push(`Time limits: ${piece.limitWords}`, "");
    for (const mark of piece.marks ?? []) {
      out.push(`**${markWords[mark.mark]}.** ${mark.says}`, "");
      if (mark.explained)
        out.push(`Answered in its question (\`${mark.question}\`):`, "", quote(mark.explained), "");
    }
    if (piece.note) out.push(quote(piece.note), "");
    const lines = questions(piece);
    if (lines.length) out.push(...lines, "");
    const elsewhere = [...(askedElsewhere.get(id ?? "") ?? [])];
    if (!piece.note && !lines.length)
      out.push(
        elsewhere.length ? "No note and no questions of its own." : "No note and no questions.",
        "",
      );
    if (elsewhere.length)
      out.push(
        `Also asked about it, under ${elsewhere.map((where) => `**${where}**`).join(", ")}.`,
        "",
      );
  };
  /** What a link does, as its label says it, with its access to a store where it has one. */
  const linkWords = (connection: DesignBlueprint["connections"][number]) =>
    `link: ${connection.action}${connection.access ? `, ${connection.access} access` : ""}`;

  section("The whole design", blueprint.system, true);
  for (const action of blueprint.actions)
    section(`The user's action: ${action.name} (${action.lane} lane)`, action, false);
  /** What a tile's settings say that its questions may not quote: its products, a database's. */
  const settingsOf = (kind: string, settings: Readonly<Record<string, unknown>>) => {
    const words = [
      productWords(kind, settings),
      kind === "database" ? databaseSettingsWords(settings) : "",
    ]
      .filter(Boolean)
      .join(" ");
    return words ? { settingsWords: words } : {};
  };
  for (const service of blueprint.services) {
    section(
      `${service.name} (${service.kind})`,
      { ...service, ...settingsOf(service.kind, service.settings) },
      true,
      "##",
      service.id,
    );
    for (const module of service.components)
      section(
        `${service.name} › ${module.name} (${module.kind} module)`,
        module,
        true,
        "###",
        module.id,
      );
  }
  const kept = keptInWords(blueprint);
  for (const resource of blueprint.resources) {
    const keptWords = kept.queues.get(resource.id) ?? kept.databases.get(resource.id);
    section(
      `${resource.name} (${resource.kind})`,
      {
        ...resource,
        ...settingsOf(resource.kind, resource.settings),
        ...(keptWords && { keptWords }),
      },
      true,
      "##",
      resource.id,
    );
  }
  for (const external of blueprint.externals)
    section(
      `${external.name} (${tiles.get(external.id)?.kind})`,
      {
        ...external,
        ...(external.source === "element" &&
          settingsOf("external", { provider: external.provider })),
      },
      true,
      "##",
      external.id,
    );
  for (const connection of blueprint.connections) {
    // A queue's link into the database it is kept in is always listed.
    const keeps = kept.queues.has(connection.from.id) && kept.databases.has(connection.to.id);
    const limitWords = linkTimeLimitWords(connection);
    section(
      `${linkName(connection)} (${keeps ? `${nameOf(connection.from.id)} is kept in ${nameOf(connection.to.id)}` : linkWords(connection)})`,
      { ...connection, ...(limitWords && { limitWords }) },
      keeps,
    );
  }
  for (const entry of blueprint.entries)
    section(`${entry.action} → ${nameOf(entry.element)} (lane entry)`, entry, false);
  return `${out.join("\n").replace(/\n+$/, "")}\n`;
}
