/**
 * A link's own time limits: how long the caller waits on that link (Timeout), whether it tries
 * again and how often (Tries again), and how long it waits between tries (Wait between tries).
 * They are kept on the link's studio binding as `timeoutMs` and `retry` (`studioRetrySchema`):
 * Tries again 0 is `{ mode: "none" }`, a number N is `{ mode: "fixed", attempts: N }` with
 * `delayMs` when the wait is given. A link carries them where it is a request (Request /
 * response) from a tile the design runs (an application or the CDN), and where the caller's own
 * settings don't already say them: a Gateway's Request timeout is how long it waits for the parts
 * behind it, so its links take Tries again only. A link from an External API is the outside
 * party's call, a queue's link into its database is no call, and an asynchronous link sends and
 * moves on; none of them takes these. Each is unset until the designer says, and clearable.
 */
import type { DesignDocument } from "./design.ts";
import { studioLinkRole } from "./studio-links.ts";
import {
  type StudioConnectionSettings,
  type StudioKind,
  studioLimits,
  studioRetrySchema,
} from "./studio-model.ts";

export const studioLinkSettingKeys = ["timeoutMs", "retries", "retryDelayMs"] as const;
export type StudioLinkSettingKey = (typeof studioLinkSettingKeys)[number];
/** A link time limit as the inspector and chat show it: a whole number in a range. */
export type StudioLinkSettingField = {
  key: StudioLinkSettingKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  help: string;
  /** Shown and kept only while Tries again is above 0 (Wait between tries). */
  withRetries?: true;
};
export const studioLinkSettingFields: readonly StudioLinkSettingField[] = [
  {
    key: "timeoutMs",
    label: "Timeout",
    unit: "ms",
    ...studioLimits.timeoutMs,
    help: "How long the caller waits for an answer on this link before it gives up.",
  },
  {
    key: "retries",
    label: "Tries again",
    unit: "times",
    min: 0,
    max: studioLimits.attempts.max,
    help: "How many more times the caller sends a request on this link that failed or timed out; 0 for never.",
  },
  {
    key: "retryDelayMs",
    label: "Wait between tries",
    unit: "ms",
    ...studioLimits.delayMs,
    help: "How long the caller waits before it tries again.",
    withRetries: true,
  },
];

/** A link's time limits as the fields read them; each absent while the design doesn't say. */
export type StudioLinkSettingValues = Partial<Record<StudioLinkSettingKey, number>>;
export function studioLinkSettingValues(
  settings: StudioConnectionSettings | undefined,
): StudioLinkSettingValues {
  const retry = settings?.retry;
  return {
    ...(settings?.timeoutMs !== undefined && { timeoutMs: settings.timeoutMs }),
    ...(retry?.mode === "none" && { retries: 0 }),
    ...(retry?.mode === "fixed" && {
      retries: retry.attempts,
      ...(retry.delayMs !== undefined && { retryDelayMs: retry.delayMs }),
    }),
  };
}
/**
 * The link's settings with these time limits (an absent one is cleared): the rest of its settings
 * (its channel role) are kept. Wait between tries goes only with Tries again above 0.
 */
export function studioLinkSettingsWith(
  settings: StudioConnectionSettings | undefined,
  values: StudioLinkSettingValues,
): StudioConnectionSettings {
  const { timeoutMs: _timeout, retry: _retry, ...rest } = settings ?? {};
  const retries = values.retries;
  const retry =
    retries === undefined
      ? undefined
      : retries === 0
        ? { mode: "none" as const }
        : {
            mode: "fixed" as const,
            attempts: retries,
            ...(values.retryDelayMs !== undefined && { delayMs: values.retryDelayMs }),
          };
  return {
    ...rest,
    ...(values.timeoutMs !== undefined && { timeoutMs: values.timeoutMs }),
    ...(retry && { retry: studioRetrySchema.parse(retry) }),
  };
}

/** Which of a link's time limits the design can set, and what says the others. */
export type StudioLinkTimeLimits = {
  fields: readonly StudioLinkSettingField[];
  /** A time limit the caller's own settings say instead, in words. */
  saidElsewhere?: { key: StudioLinkSettingKey; by: string; value?: number };
};

/** Why a link takes no time limits, in plain words, or undefined when it takes some. */
export function studioLinkTimeLimitRefusal(
  design: DesignDocument,
  connection: string,
): string | undefined {
  const link = design.connections.find((item) => item.id === connection);
  if (!link) return `There is no link "${connection}".`;
  const kindOf = (id: string) =>
    design.architecture?.studio?.elements.find((row) => row.element === id)?.settings.kind;
  const name = (id: string) => design.elements.find((item) => item.id === id)?.name ?? id;
  const source: StudioKind | undefined = kindOf(link.from.element);
  const role = source && studioLinkRole(source);
  if (role === "external")
    return `${name(link.from.element)} is an outside party: how long it waits and whether it tries again are not the design's to set. Say them in a note.`;
  if (role === "queue")
    return `${name(link.from.element)} is kept in ${name(link.to.element)}: the link is no call, so it has no time limits.`;
  if (role !== "application" && role !== "cdn") return "Only a tile's call has time limits.";
  if (link.planned.interaction !== "Request / response")
    return "Only a request (Request / response) has time limits: an asynchronous link sends and moves on.";
  return undefined;
}

/**
 * The time limits a link takes (`studioLinkSettingFields`), or undefined when it takes none
 * (`studioLinkTimeLimitRefusal`). A Gateway's links take no Timeout: its Request timeout says how
 * long it waits for the parts behind it.
 */
export function studioLinkTimeLimits(
  design: DesignDocument,
  connection: string,
): StudioLinkTimeLimits | undefined {
  if (studioLinkTimeLimitRefusal(design, connection)) return undefined;
  const link = design.connections.find((item) => item.id === connection);
  const caller = design.architecture?.studio?.elements.find(
    (row) => row.element === link?.from.element,
  );
  if (caller?.settings.kind !== "gateway") return { fields: studioLinkSettingFields };
  const name = design.elements.find((item) => item.id === caller.element)?.name ?? caller.element;
  const value = caller.settings.requestTimeoutMs;
  return {
    fields: studioLinkSettingFields.filter((field) => field.key !== "timeoutMs"),
    saidElsewhere: {
      key: "timeoutMs",
      by: `${name}'s Request timeout`,
      ...(value !== undefined && { value }),
    },
  };
}
