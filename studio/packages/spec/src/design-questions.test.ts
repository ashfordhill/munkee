import { describe, expect, it } from "vitest";
import {
  type QuestionMatchStep,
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

  it("has the 39 questions and 58 situations it was written with, each id once", () => {
    expect(ids).toHaveLength(39);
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
      for (const path of question.settledBy ?? []) {
        expect(question.about, question.id).toContain(path.split(".")[0]);
        expect(
          question.known?.map((fact) => fact.path),
          question.id,
        ).toContain(path);
      }
    }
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
      if (question.attachesTo) {
        const names = bound(question.attachesTo.match, question.id);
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

  it("fills placeholders with names, values and fallbacks", () => {
    const env = { a: { name: "Orders", settings: { timeoutMs: 800 } }, b: { name: "Pay" } };
    expect(renderQuestionText("{a} waits {a.settings.timeoutMs[ ms]} for {b}.", env)).toBe(
      "Orders waits 800 ms for Pay.",
    );
    expect(renderQuestionText("{b.settings.x[ ms]|[no limit]}", env)).toBe("no limit");
  });
});
