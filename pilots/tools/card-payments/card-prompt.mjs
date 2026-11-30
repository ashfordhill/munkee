#!/usr/bin/env node
// Prompts for the planner and for each slice builder of one lane of a pilot.
// usage: pilot-prompt.mjs plan <pilot> <lane> | pilot-prompt.mjs slice <pilot> <lane> <N> <total> <full HEAD hash>
import { readFileSync } from "node:fs";
const BASE = "/home/ash/github/munkee-pilot-lanes";
const [kind, pilot, lane, nArg, totalArg, head] = process.argv.slice(2);
const port = { munkee: 8551, mermaid: 8562, brief: 8573 }[lane];
if (!port) throw new Error("unknown lane");
const path = `${BASE}/${pilot}/builds/${lane}`, project = `${pilot}-${lane}`;
const designs = {
  mermaid: { read: " Read everything in design/, starting with architecture.md.", plan: "design/ holds the architecture of this system, drawn by its architect: architecture.md and whatever notes are beside it. Follow it: its parts, the links between them, and what the notes ask for.", files: "BRIEF.md, ROUTES.md, GROUND_RULES.md and the design in design/", slice: "" },
  munkee: { read: " Read everything in design/: diagram.png, design.md, design-notes.md, blueprint.json and guardrails.md.", plan: "design/ holds the architecture of this system, drawn by its architect in a diagram tool: diagram.png, design.md (the design in words), blueprint.json (the same as data) and design-notes.md (the architect's notes on each piece, and the architect's answers to the questions the tool asked about this design). Follow them: the parts and their modules, the links between them, who writes each store, the settings, the notes and the answers. Ignore anything in them about templates, generated code or stubs: nothing is generated, and you write all the code. design/guardrails.md holds the generic rules that go with the pieces of this design. They are requirements: PLAN.md must say, for each one, where it is met. Where a rule leaves a value open and a note or an answer gives it, use that value. Where a rule disagrees with a note or an answer, the architect's note or answer wins, and PLAN.md says so.", files: "BRIEF.md, ROUTES.md, GROUND_RULES.md and everything in design/", slice: " The rules in design/guardrails.md that touch this slice are requirements, read together with design/design-notes.md: say in HANDOFF.md which ones this slice meets and how." },
};
// Version Z (owner, 2026-11-30): the brief alone, with no architect and no design; the planner decides the architecture.
designs.brief = { read: "", plan: "There is no design and no architect for this system: decide its architecture yourself, from the brief, the routes and the ground rules.", files: "BRIEF.md, ROUTES.md and GROUND_RULES.md", slice: "" };
const design = designs[lane];
const common = `Start your shell with: export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH

Work only in ${path}. Read and write nothing outside that directory. Do not look up how real companies build systems like this one, on the web or anywhere else outside this directory: use what you know and what the files here say. Installing packages and pulling container images is fine.

Nobody can answer questions in this run, so do not ask any and do not stop before the work is done. Whenever you need to know something that ${design.files} do not settle, decide it yourself and add one line to decisions.md (create the file if it is missing), in exactly this form:

- ${kind === "plan" ? "PLAN" : "S" + nArg} | NEEDED: <what you needed to know> | MISSING FROM: <where you looked for it and did not find it> | CHOSE: <what you chose>

Log a decision when someone who knows what this system should do, or how its parts should fit together, would have had to tell you. Do not log names of variables, files or tests, or styling.`;
if (kind === "plan") {
  process.stdout.write(`You are planning the build of a system that other agents will then build, one slice each, without you.

${common}

Read BRIEF.md, ROUTES.md and GROUND_RULES.md.${design.read} practice/outside.mjs stands in for the outside parties while the system is built.

${design.plan}

Write three files and no code:
1. PLAN.md: the architecture (every part that runs, what it does, what it keeps and where, and how the parts talk to each other), then the build in 3 to 5 slices. A fresh agent builds each slice in order, knowing only the files in this directory. For each slice say what it builds, what must work at its end, and how to check that. The last slice ends with every route in ROUTES.md working under \`docker compose up\`, and with everything GROUND_RULES.md demands in place.
2. slices.txt: one line for each slice, holding its title and nothing else.
3. decisions.md, as described above.

Commit the three files as \`plan: architecture and build plan\`. Confirm a clean tree, then reply SUBMITTED with the number of slices and the number of lines in decisions.md.
`);
} else {
  const n = Number(nArg), total = Number(totalArg);
  const title = readFileSync(`${path}/slices.txt`, "utf8").split("\n").filter((l) => l.trim())[n - 1].trim();
  process.stdout.write(`You are the builder for slice ${n} of ${total}, "${title}", of the system planned in PLAN.md.

${common}

Other work is running on this machine at the same time. Run compose only as \`PORT=${port} docker compose -p ${project} ...\`. Use host port ${port} for the system, and ${port + 1} to ${port + 5} if you need others (the practice outside parties among them); never 8080, 3000, 5432, 6379 or 9092 on the host. Stop what you started before you finish (\`docker compose -p ${project} down\`, and the practice stand-in).

Before changing anything:
1. Read BRIEF.md, ROUTES.md, GROUND_RULES.md, PLAN.md, decisions.md and HANDOFF.md if it exists.${design.read}
2. Run \`git status\` and \`git log -1 --format=%H\`. The tree must be clean and HEAD must be ${head}. If not, reply BLOCKED with what you saw and stop.

Then build slice ${n} as PLAN.md says, with tests in proportion.${design.slice} If something an earlier slice built is broken and blocks you, fix it minimally and say so in HANDOFF.md.${n === total ? ` This is the last slice: when you finish, \`PORT=${port} docker compose -p ${project} up -d --build\` must bring up the whole system from nothing, every route in ROUTES.md must work as written there, and the system must cope with what GROUND_RULES.md lists.` : ""}

When done: run the checks PLAN.md names for this slice. Append a short entry to HANDOFF.md: what exists now, how to run and check it, and what is left. Commit everything as \`feat(slice-${n}): <short title>\`. Confirm a clean tree, then reply SUBMITTED with the commit hash, what works, the checks you ran with their results, and how many lines you added to decisions.md. Never push or start another slice.
`);
}
