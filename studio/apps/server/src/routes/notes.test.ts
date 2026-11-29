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
function build(design: DesignDocument, command: StudioCommand) {
  return buildSupportedAuthoringCommand(design, command, installedSupport);
}

it("saves a note as one edit, serves it in the blueprint, and undoes and redoes it", async () => {
  const database = await openTestDb();
  const app = buildTestApp(database.db);
  const service = new DesignService(database.db);
  try {
    const project = await service.createProject("Notes");
    const seeded = await service.edit(project.id, {
      baseRevision: 0,
      source: "canvas",
      ops: build(emptyDesign(), orders).ops,
    });
    if (!seeded.ok) throw new Error(JSON.stringify(seeded));
    const text = "Retry twice, 200 ms apart.\nThen give up and show the error.";
    const batch = build(seeded.state.design, {
      type: "setNote",
      on: { tile: "orders" },
      note: text,
    });
    const saved = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/operations`,
      payload: batch,
    });
    expect(saved.statusCode).toBe(200);
    const blueprint = (await app.inject({ url: `/projects/${project.id}/blueprint` })).json();
    expect(blueprint.services).toEqual([expect.objectContaining({ id: "orders", note: text })]);
    const undo = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/undo`,
      payload: { baseRevision: 2 },
    });
    expect(undo.statusCode).toBe(200);
    expect(undo.json().design.architecture.studio.elements[0]).not.toHaveProperty("note");
    const redo = await app.inject({
      method: "POST",
      url: `/projects/${project.id}/redo`,
      payload: { baseRevision: 3 },
    });
    expect(redo.json().design.architecture.studio.elements[0].note).toBe(text);
  } finally {
    await app.close();
    await database.close();
  }
}, 15000);
