import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.ts";
import { type DesignDocument, emptyDesign } from "./design.ts";
import { designNotesMarkdown } from "./design-notes.ts";
import { installedSupport } from "./installed-support.ts";
import { designBlueprint, designQuestions } from "./studio-blueprint.ts";
import {
  studioLinkSettingsWith,
  studioLinkSettingValues,
  studioLinkTimeLimitRefusal,
  studioLinkTimeLimits,
} from "./studio-link-settings.ts";
import type { StudioConnectionSettings } from "./studio-model.ts";
import type { StudioCommand } from "./studio-operations.ts";
import { validateStudio } from "./studio-validation.ts";
import { buildSupportedAuthoringCommand } from "./supported-authoring.ts";

function run(design: DesignDocument, command: StudioCommand): DesignDocument {
  const batch = buildSupportedAuthoringCommand(design, command, installedSupport);
  const result = applyOperations(design, batch.ops, { baseRevision: batch.baseRevision });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.design;
}
const add = (id: string, name: string, kind: string, from: string): StudioCommand =>
  ({
    type: "addTile",
    from: from === "download" || from === "upload" ? { lane: from } : { tile: from },
    side: "after",
    tile: { id, name, kind },
    linkId: `${from}-${id}`,
  }) as StudioCommand;
const settingsOf = (design: DesignDocument, link: string) =>
  design.architecture?.studio?.connections.find((item) => item.connection === link)?.settings;
/** The link's settings with these time limits, as the inspector and chat send them. */
const limit = (
  design: DesignDocument,
  link: string,
  values: Parameters<typeof studioLinkSettingsWith>[1],
): StudioCommand => ({
  type: "editConnection",
  connection: link,
  settings: studioLinkSettingsWith(settingsOf(design, link), values),
});

/**
 * Pay → Front door (a gateway) → Orders, which reads and writes Orders DB, calls Payments (an
 * outside API) and publishes to Jobs, which a worker consumes; Payments calls Hooks back.
 */
function shop(): DesignDocument {
  const commands: StudioCommand[] = [
    {
      ...(add("front-door", "Front door", "gateway", "upload") as object),
      system: { name: "Shop" },
    } as StudioCommand,
    add("orders", "Orders", "service", "front-door"),
    add("orders-db", "Orders DB", "database", "orders"),
    add("payments", "Payments", "external-api", "orders"),
    add("jobs", "Jobs", "queue", "orders"),
    add("worker", "Worker", "worker", "jobs"),
    add("hooks", "Hooks", "service", "upload"),
    { type: "linkTiles", from: { tile: "payments" }, to: "hooks", linkId: "payments-hooks" },
  ];
  return commands.reduce(run, emptyDesign());
}

describe("a link's time limits", () => {
  it("are offered on a request from a tile the design runs, the gateway's without Timeout", () => {
    const design = shop();
    const keys = (link: string) =>
      studioLinkTimeLimits(design, link)?.fields.map((field) => field.key);
    expect(keys("orders-payments")).toEqual(["timeoutMs", "retries", "retryDelayMs"]);
    expect(keys("orders-orders-db")).toEqual(["timeoutMs", "retries", "retryDelayMs"]);
    // A Gateway's Request timeout is how long it waits for the parts behind it.
    expect(studioLinkTimeLimits(design, "front-door-orders")).toEqual({
      fields: [
        expect.objectContaining({ key: "retries" }),
        expect.objectContaining({ key: "retryDelayMs" }),
      ],
      saidElsewhere: { key: "timeoutMs", by: "Front door's Request timeout" },
    });
    expect(keys("orders-jobs")).toBeUndefined();
    expect(studioLinkTimeLimitRefusal(design, "orders-jobs")).toBe(
      "Only a request (Request / response) has time limits: an asynchronous link sends and moves on.",
    );
    expect(studioLinkTimeLimitRefusal(design, "payments-hooks")).toBe(
      "Payments is an outside party: how long it waits and whether it tries again are not the design's to set. Say them in a note.",
    );
  });

  it("are set, changed and cleared through the link's settings, and kept with its channel role", () => {
    let design = shop();
    design = run(design, limit(design, "orders-payments", { timeoutMs: 2000 }));
    expect(settingsOf(design, "orders-payments")).toEqual({ timeoutMs: 2000 });
    design = run(
      design,
      limit(design, "orders-payments", { timeoutMs: 2000, retries: 2, retryDelayMs: 200 }),
    );
    expect(settingsOf(design, "orders-payments")).toEqual({
      timeoutMs: 2000,
      retry: { mode: "fixed", attempts: 2, delayMs: 200 },
    });
    design = run(design, limit(design, "orders-payments", { timeoutMs: 2000, retries: 0 }));
    expect(settingsOf(design, "orders-payments")).toEqual({
      timeoutMs: 2000,
      retry: { mode: "none" },
    });
    design = run(design, limit(design, "orders-payments", {}));
    expect(settingsOf(design, "orders-payments")).toEqual({});
    // A query waits as a call does: a database link takes them too.
    design = run(design, limit(design, "orders-orders-db", { timeoutMs: 500, retries: 1 }));
    expect(settingsOf(design, "orders-orders-db")).toEqual({
      timeoutMs: 500,
      retry: { mode: "fixed", attempts: 1 },
    });
    expect(validateStudio(design).filter((item) => item.severity !== "warning")).toEqual([]);
  });

  it("are refused where the link takes none, or where the caller's settings say them", () => {
    const design = shop();
    const refusal = (command: StudioCommand) => {
      try {
        buildSupportedAuthoringCommand(design, command, installedSupport);
      } catch (error) {
        return (error as Error).message;
      }
      return undefined;
    };
    expect(refusal(limit(design, "front-door-orders", { timeoutMs: 3000 }))).toBe(
      "How long this link's caller waits is Front door's Request timeout; set it there.",
    );
    expect(refusal(limit(design, "front-door-orders", { retries: 1 }))).toBeUndefined();
    expect(refusal(limit(design, "payments-hooks", { retries: 1 }))).toContain(
      "Payments is an outside party",
    );
    expect(refusal(limit(design, "orders-jobs", { timeoutMs: 100 }))).toContain(
      "an asynchronous link sends and moves on",
    );
    // A wait between tries goes only with tries: none is stored without it.
    expect(
      studioLinkSettingsWith(settingsOf(design, "orders-payments"), {
        retries: 0,
        retryDelayMs: 100,
      }),
    ).toEqual({ retry: { mode: "none" } });
    expect(
      refusal({
        type: "editConnection",
        connection: "orders-jobs",
        settings: { channelUse: "consume" },
      }),
    ).toBe("A link's publish or consume role follows from its two ends; it is not edited.");
    expect(
      refusal({
        type: "editConnection",
        connection: "orders-payments",
        planned: { protocol: "gRPC" },
      } as StudioCommand),
    ).toBe(
      "A link's protocol, interaction and security follow from its two ends; only its action label and its time limits are edited.",
    );
  });

  it("read a retry saved as unspecified as nothing said", () => {
    const settings: StudioConnectionSettings = { retry: { mode: "unspecified" } };
    expect(studioLinkSettingValues(settings)).toEqual({});
    expect(studioLinkSettingsWith(settings, { timeoutMs: 100 })).toEqual({ timeoutMs: 100 });
  });

  it("are quoted by the questions about the call, served and printed for builders", () => {
    let design = shop();
    design = run(
      design,
      limit(design, "orders-payments", { timeoutMs: 2000, retries: 2, retryDelayMs: 200 }),
    );
    design = run(design, limit(design, "front-door-orders", { retries: 1 }));
    const questions = new Map(designQuestions(design).map((item) => [item.key, item]));
    expect(questions.get("outside-call@orders+payments")?.known).toContain(
      "Orders waits 2000 ms for Payments",
    );
    expect(questions.get("outside-repeat@orders+payments")?.known).toEqual(
      expect.arrayContaining([
        "further attempts allowed from Orders to Payments: 2",
        "Orders waits 200 ms between tries to Payments",
      ]),
    );
    expect(questions.get("gateway-wait-and-resend@front-door+orders")?.known).toContain(
      "Front door sends a failed request to Orders again up to 1 more times",
    );
    // Two links in a row that both try again: which one does is asked.
    expect(questions.get("retry-layer@orders+front-door+payments")?.state).toBe("open");
    const blueprint = designBlueprint(design);
    expect(blueprint.connections.find((item) => item.id === "orders-payments")).toMatchObject({
      timeoutMs: 2000,
      retry: { mode: "fixed", attempts: 2, delayMs: 200 },
    });
    const page = designNotesMarkdown(blueprint);
    expect(page).toContain(
      "Time limits: Timeout: 2000 ms. Tries again: up to 2 more times, 200 ms apart.",
    );
    expect(page).toContain("Time limits: Tries again: up to 1 more time.");
  });
});
