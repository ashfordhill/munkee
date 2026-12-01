#!/usr/bin/env node
// Checks rules.json and apply.mjs against blueprints that Munkee's own code produced
// (tools/build-blueprints.mjs). Needs only Node: `node test/run.mjs`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, guardrailsFor, ruleBook } from "../apply.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const blueprint = (file) => JSON.parse(read(file));
let passed = 0;
const test = (name, run) => {
  run();
  passed += 1;
  console.log(`ok  ${name}`);
};

const sample = guardrailsFor(blueprint("sample/blueprint.json"));
const sampleV2 = guardrailsFor(blueprint("sample/blueprint-v2.json"));
const wide = guardrailsFor(blueprint("test/wide-blueprint.json"));
const places = (result) =>
  result.instances.map((item) => `${item.rule.id} @ ${item.pieces.map((piece) => piece.id).join(", ")}`).sort();

test("rules.json passes its own check", () => {
  const result = check();
  assert.ok(result.ok, result.text);
});

test("every guardrail applies somewhere in the sample or the wide design", () => {
  const fired = new Set([...sample.instances, ...wide.instances].map((item) => item.rule.id));
  assert.deepEqual(ruleBook.rules.map((rule) => rule.id).filter((id) => !fired.has(id)), []);
});

test("every placeholder is filled with a name or a value from the design", () => {
  for (const result of [sample, sampleV2, wide])
    for (const item of result.instances)
      for (const text of [item.text, item.why, item.observe]) {
        assert.doesNotMatch(text, /[{}]|undefined|null|\[object/, item.rule.id);
        assert.match(text, /\.$/, item.rule.id);
      }
});

test("a guardrail appears once for each place it applies", () => {
  for (const result of [sample, sampleV2, wide]) assert.equal(new Set(places(result)).size, result.instances.length);
});

test("blueprint versions 2 and 3 of one drawing get the same guardrails at the same places", () => {
  assert.deepEqual(places(sampleV2), places(sample));
});

test("a pattern's guardrail appears only where the pattern is", () => {
  const ids = (result) => new Set(result.instances.map((item) => item.rule.id));
  // The sample's publisher has an outbox, the wide design's publishers have none.
  assert.ok(ids(sample).has("change-and-message-together") && !ids(sample).has("change-and-message-gap-decided"));
  assert.ok(ids(wide).has("change-and-message-gap-decided") && !ids(wide).has("change-and-message-together"));
  // The sample has no gateway, CDN, upload or webhook; the wide design has no scheduled task.
  for (const id of ["gateway-stops-sending-first", "edge-copy-outlives-change", "upload-resumes", "webhook-acts-once"])
    assert.ok(!ids(sample).has(id) && ids(wide).has(id), id);
  assert.ok(ids(sample).has("timer-one-copy-per-run") && !ids(wide).has("timer-one-copy-per-run"));
  // A service that only fills its own cache changes nothing a caller could send twice.
  assert.ok(!places(sample).includes("repeated-request-once @ service-b"));
  // The cache that holds an identifier counter is not told that every entry must expire.
  assert.ok(places(wide).includes("every-entry-expires @ cache-b") && !places(wide).includes("every-entry-expires @ cache-c"));
  // The receiver's service gets the webhook rules, the service without a receiver the generic one.
  assert.ok(places(wide).includes("inbound-call-verified @ billing-a, external-c"));
  assert.ok(!places(wide).some((place) => place.startsWith("inbound-call-verified @ service-d")));
  // Own logic: the two that hold for any custom module, and one for each pattern its links form.
  for (const id of ["own-logic-reaches-only-what-is-drawn", "later-work-outlives-the-copy"])
    assert.ok(places(sample).includes(`${id} @ rules-a`), id);
  assert.ok(places(wide).includes("record-before-outside-call @ logic-a, external-c, database-d"));
  assert.ok(places(wide).includes("redelivered-message-same-call @ logic-b, external-c, queue-c"));
  assert.ok(places(wide).includes("cached-read-never-decides-a-change @ logic-c, reader-b"));
  assert.ok(places(wide).includes("admitted-before-anything-happens @ logic-d, limiter-a"));
  // Worker B writes no database, and the sample's own-logic module makes no call.
  assert.ok(!places(wide).some((place) => place.startsWith("record-before-outside-call @ logic-b")));
  assert.ok(!places(sample).some((place) => /^(record-before-outside-call|redelivered-message-same-call) /.test(place)));
  // Publishing to the queue for set-aside messages announces no output.
  assert.ok(places(wide).includes("announce-after-output-stored @ worker-b, object-c, queue-d"));
  assert.ok(!places(wide).includes("announce-after-output-stored @ worker-b, object-c, queue-e"));
});

test("names and chosen numbers come from the design", () => {
  const text = (result, id, piece) =>
    result.instances.find((item) => item.rule.id === id && item.pieces.some((each) => each.id === piece)).text;
  assert.match(text(sample, "outside-call-bounded", "external-a"), /External A does not answer Service A within 800 ms/);
  assert.match(text(sample, "refuse-when-full", "service-a"), /\(200\)/);
  assert.match(text(sample, "timer-missed-runs-fold", "task-a"), /interval \(600 s\)/);
  assert.match(text(sampleV2, "refuse-when-full", "service-b"), /a limit that must be chosen and written down/);
  assert.match(text(wide, "failing-message-set-aside", "worker-b"), /stops after 3 retries, moves the message together with the reason to Queue E/);
  assert.match(text(wide, "failing-message-set-aside", "worker-c"), /a place for set-aside messages that must be chosen and written down/);
  assert.match(text(wide, "retries-multiply", "service-c"), /from Gateway A to Service C: 1, and from Service C to External B: 3,/);
});

test("grouping by piece, then by flow", () => {
  assert.match(sample.markdown, /^## Service B \(service\)\n\n### Flow: Read \(download lane\)\n/m);
  assert.match(sample.markdown, /^### Flows: Read \(download lane\) and Write \(upload lane\)\n\n- \*\*`reader-not-held-up-by-writer`\*\*/m);
  assert.match(sample.markdown, /^## Worker A › Task A \(scheduled-task module\)\n\n### Flow: Write \(upload lane\)\n/m);
  // A blueprint without flows gets no flow headings.
  const flat = blueprint("sample/blueprint-v2.json");
  flat.actions = [];
  flat.entries = [];
  const result = guardrailsFor(flat);
  assert.doesNotMatch(result.markdown, /^### /m);
  // Only the rule about a way in needs an action's entries; every other place is still found.
  assert.deepEqual(places(result), places(sampleV2).filter((place) => !place.startsWith("excess-refused-at-the-way-in ")));
});

test("--unmatched lists the kinds no guardrail matched, and says why", () => {
  assert.match(sample.unmatched, /None: every kind in this design is matched/);
  assert.match(wide.unmatched, /None: every kind in this design is matched/);
  // A kind left without a guardrail on purpose, and own logic in a tile whose code the user runs.
  const odd = blueprint("sample/blueprint-v2.json");
  const own = { id: "notes-z", name: "Notes Z", kind: "custom", settings: { kind: "custom" }, thirdParty: [], requires: [] };
  odd.services.push({
    id: "browser-z",
    name: "Browser Z",
    definition: { id: "studio-browser", version: "1.0.0", status: "known" },
    kind: "browser",
    settings: { kind: "browser", delivery: "standalone", provider: "unspecified" },
    components: [own],
  });
  const listed = guardrailsFor(odd).unmatched;
  assert.match(listed, /tile kind `browser`: Browser Z\. Left without a guardrail on purpose\./);
  assert.equal(listed.match(/^- /gm).length, 2);
  assert.match(listed, /although their kind is matched elsewhere in this design:\n\n- module kind `custom`: Browser Z › Notes Z\./);
  // A kind that has guardrails, drawn where none of their patterns is. (A ready-made part such as
  // a search index would not do: the rule about its allowance attaches to it wherever it is drawn.)
  const lonely = blueprint("sample/blueprint-v2.json");
  lonely.resources.push({
    id: "object-z",
    name: "Object Store Z",
    definition: { id: "studio-object-store", version: "1.0.0", status: "known" },
    kind: "object-store",
    settings: { kind: "object-store", provider: "unspecified", access: "private" },
  });
  assert.match(guardrailsFor(lonely).unmatched, /tile kind `object-store`: Object Store Z\. It has guardrails \(.*upload-resumes.*\), but none of their patterns is drawn here\./);
});

// ---- Questions ----------------------------------------------------------------------------------

const asked = (result) =>
  result.questions.map((item) => `${item.question.id} @ ${item.about.map((piece) => piece.id).join(", ")}`).sort();
const open = (result) => result.questions.filter((item) => !item.settled);
const one = (result, id, ...about) =>
  result.questions.find((item) => item.question.id === id && about.every((piece, at) => item.about[at]?.id === piece));

test("every question is raised somewhere in the sample or the wide design", () => {
  // Where a tile can send the same work to two outside parties: Worker B, given a second one.
  const twoParties = blueprint("test/wide-blueprint.json");
  const call = twoParties.connections.find((link) => link.id === "worker-b-external-c");
  twoParties.connections.push({ ...call, id: "worker-b-external-b", to: { ...call.to, id: "external-b" } });
  const route = guardrailsFor(twoParties).questions;
  assert.ok(one({ questions: route }, "outside-route", "worker-b"));
  const raised = new Set([...sample.questions, ...wide.questions, ...route].map((item) => item.question.id));
  assert.deepEqual(ruleBook.questions.map((question) => question.id).filter((id) => !raised.has(id)), []);
});

test("a question is asked once for its scope, however many rules need the answer", () => {
  for (const result of [sample, sampleV2, wide]) assert.equal(new Set(asked(result)).size, result.questions.length);
  // Once for the whole design, with the pieces it concerns.
  const stop = sample.questions.filter((item) => item.question.id === "stop-time");
  assert.equal(stop.length, 1);
  // Workers too stop with work in hand (Munkee 2.0 lists them).
  assert.deepEqual(stop[0].concerns.map((piece) => piece.id).sort(), ["service-a", "service-b", "worker-a"]);
  // Once for a piece: three rules need the limits of Service B, and it is one question.
  assert.deepEqual(one(sample, "service-limits", "service-b").rules, ["copies-no-private-state", "request-time-limit", "refuse-when-full"]);
  // Once for a link: Worker C consumes two queues and is asked about each.
  assert.ok(one(wide, "consumer-pace", "worker-c", "queue-c") && one(wide, "consumer-pace", "worker-c", "queue-d"));
  // Once for a database, whichever modules use it.
  assert.deepEqual(one(sample, "database-connections", "database-a").concerns.map((piece) => piece.id).sort(), ["loader-a", "store-a"]);
});

test("a question uses the binding of the rule that raises it", () => {
  assert.match(one(sample, "outside-call", "service-a", "external-a").ask, /^How long does Service A wait for External A,/);
  // A rule may name the question's piece differently: the caller of a call, the host of a module.
  assert.ok(one(wide, "service-limits", "service-c").rules.includes("deadline-fits"));
  assert.ok(one(wide, "message-age", "worker-b", "queue-c").rules.includes("handled-memory-outlasts-redelivery"));
  assert.ok(one(wide, "upload-terms", "uploads-a").rules.includes("unfinished-upload-removed"));
  assert.ok(one(sample, "read-promise", "service-b", "database-a").rules.includes("read-own-change-on-replica"));
  // A question may have a match of its own: a queue is asked about order even with no consumer drawn.
  assert.deepEqual(one(wide, "message-order", "queue-b").rules, []);
  assert.deepEqual(one(wide, "message-order", "queue-c").rules, ["older-message-does-not-win"]);
  // Not raised where a piece the question names is not drawn.
  assert.ok(one(wide, "inbound-proof", "service-d", "external-b"));
  const alone = blueprint("test/wide-blueprint.json");
  alone.connections = alone.connections.filter((link) => link.id !== "external-b-service-d");
  assert.ok(!one(guardrailsFor(alone), "inbound-proof", "service-d", "external-b"));
});

test("a setting in the design answers a question or is quoted beside it", () => {
  // Service A has all three limits set; Service B lacks the number of copies.
  assert.ok(one(sample, "service-limits", "service-a").settled);
  assert.ok(!one(sample, "service-limits", "service-b").settled);
  assert.deepEqual(one(sampleV2, "service-limits", "service-b").known, ["a request to Service B may run 1000 ms"]);
  assert.deepEqual(one(sample, "failing-message", "worker-a", "queue-a").known, ["Consumer A retries a message 5 times"]);
  assert.match(one(wide, "failing-message", "worker-b", "queue-c").known.join(" "), /set-aside messages go to Queue E/);
  // "unspecified" is not an answer.
  assert.deepEqual(one(sampleV2, "ready-made-part", "cache-a").known, []);
  assert.match(sample.questionsMarkdown, /^## Answered by settings already in the design\n[^]*- \*\*`service-limits`\*\* for Service A: A request to Service A may run 3000 ms;/m);
  assert.doesNotMatch(sample.questionsMarkdown.split("## Answered by settings")[0], /`service-limits`\*\* How long may one request to Service A/);
});

test("the lessons of the measured build are asked where they belong", () => {
  const ids = (result, piece) => result.questions.filter((item) => item.about[0]?.id === piece).map((item) => item.question.id);
  assert.ok(ids(sample, "service-a").includes("way-in-limits") && ids(wide, "gateway-a").includes("way-in-limits"));
  assert.ok(ids(sample, "database-a").includes("round-trips"));
  assert.ok(ids(sample, "worker-a").includes("consumer-pace") && ids(sample, "task-a").includes("task-run"));
  for (const part of ["identity-a", "database-a", "database-b", "cache-a", "queue-a"]) assert.ok(ids(sample, part).includes("ready-made-part"), part);
  assert.match(one(sample, "message-age", "worker-a", "queue-a").ask, /which part's clock stamps it and at what moment/);
  assert.match(one(sample, "own-logic-waits", "service-a").ask, /which part's clock decides/);
  assert.equal(sample.questions.filter((item) => item.question.id === "dead-copy").length, 1);
});

test("a design of this size leaves a list a person can get through", () => {
  const tiles = (file) => ["services", "resources", "externals"].reduce((sum, key) => sum + blueprint(file)[key].length, 0);
  assert.equal(tiles("sample/blueprint.json"), 9);
  // 29 before Munkee 2.0 added the owner's questions on growth, losing a store and running the
  // system (13 more, most of them once for each database); the bound was 40 then.
  assert.equal(open(sample).length, 48);
  assert.ok(open(sample).length <= 50 && open(sampleV2).length <= 50);
  // Six to eight tiles: the sample without its second database, or without the outside party and the identity provider.
  const without = (...gone) => {
    const smaller = blueprint("sample/blueprint.json");
    for (const key of ["services", "resources", "externals"]) smaller[key] = smaller[key].filter((tile) => !gone.includes(tile.id));
    smaller.connections = smaller.connections.filter((link) => !gone.includes(link.from.id) && !gone.includes(link.to.id));
    smaller.componentLinks = smaller.componentLinks.filter((link) => !gone.includes(link.to.id));
    return open(guardrailsFor(smaller)).length;
  };
  assert.ok(without("database-b") <= 50 && without("external-a", "identity-a") <= 50);
});

test("--questions groups by piece and leaves the other output alone", () => {
  const text = sample.questionsMarkdown;
  assert.match(text, /^## The whole design\n\n- \*\*`stop-time`\*\* How long may a copy of each part listed take/m);
  assert.match(text, /^## Worker A \(worker\)\n\n- \*\*`consumer-pace`\*\* \(with Queue A\) How many messages from Queue A may Worker A work on at once/m);
  assert.match(text, /^  - Choices:\n    - Sent to another copy\. Fits when/m);
  assert.match(text, /^  - Needed by: `burst-waits-in-queue`, `one-group-cannot-fill-a-pass`\.$/m);
  assert.doesNotMatch(text, /[{}]|undefined|\[object/);
  assert.doesNotMatch(sample.markdown, /Why it matters|A complete answer/);
});

test("the sample output in sample/ is what apply.mjs prints today", () => {
  assert.equal(`${sample.markdown}\n`, read("sample/guardrails.md"));
  assert.equal(`${sample.unmatched}\n`, read("sample/unmatched.md"));
  assert.equal(`${sample.questionsMarkdown}\n`, read("sample/questions.md"));
});

console.log(`\n${passed} checks passed.`);
