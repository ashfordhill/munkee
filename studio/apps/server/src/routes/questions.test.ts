import {
  buildSupportedAuthoringCommand,
  type DesignDocument,
  emptyDesign,
  installedSupport,
  type StudioCommand,
} from "@munkee/spec";
import { expect, it } from "vitest";
import { DesignService } from "../design/service.ts";
import { buildTestApp, openTestDb } from "../test-support.ts";

const orders: StudioCommand = {
  type: "addTile",
  from: { lane: "upload" },
  side: "after",
  tile: { id: "orders", name: "Orders", kind: "service" },
  linkId: "upload-orders",
  system: { name: "Shop" },
};
const payments: StudioCommand = {
  type: "addTile",
  from: { tile: "orders" },
  side: "after",
  tile: { id: "payments", name: "Payments", kind: "external-api" },
  linkId: "orders-payments",
};
function build(design: DesignDocument, command: StudioCommand) {
  return buildSupportedAuthoringCommand(design, command, installedSupport);
}

it("serves each question on its piece with its state, lists the open ones, and undoes an answer", async () => {
  const database = await openTestDb();
  const app = buildTestApp(database.db);
  const service = new DesignService(database.db);
  try {
    const project = await service.createProject("Questions");
    let design = emptyDesign();
    let revision = 0;
    for (const command of [orders, payments]) {
      const saved = await service.edit(project.id, {
        baseRevision: revision,
        source: "canvas",
        ops: build(design, command).ops,
      });
      if (!saved.ok) throw new Error(JSON.stringify(saved));
      design = saved.state.design;
      revision = design.revision;
    }
    const key = "outside-call@orders+payments";
    const answered = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/operations`,
      payload: build(design, { type: "answerQuestion", key, answer: "800 ms, 10 at once; fails." }),
    });
    expect(answered.statusCode).toBe(200);
    for (const version of ["", "?version=3"]) {
      const blueprint = (
        await app.inject({ url: `/projects/${project.id}/blueprint${version}` })
      ).json();
      const link = blueprint.connections.find(
        (item: { id: string }) => item.id === "orders-payments",
      );
      expect(link.questions[0]).toMatchObject({
        key,
        question: "outside-call",
        about: ["orders", "payments"],
        state: "answered",
        answer: "800 ms, 10 at once; fails.",
        ask: expect.stringContaining("How long does Orders wait for Payments"),
      });
      expect(link.questions[1]).toMatchObject({
        key: "outside-repeat@orders+payments",
        state: "open",
      });
      expect(blueprint.services[0].questions.map((item: { key: string }) => item.key)).toEqual([
        "way-in-limits@orders",
        "caller-identity@orders",
        "service-limits@orders",
      ]);
      expect(blueprint.openQuestions.map((item: { key: string }) => item.key)).not.toContain(key);
      expect(blueprint.openQuestions).toContainEqual({
        key: "outside-repeat@orders+payments",
        on: { kind: "connection", id: "orders-payments" },
        ask: expect.any(String),
      });
    }
    const undo = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/undo`,
      payload: { baseRevision: revision + 1 },
    });
    expect(undo.statusCode).toBe(200);
    expect(undo.json().design.architecture.studio).not.toHaveProperty("answers");
    const redo = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/redo`,
      payload: { baseRevision: revision + 2 },
    });
    expect(redo.json().design.architecture.studio.answers).toEqual([
      { key, answer: "800 ms, 10 at once; fails." },
    ]);
  } finally {
    await app.close();
    await database.close();
  }
}, 15000);
