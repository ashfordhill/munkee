import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import { installedSupport } from "./installed-support.ts";
import { linkFanOptions } from "./studio-lane-commands.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { buildSupportedAuthoringCommand, normalSettingFields } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}
const settingsOf = (design: DesignDocument, element: string) =>
  design.architecture?.studio?.elements.find((row) => row.element === element)?.settings as
    | Record<string, unknown>
    | undefined;
const edit = (design: DesignDocument, element: string, change: Record<string, unknown>) =>
  run(design, {
    type: "edit",
    element,
    settings: { ...settingsOf(design, element), ...change },
  } as StudioCommand);

/** An action, a Gateway behind it (the front door) and a service behind the Gateway. */
function frontDoor(): DesignDocument {
  const gateway = run(emptyDesign(), {
    type: "addTile",
    from: { lane: "upload" },
    side: "after",
    tile: { id: "front-door", name: "Front door", kind: "gateway" },
    linkId: "upload-front-door",
    system: { name: "Shop" },
  });
  return run(gateway, {
    type: "addTile",
    from: { tile: "front-door" },
    side: "after",
    tile: { id: "orders", name: "Orders", kind: "service" },
    linkId: "front-door-orders",
  });
}

describe("a Gateway tile (the front door)", () => {
  it("is offered by the link fan from a lane and after a service, and routes to services", () => {
    const design = frontDoor();
    for (const from of [{ lane: "download" }, { tile: "orders" }] as const)
      expect(linkFanOptions(design, from).find((option) => option.kind === "gateway")).toEqual({
        kind: "gateway",
        group: "edge",
      });
    // It is public and asks for no front door of its own; the service behind it does.
    expect(settingsOf(design, "front-door")).toEqual({
      kind: "gateway",
      execution: "docker",
      exposure: "public",
      routing: "path-prefix",
      provider: "unspecified",
    });
    expect(settingsOf(design, "orders")).toMatchObject({
      exposure: "internal",
      frontDoor: "required",
    });
    expect(design.connections.find((link) => link.id === "front-door-orders")).toMatchObject({
      from: { element: "front-door" },
      to: { element: "orders" },
      planned: { label: "Calls", interaction: "Request / response" },
    });
  });

  it("offers its routing, its execution and its product as normal settings, then its optional limits", () => {
    const design = frontDoor();
    expect(
      normalSettingFields(design, installedSupport, { element: "front-door" })
        .filter((control) => !control.canClear)
        .map((control) => [
          control.sourcePaths[0]?.at(-1),
          control.value,
          control.supported,
          control.named ?? false,
        ]),
    ).toEqual([
      ["routing", "path-prefix", { values: ["path-prefix", "host-name"] }, false],
      ["execution", "docker", { values: ["docker", "managed"] }, false],
      [
        "provider",
        "unspecified",
        {
          values: expect.arrayContaining([
            "unspecified",
            "envoy",
            "haproxy",
            "kong",
            "nginx",
            "traefik",
            "aws-api-gateway",
            "external",
          ]),
        },
        true,
      ],
    ]);
    const edited = edit(edit(design, "front-door", { provider: "envoy" }), "front-door", {
      routing: "host-name",
    });
    expect(settingsOf(edited, "front-door")).toMatchObject({
      provider: "envoy",
      routing: "host-name",
    });
    // A product the list doesn't have is kept as typed; a setting with no control stays refused.
    expect(
      settingsOf(edit(design, "front-door", { provider: "Skipper" }), "front-door"),
    ).toMatchObject({
      provider: "Skipper",
    });
    expect(
      settingsOf(edit(design, "front-door", { provider: "HAProxy" }), "front-door"),
    ).toMatchObject({
      provider: "haproxy",
    });
    expect(() => edit(design, "front-door", { language: "go" })).toThrow();
    // Its optional limits are unset until chosen (`optional-settings.test.ts`).
    expect(
      normalSettingFields(design, installedSupport, { element: "front-door" })
        .filter((control) => control.canClear)
        .map((control) => [control.sourcePaths[0]?.at(-1), control.value]),
    ).toEqual([
      ["minReplicas", undefined],
      ["maxReplicas", undefined],
      ["autoscaleOn", undefined],
      ["requestTimeoutMs", undefined],
      ["concurrencyLimit", undefined],
    ]);
    // The service behind it has its execution, and no product.
    expect(
      normalSettingFields(design, installedSupport, { element: "orders" })
        .filter((control) => !control.canClear)
        .map((control) => control.sourcePaths[0]?.at(-1)),
    ).toEqual(["execution"]);
  });
});
