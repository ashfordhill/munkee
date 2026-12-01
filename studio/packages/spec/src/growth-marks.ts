/**
 * Growth marks: two facts about a design's graph that a reviewer should see at a glance, worked out
 * from its blueprint alone, the same every time for the same design.
 *
 * - **Growth ceiling.** A part whose number of copies cannot grow, which the requests of some kind
 *   pass through, while parts on those requests' paths run more copies than it does: that work goes
 *   to its fixed count however many copies the other parts run. Whether that count carries the
 *   load is not the mark's to say; its question asks. A part's count cannot grow when it is
 *   - a database that is not split by a key and has a single primary (its writes, and its reads
 *     too when it has no read replica, all go to one copy);
 *   - a cache whose Topology is Standalone (one node);
 *   - a tile whose Maximum replicas is set and no more than its Minimum (1 when unset): a gateway
 *     or other ready-made part with a fixed count, or anything the design pins to one copy.
 * - **Single holder.** A database with one copy of its data (Copies None, or Copies unset and no
 *   read replica) and nothing that takes over when it stops (When the primary stops is neither "A
 *   copy is promoted" nor "No single primary"): while it is stopped, what it holds is unreachable.
 *
 * A queue kept in a database brings the database its work: the tiles that publish to it and
 * consume it count as the database's writers, in place of the queue.
 *
 * A mark says what the design does, never what it should do, and names the settings it rests on
 * (set or not), so it reads as a fact about the design. Nobody dismisses one: it goes
 * when the design changes (the store is split, a copy takes over, the counts can grow). Each has a
 * question whose answer may say why it is acceptable (`write-growth`, `primary-stops`,
 * `front-door-copies`, `service-limits`, `ready-made-part`); when that question is answered in
 * words, the mark carries the answer (`explained`).
 *
 * Plain, erasable TypeScript over the blueprint's own fields, like `design-questions.ts`.
 */

/** The blueprint parts the marks read (version 2 or 3). */
export type GrowthMarkSource = {
  actions: readonly { lane: string; name: string }[];
  entries: readonly { lane: string; element: string }[];
  services: readonly GrowthTile[];
  resources: readonly GrowthTile[];
  connections: readonly {
    source: string;
    from: { id: string };
    to: { id: string };
    access?: string;
  }[];
};
type GrowthTile = { id: string; name: string; kind: string; settings: unknown };
/** A question of the design, as far as the marks read it. */
export type GrowthQuestion = { key: string; state: string; answer?: string };

export const growthMarkKinds = ["growth-ceiling", "single-holder"] as const;
export type GrowthMarkKind = (typeof growthMarkKinds)[number];
/** A piece a mark names. */
export type GrowthPiece = { id: string; name: string };
export type GrowthMark = {
  mark: GrowthMarkKind;
  /** The tile it is on. */
  tile: string;
  /** What it caps or holds: "writes", "reads and writes", "requests" or "data". */
  work: "writes" | "reads and writes" | "requests" | "data";
  /** The user's actions whose requests pass through it, by name, in lane order. */
  requests: string[];
  /** The tiles whose links bring it that work (a database's writers), in name order. */
  via: GrowthPiece[];
  /** For a ceiling: the parts on those requests' paths that run more copies than it does. */
  copies: (GrowthPiece & { count: string })[];
  /** The question whose answer may say why it is acceptable, by key, where the design asks one. */
  question?: string;
  /** That question's answer, written in words, once there is one. */
  explained?: string;
  /** The mark in one sentence or two: what is capped or held, and why. */
  says: string;
};

type Settings = Readonly<Record<string, unknown>>;
const settingsOf = (tile: GrowthTile) => (tile.settings ?? {}) as Settings;
const num = (value: unknown) => (typeof value === "number" ? value : undefined);
/** "Orders", "Orders and Catalog", "Orders, Catalog and Reports". */
const list = (words: readonly string[]) =>
  words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** The most copies of a tile with replica counts, as the design states them, or undefined. */
function copiesOf(tile: GrowthTile): { most: number; words: string } | undefined {
  const settings = settingsOf(tile);
  const min = num(settings.minReplicas);
  const max = num(settings.maxReplicas);
  if (min === undefined && max === undefined) return undefined;
  const most = max ?? min ?? 1;
  const words =
    min !== undefined && max !== undefined
      ? min === max
        ? `${max} ${max === 1 ? "copy" : "copies"}`
        : `${min} to ${max} copies`
      : max !== undefined
        ? `up to ${max} ${max === 1 ? "copy" : "copies"}`
        : `${min} ${min === 1 ? "copy" : "copies"}`;
  return { most, words };
}

/** A database setting's name and its values in the inspector's words, for the marks' reasons. */
const databaseWords: Readonly<Record<string, { name: string; values: Record<string, string> }>> = {
  split: { name: "Split", values: { "one-store": "One store", "by-key": "Split by a key" } },
  copies: {
    name: "Copies",
    values: { none: "None", asynchronous: "Asynchronous", synchronous: "Synchronous" },
  },
  primaryStops: {
    name: "When the primary stops",
    values: {
      "writes-refused": "Writes refused until it is back",
      "copy-promoted": "A copy is promoted",
      "no-single-primary": "No single primary",
    },
  },
};
/**
 * What the design says of these database settings, in the inspector's words: "Split: One store;
 * When the primary stops not set", or "Split and When the primary stops not set". A mark says
 * which settings it rests on, so that it reads as what the design says, never as a guess.
 */
function saidOrNot(settings: Settings, keys: readonly string[]) {
  const said = keys.flatMap((key) => {
    const value = settings[key];
    const words = databaseWords[key];
    return typeof value === "string" && words
      ? [`${words.name}: ${words.values[value] ?? value}`]
      : [];
  });
  const unset = keys.filter((key) => typeof settings[key] !== "string");
  const notSet = unset.length
    ? [`${list(unset.map((key) => databaseWords[key]?.name ?? key))} not set`]
    : [];
  return [...said, ...notSet].join("; ");
}

/** How many copies a part whose count cannot grow runs, and why it cannot, or undefined. */
function fixedCount(tile: GrowthTile): { count: number; because: string } | undefined {
  const settings = settingsOf(tile);
  if (tile.kind === "database") {
    if (settings.split === "by-key" || settings.primaryStops === "no-single-primary") return;
    return {
      count: 1,
      because: `${tile.name} is one store with a single primary (${saidOrNot(settings, ["split", "primaryStops"])})`,
    };
  }
  if (tile.kind === "cache")
    return settings.topology === "standalone"
      ? { count: 1, because: `${tile.name} is a standalone cache (one node)` }
      : undefined;
  const min = num(settings.minReplicas);
  const max = num(settings.maxReplicas);
  if (max === undefined || max > Math.max(min ?? 1, 1)) return undefined;
  return {
    count: max,
    because:
      max === 1
        ? `${tile.name} is pinned to one copy (Maximum replicas 1)`
        : `${tile.name} runs a fixed ${max} copies (Minimum and Maximum replicas ${max})`,
  };
}

/** The question whose answer may say why a mark is acceptable, by the tile's kind. */
function questionFor(mark: GrowthMarkKind, tile: GrowthTile): string | undefined {
  if (mark === "single-holder") return `primary-stops@${tile.id}`;
  if (tile.kind === "database") return `write-growth@${tile.id}`;
  if (tile.kind === "gateway") return `front-door-copies@${tile.id}`;
  if (["service", "uploads", "redirect", "billing"].includes(tile.kind))
    return `service-limits@${tile.id}`;
  if (["identity", "cache"].includes(tile.kind)) return `ready-made-part@${tile.id}`;
  return undefined;
}

/**
 * The marks of a blueprint's tiles, ceilings before single holders, in the blueprint's tile order
 * (services, then resources, each by ID). `questions` are the design's, for the answers that
 * explain a mark.
 */
export function growthMarksOfBlueprint(
  blueprint: GrowthMarkSource,
  questions: readonly GrowthQuestion[] = [],
): GrowthMark[] {
  const tiles = [...blueprint.services, ...blueprint.resources];
  const byId = new Map(tiles.map((tile) => [tile.id, tile]));
  const links = blueprint.connections.filter(
    (link) => link.source === "design" && byId.has(link.from.id) && byId.has(link.to.id),
  );
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const link of links) {
    outgoing.set(link.from.id, [...(outgoing.get(link.from.id) ?? []), link.to.id]);
    incoming.set(link.to.id, [...(incoming.get(link.to.id) ?? []), link.from.id]);
  }
  const walk = (start: readonly string[], next: Map<string, string[]>) => {
    const seen = new Set<string>(start);
    const queue = [...start];
    for (let id = queue.shift(); id !== undefined; id = queue.shift())
      for (const other of next.get(id) ?? [])
        if (!seen.has(other)) {
          seen.add(other);
          queue.push(other);
        }
    return seen;
  };
  // What each action's requests reach: its entries and everything linked after them.
  const reach = blueprint.actions.map((action) => ({
    name: action.name,
    tiles: walk(
      blueprint.entries
        .filter((entry) => entry.lane === action.lane && byId.has(entry.element))
        .map((entry) => entry.element),
      outgoing,
    ),
  }));
  const actionsThrough = (ids: Iterable<string>) => {
    const set = new Set(ids);
    return reach
      .filter((action) => [...action.tiles].some((id) => set.has(id)))
      .map((action) => action.name);
  };
  // A queue kept in a database (its link into one): the tiles that publish to it write its
  // messages there, and the tiles that consume it drain them, so their work is the database's.
  const kindOf = (id: string) => byId.get(id)?.kind;
  const keptIn = (link: { from: { id: string }; to: { id: string } }) =>
    kindOf(link.from.id) === "queue" && kindOf(link.to.id) === "database";
  const queueWork = (database: string) =>
    links
      .filter((link) => keptIn(link) && link.to.id === database)
      .flatMap(({ from: { id: queue } }) =>
        links.flatMap((link) =>
          link.to.id === queue
            ? [link.from.id]
            : link.from.id === queue && !keptIn(link)
              ? [link.to.id]
              : [],
        ),
      );
  /** The tiles whose links bring a database its work: theirs, and its queues'. */
  const databaseVia = (database: string, writesOnly: boolean) => [
    ...links
      .filter(
        (link) =>
          link.to.id === database && !keptIn(link) && (!writesOnly || link.access === "write"),
      )
      .map((link) => link.from.id),
    ...queueWork(database),
  ];
  const pieces = (ids: Iterable<string>): GrowthPiece[] =>
    [...new Set(ids)]
      .flatMap((id) => {
        const tile = byId.get(id);
        return tile ? [{ id, name: tile.name }] : [];
      })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));
  const answered = new Map(
    questions.flatMap((item) =>
      item.state === "answered" && item.answer ? [[item.key, item.answer] as const] : [],
    ),
  );
  const finish = (mark: Omit<GrowthMark, "question" | "explained">, tile: GrowthTile) => {
    const question = questionFor(mark.mark, tile);
    const asked = question && questions.some((item) => item.key === question);
    const explained = question ? answered.get(question) : undefined;
    return {
      ...mark,
      ...(asked && { question }),
      ...(explained && { explained }),
    } as GrowthMark;
  };

  const marks: GrowthMark[] = [];
  for (const tile of tiles) {
    const fixed = fixedCount(tile);
    if (!fixed) continue;
    const settings = settingsOf(tile);
    const into = links.filter((link) => link.to.id === tile.id);
    let work: GrowthMark["work"] = "requests";
    let via: string[] = into.map((link) => link.from.id);
    if (tile.kind === "database") {
      const replicas = (num(settings.readReplicas) ?? 0) > 0;
      work = replicas ? "writes" : "reads and writes";
      via = databaseVia(tile.id, replicas);
    }
    // The work's paths: what sends it (and everything before that), and, for a part that passes
    // requests on, everything after it.
    const before = walk(via, incoming);
    const after = tile.kind === "database" ? new Set<string>() : walk([tile.id], outgoing);
    after.delete(tile.id);
    // The kinds of request that bring it the work: for writes alone, those that reach a writer.
    const requests = actionsThrough(work === "writes" ? via : [tile.id]);
    if (!requests.length) continue;
    const copies = [...before, ...after]
      .filter((id) => id !== tile.id)
      .flatMap((id) => {
        const other = byId.get(id);
        const count = other && copiesOf(other);
        return other && count && count.most > fixed.count
          ? [{ id, name: other.name, count: count.words }]
          : [];
      })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));
    if (!copies.length) continue;
    const viaPieces = pieces(via);
    const one = fixed.count === 1;
    const capped =
      work === "writes"
        ? `every write to it goes to ${one ? "one copy" : `its ${fixed.count} copies`}`
        : work === "reads and writes"
          ? "every read and write to it goes to one copy"
          : `every request it handles goes to ${one ? "that one copy" : `those ${fixed.count} copies`}`;
    const from = viaPieces.length
      ? ` ${work === "requests" ? "Requests" : work === "writes" ? "Writes" : "Reads and writes"} come from ${list(viaPieces.map((piece) => piece.name))}, for ${list(requests)}.`
      : ` The requests of ${list(requests)} pass through it.`;
    // What the graph says, and no more: whatever copies the parts around it run, this work goes
    // to its fixed count. Whether that count carries the load is for its question to say.
    marks.push(
      finish(
        {
          mark: "growth-ceiling",
          tile: tile.id,
          work,
          requests,
          via: viaPieces,
          copies,
          says: `${fixed.because}, so ${capped}, however many copies of ${list(copies.map((item) => `${item.name} (${item.count})`))} run.${from}`,
        },
        tile,
      ),
    );
  }
  for (const tile of blueprint.resources) {
    if (tile.kind !== "database") continue;
    const settings = settingsOf(tile);
    const oneCopy =
      settings.copies === "none" ||
      (settings.copies === undefined && (num(settings.readReplicas) ?? 0) === 0);
    const takesOver =
      settings.primaryStops === "copy-promoted" || settings.primaryStops === "no-single-primary";
    if (!oneCopy || takesOver) continue;
    const via = databaseVia(tile.id, false);
    const requests = actionsThrough(via);
    const viaPieces = pieces(via);
    const stores = num(settings.splitStores);
    const split = settings.split === "by-key";
    // The settings it rests on: Copies None, or Copies unset with no read replica; and When the
    // primary stops, said or not.
    const basis = saidOrNot(settings, ["copies", "primaryStops"]);
    const holds = split
      ? `each of ${stores ? `the ${stores} stores` : "the stores"} of ${tile.name} keeps one copy of its share of the data and nothing takes over when one stops (${basis}), so while one is stopped its share is unreachable`
      : `${tile.name} keeps one copy of its data and nothing takes over when it stops (${basis}), so while it is stopped what it holds is unreachable`;
    const to = viaPieces.length
      ? ` to ${list(viaPieces.map((piece) => piece.name))}${requests.length ? `, for ${list(requests)}` : ""}`
      : "";
    marks.push(
      finish(
        {
          mark: "single-holder",
          tile: tile.id,
          work: "data",
          requests,
          via: viaPieces,
          copies: [],
          says: `${holds[0]?.toUpperCase()}${holds.slice(1)}${to}.`,
        },
        tile,
      ),
    );
  }
  const order = new Map(tiles.map((tile, index) => [tile.id, index]));
  return marks.sort(
    (a, b) =>
      growthMarkKinds.indexOf(a.mark) - growthMarkKinds.indexOf(b.mark) ||
      (order.get(a.tile) ?? 0) - (order.get(b.tile) ?? 0),
  );
}

/** A mark's name, as the canvas and the builders' page say it. */
export const growthMarkNames: Readonly<Record<GrowthMarkKind, string>> = {
  "growth-ceiling": "Growth ceiling",
  "single-holder": "Single holder",
};
