import { describe, expect, it } from "vitest";
import {
  type QuestionMatchStep,
  questionAttachments,
  questionBook,
  questionCollections,
  questionVariables,
  questionWords,
  raiseQuestions,
  renderQuestionText,
} from "./design-questions.ts";
import { studioQuestionCatalogue } from "./studio-questions.ts";

const kebab = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const collections = [
  "services",
  "resources",
  "externals",
  "tiles",
  "modules",
  "connections",
  "moduleLinks",
  "entries",
];
const roots = (text: string) =>
  [...text.matchAll(/\{([^{}]+)\}/g)].flatMap(([, body = ""]) =>
    body
      .split("|")
      .map((option) => option.trim())
      .filter((option) => !/^\[.*\]$/.test(option))
      .map((option) => option.split(/[.[]/)[0]),
  );
/** The variables a match binds outside its `none` steps, checking each step on the way. */
function bound(steps: readonly QuestionMatchStep[], where: string): Set<string> {
  const names = new Set<string>();
  const walk = (list: readonly QuestionMatchStep[], inner: boolean) => {
    for (const step of list) {
      if ("none" in step) {
        walk(step.none, true);
        continue;
      }
      if (step.from) expect(collections, `${where}: from "${step.from}"`).toContain(step.from);
      else expect(names.has(step.is?.split(".")[0] ?? ""), `${where}: is "${step.is}"`).toBe(true);
      for (const [, set] of JSON.stringify(step.where ?? {}).matchAll(/"@(\w+)"/g))
        expect(questionBook.sets, `${where}: set @${set}`).toHaveProperty(set ?? "");
      if (!inner) names.add(step.bind);
    }
  };
  walk(steps, false);
  return names;
}

describe("the question book", () => {
  const ids = questionBook.questions.map((question) => question.id);

  it("has its 52 questions and 58 situations, each id once", () => {
    // 39 from the guardrails, and 13 from the owner and the review of growth (Munkee 2.0).
    expect(ids).toHaveLength(52);
    expect(new Set(ids).size).toBe(ids.length);
    expect(questionBook.situations).toHaveLength(58);
    const situations = questionBook.situations.map((item) => item.id);
    expect(new Set(situations).size).toBe(situations.length);
    for (const id of [...ids, ...situations]) expect(id).toMatch(kebab);
  });

  it("words each question as one question, with no number of its own", () => {
    const scopes = { design: 0, piece: 1, link: 2 } as const;
    for (const question of questionBook.questions) {
      const count = question.about.length;
      if (question.scope === "link") expect(count, question.id).toBeGreaterThanOrEqual(2);
      else expect(count, question.id).toBe(scopes[question.scope]);
      expect(question.ask, question.id).toMatch(/\?$/);
      expect(question.why, question.id).toMatch(/\.$/);
      expect(question.answer, question.id).toMatch(/\.$/);
      for (const text of questionWords(question)) {
        expect(text.replace(/\{[^{}]*\}/g, "X"), question.id).not.toMatch(/\d/);
        // Read the same wherever it is raised: only the pieces it is about.
        for (const name of roots(text)) expect(question.about, question.id).toContain(name);
      }
      // A choice gives when it fits and what it costs; none is called right in general.
      for (const item of question.choices ?? [])
        expect(item.when, `${question.id}: ${item.choice}`).toMatch(/^(Fits|Then) /);
      for (const path of question.settledBy ?? []) {
        expect(question.about, question.id).toContain(path.split(".")[0]);
        expect(
          question.known?.map((fact) => fact.path),
          question.id,
        ).toContain(path);
      }
    }
  });

  it("says everything of any record, store or outside party, never of one line of business", () => {
    const business =
      /\b(money|refund\w*|captur\w*|disput\w*|currenc\w*|payments?|today|cards?|customers?|shop\w*)\b/i;
    for (const question of questionBook.questions)
      for (const text of [
        ...questionWords(question),
        ...(question.known ?? []).map((fact) => fact.says),
      ])
        expect(text, question.id).not.toMatch(business);
  });

  it("raises every question from a situation or a match of its own", () => {
    const asked = new Set(
      questionBook.situations.flatMap((item) =>
        item.asks.map((ask) => (typeof ask === "string" ? ask : ask.id)),
      ),
    );
    for (const question of questionBook.questions)
      expect(asked.has(question.id) || !!question.attachesTo, question.id).toBe(true);
    for (const id of asked) expect(ids).toContain(id);
  });

  it("binds, in each situation, every piece its questions are about", () => {
    const byId = new Map(questionBook.questions.map((question) => [question.id, question]));
    for (const situation of questionBook.situations) {
      const names = bound(situation.match, situation.id);
      for (const ask of situation.asks) {
        const question = byId.get(typeof ask === "string" ? ask : ask.id);
        if (!question) throw new Error(`${situation.id} asks an unknown question`);
        const as = typeof ask === "string" ? {} : ask.as;
        for (const [name, path] of Object.entries(as)) {
          expect(questionVariables(question).has(name), `${situation.id}: ${name}`).toBe(true);
          expect(names.has(path.split(".")[0] ?? ""), `${situation.id}: ${path}`).toBe(true);
        }
        for (const name of question.about)
          expect(
            names.has((as[name] ?? name).split(".")[0] ?? ""),
            `${situation.id} binds ${name}`,
          ).toBe(true);
      }
    }
    for (const question of questionBook.questions)
      for (const attachment of questionAttachments(question)) {
        const names = bound(attachment.match, question.id);
        for (const name of question.about) expect(names.has(name), question.id).toBe(true);
      }
  });
});

describe("matching", () => {
  const service = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    name: id.toUpperCase(),
    kind: "service",
    settings: { kind: "service" },
    components: [],
    ...extra,
  });
  const resource = (id: string, kind: string, settings: Record<string, unknown> = {}) => ({
    id,
    name: id.toUpperCase(),
    kind,
    settings: { kind, ...settings },
  });
  const blueprint = (parts: Record<string, unknown[]>) => ({
    services: [],
    resources: [],
    externals: [],
    connections: [],
    componentLinks: [],
    entries: [],
    ...parts,
  });
  const keys = (parts: Record<string, unknown[]>) =>
    raiseQuestions(questionCollections(blueprint(parts) as never, studioQuestionCatalogue)).map(
      (item) => item.key,
    );

  it("asks a queue about message order whether or not a consumer is drawn", () => {
    expect(keys({ resources: [resource("jobs", "queue", { mode: "queue" })] })).toContain(
      "message-order@jobs",
    );
  });

  it("asks about a link once, whatever raises it, and only where both ends are drawn", () => {
    const link = {
      id: "a-pay",
      source: "design",
      from: { kind: "service", id: "a" },
      to: { kind: "external", id: "pay" },
    };
    const external = { source: "element", id: "pay", name: "Pay", category: "other" };
    const raised = keys({ services: [service("a")], externals: [external], connections: [link] });
    expect(raised.filter((key) => key === "outside-call@a+pay")).toHaveLength(1);
    expect(raised).toContain("outside-repeat@a+pay");
    expect(keys({ services: [service("a")] }).some((key) => key.includes("pay"))).toBe(false);
  });

  it("knows a question the design's settings answer, and quotes them", () => {
    const settings = {
      kind: "service",
      requestTimeoutMs: 800,
      concurrencyLimit: 50,
      maxReplicas: 4,
    };
    const raised = raiseQuestions(
      questionCollections(
        blueprint({ services: [service("a", { settings })] }) as never,
        studioQuestionCatalogue,
      ),
    );
    const limits = raised.find((item) => item.key === "service-limits@a");
    expect(limits?.settled).toBe(true);
    expect(limits?.known).toEqual([
      "a request to A may run 800 ms",
      "one copy of A handles 50 requests at once",
      "up to 4 copies of A may run",
    ]);
    // Unspecified is not a value.
    const partly = raiseQuestions(
      questionCollections(
        blueprint({
          services: [service("a", { settings: { ...settings, maxReplicas: "unspecified" } })],
        }) as never,
        studioQuestionCatalogue,
      ),
    );
    expect(partly.find((item) => item.key === "service-limits@a")?.settled).toBe(false);
  });

  // ---- Growth, losing a store, and running the system (Munkee 2.0) ----
  const raised = (parts: Record<string, unknown[]>) =>
    raiseQuestions(questionCollections(blueprint(parts) as never, studioQuestionCatalogue));
  const find = (parts: Record<string, unknown[]>, key: string) =>
    raised(parts).find((item) => item.key === key);
  const names = (pieces: readonly { name?: unknown }[] | undefined) =>
    (pieces ?? []).map((piece) => String(piece.name)).sort();
  const link = (from: string, to: string, extra: Record<string, unknown> = {}) => ({
    id: `${from}-${to}`,
    source: "design",
    from: { kind: "element", id: from },
    to: { kind: "element", id: to },
    ...extra,
  });
  const external = (id: string) => ({ source: "element", id, name: id.toUpperCase() });
  /** Orders and a worker write the database; Catalog only reads it. */
  const store = {
    services: [service("orders"), service("catalog"), service("jobs", { kind: "worker" })],
    resources: [resource("db", "database")],
    connections: [
      link("orders", "db", { access: "write" }),
      link("jobs", "db", { access: "write" }),
      link("catalog", "db", { access: "read" }),
    ],
  };

  it("asks every database what carries more writes and what a stopped primary does", () => {
    const keys = raised(store).map((item) => item.key);
    for (const id of [
      "write-growth",
      "primary-stops",
      "record-history",
      "row-growth",
      "data-split",
    ])
      expect(keys, id).toContain(`${id}@db`);
    // Asked once for the store, naming the parts that write to it, never its readers.
    expect(keys.filter((key) => key.startsWith("write-growth@"))).toEqual(["write-growth@db"]);
    expect(names(find(store, "write-growth@db")?.concerns)).toEqual(["JOBS", "ORDERS"]);
    expect(names(find(store, "record-history@db")?.concerns)).toEqual(["JOBS", "ORDERS"]);
    expect(find(store, "write-growth@db")?.ask).toBe(
      "When more copies of the parts that write to DB run, what carries the extra writes?",
    );
    // A database with nothing drawn to it is still asked, about no writer.
    const alone = { resources: [resource("db", "database")] };
    expect(find(alone, "write-growth@db")?.concerns).toEqual([]);
    expect(find(alone, "primary-stops@db")).toBeDefined();
    // Conventions for every database are asked once for the design, listing them.
    const two = { resources: [resource("db", "database"), resource("db2", "database")] };
    for (const id of ["shape-changes", "units-and-facts", "backups"]) {
      expect(find(two, id)?.question.scope, id).toBe("design");
      expect(names(find(two, id)?.concerns), id).toEqual(["DB", "DB2"]);
    }
  });

  it("asks about the copies of a queue and object storage, and the backups of stores of record", () => {
    const parts = {
      resources: [
        resource("jobs", "queue"),
        resource("files", "object-store"),
        resource("hot", "cache"),
        resource("index", "search"),
      ],
    };
    const keys = raised(parts).map((item) => item.key);
    expect(keys.filter((key) => key.startsWith("primary-stops@"))).toEqual([
      "primary-stops@jobs",
      "primary-stops@files",
    ]);
    expect(names(find(parts, "backups")?.concerns)).toEqual(["FILES"]);
    // No database, no question about tables or the growth of one.
    for (const id of ["shape-changes", "units-and-facts", "write-growth", "data-split"])
      expect(
        keys.some((key) => key.startsWith(id)),
        id,
      ).toBe(false);
  });

  it("offers the usual reason a question does not apply, in the piece's own name", () => {
    expect(find(store, "data-split@db")?.notHere).toBe("DB is one store: its data is not split.");
    expect(find(store, "units-and-facts")?.notHere).toMatch(
      /^Every stored number has a single unit/,
    );
    expect(find(store, "write-growth@db")?.notHere).toBeUndefined();
  });

  it("quotes the settings that bear on copies, splits and partitions", () => {
    const parts = {
      services: [
        service("door", { kind: "gateway", settings: { kind: "gateway", minReplicas: 2 } }),
      ],
      resources: [
        resource("db", "database", { readReplicas: 1, partitionKey: "tenant_id" }),
        resource("jobs", "queue", { partitions: 8 }),
      ],
    };
    // In the inspector's own labels, so that a count of one reads as well as any other.
    expect(find(parts, "primary-stops@db")?.known).toEqual(["Read replicas of DB: 1"]);
    expect(find(parts, "write-growth@db")?.known).toEqual(["Partition key of DB: tenant_id"]);
    expect(find(parts, "data-split@db")?.known).toEqual(["Partition key of DB: tenant_id"]);
    expect(find(parts, "front-door-copies@door")?.known).toEqual(["Minimum replicas of DOOR: 2"]);
    expect(find(parts, "message-order@jobs")?.known).toEqual(["Partitions or shards of JOBS: 8"]);
  });

  it("asks a gateway how many copies run, and every way in who is calling", () => {
    const parts = {
      services: [
        service("door", { kind: "gateway", settings: { kind: "gateway" } }),
        service("api"),
        service("inner"),
      ],
      entries: [{ id: "upload-api", element: "api" }],
    };
    const keys = raised(parts).map((item) => item.key);
    expect(keys).toContain("front-door-copies@door");
    // A gateway, entered or not, and a tile an action enters directly; not a tile further in.
    expect(keys.filter((key) => key.startsWith("caller-identity@")).sort()).toEqual([
      "caller-identity@api",
      "caller-identity@door",
    ]);
    expect(keys.filter((key) => key.startsWith("front-door-copies@"))).toEqual([
      "front-door-copies@door",
    ]);
  });

  it("asks a tile that calls two outside parties where it records the route, once", () => {
    const one = {
      services: [service("a")],
      externals: [external("pay")],
      connections: [link("a", "pay")],
    };
    expect(raised(one).some((item) => item.key.startsWith("outside-route@"))).toBe(false);
    const two = {
      services: [service("a")],
      externals: [external("pay"), external("bank")],
      connections: [link("a", "pay"), link("a", "bank")],
    };
    const route = raised(two).filter((item) => item.key.startsWith("outside-route@"));
    expect(route.map((item) => item.key)).toEqual(["outside-route@a"]);
    expect(names(route[0]?.concerns)).toEqual(["BANK", "PAY"]);
    expect(route[0]?.notHere).toBe("A never sends the same work to two outside parties.");
  });

  it("asks what changes with time of each tile that writes a database, not of one that reads", () => {
    const keys = raised(store).map((item) => item.key);
    expect(keys).toContain("own-logic-waits@orders");
    expect(keys).toContain("own-logic-waits@jobs");
    expect(keys).not.toContain("own-logic-waits@catalog");
    expect(names(find(store, "own-logic-waits@orders")?.concerns)).toEqual(["DB"]);
  });

  it("lists workers among the copies that stop with work in hand, and asks the design once", () => {
    const stop = raised(store).filter((item) => item.key === "stop-time");
    expect(stop).toHaveLength(1);
    expect(names(stop[0]?.concerns)).toEqual(["CATALOG", "JOBS", "ORDERS"]);
    for (const id of ["watching", "shared-rules"])
      expect(
        raised(store).filter((item) => item.key === id),
        id,
      ).toHaveLength(1);
    expect(raised({}).map((item) => item.key)).toEqual([]);
  });

  it("fills placeholders with names, values and fallbacks", () => {
    const env = { a: { name: "Orders", settings: { timeoutMs: 800 } }, b: { name: "Pay" } };
    expect(renderQuestionText("{a} waits {a.settings.timeoutMs[ ms]} for {b}.", env)).toBe(
      "Orders waits 800 ms for Pay.",
    );
    expect(renderQuestionText("{b.settings.x[ ms]|[no limit]}", env)).toBe("no limit");
  });
});
