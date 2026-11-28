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
  assert.deepEqual(places(result), places(sampleV2));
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
  // A kind that has guardrails, drawn where none of their patterns is.
  const lonely = blueprint("sample/blueprint-v2.json");
  lonely.resources.push({
    id: "search-z",
    name: "Search Z",
    definition: { id: "studio-search", version: "1.0.0", status: "known" },
    kind: "search",
    settings: { kind: "search", engine: "unspecified", provider: "unspecified" },
  });
  assert.match(guardrailsFor(lonely).unmatched, /tile kind `search`: Search Z\. It has guardrails \(.*index-can-be-rebuilt.*\), but none of their patterns is drawn here\./);
});

test("the sample output in sample/ is what apply.mjs prints today", () => {
  assert.equal(`${sample.markdown}\n`, read("sample/guardrails.md"));
  assert.equal(`${sample.unmatched}\n`, read("sample/unmatched.md"));
});

console.log(`\n${passed} checks passed.`);
