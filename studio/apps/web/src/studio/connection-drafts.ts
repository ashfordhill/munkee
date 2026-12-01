import {
  type DesignDocument,
  studioLimits,
  studioLinkSettingFields,
  studioLinkSettingsWith,
  studioLinkSettingValues,
  studioLinkTimeLimits,
} from "@munkee/spec";
import type { DraftErrors, DraftSpec, DraftValues } from "../project/form-drafts.ts";
import { buildEditorCommand } from "./editor-command.ts";

/** A time limit's draft path ("settings.timeoutMs", "settings.retries", "settings.retryDelayMs"). */
export const linkSettingPath = (key: string) => `settings.${key}`;

/** The time limits in a draft, each absent while the field is empty. */
function draftLimits(values: DraftValues) {
  return Object.fromEntries(
    studioLinkSettingFields.flatMap((field) => {
      const value = values[linkSettingPath(field.key)];
      return value === undefined ? [] : [[field.key, value]];
    }),
  ) as Partial<Record<(typeof studioLinkSettingFields)[number]["key"], number>>;
}

/**
 * A link's form: its action label and the time limits it takes (`studioLinkTimeLimits`): Timeout,
 * Tries again, and Wait between tries while Tries again is above 0. Its protocol, interaction,
 * security and channel role follow from its ends and are not edited here.
 */
export function connectionSpec(
  projectId: string,
  id: string,
  design: DesignDocument,
): DraftSpec | undefined {
  const read: DraftSpec["read"] = (current) => {
    const connection = current.connections.find((item) => item.id === id);
    const binding = current.architecture?.studio?.connections.find(
      (item) => item.connection === id,
    );
    if (!connection?.planned || !binding) return;
    const limits = studioLinkSettingValues(binding.settings);
    return {
      "planned.label": connection.planned.label,
      ...Object.fromEntries(
        Object.entries(limits).map(([key, value]) => [linkSettingPath(key), value]),
      ),
    };
  };
  const initial = read(design);
  if (!initial) return;
  return {
    projectId,
    target: `connection:${id}`,
    definition: "connection@1",
    label: String(initial["planned.label"]),
    read,
    validate(values) {
      const errors: DraftErrors = {};
      const action = values["planned.label"];
      if (typeof action !== "string" || !action.trim()) errors["planned.label"] = "Enter an action";
      else if (action.length > studioLimits.action && action !== initial["planned.label"])
        errors["planned.label"] = `Use ${studioLimits.action} characters or fewer`;
      for (const field of studioLinkSettingFields) {
        const path = linkSettingPath(field.key);
        const value = values[path];
        if (value === undefined) continue;
        if (
          typeof value !== "number" ||
          !Number.isInteger(value) ||
          value < field.min ||
          value > field.max
        )
          errors[path] = `Enter a whole number from ${field.min} to ${field.max}`;
      }
      const limits = draftLimits(values);
      if (limits.retryDelayMs !== undefined && !limits.retries)
        errors[linkSettingPath("retryDelayMs")] = "Goes with Tries again above 0";
      return errors;
    },
    build(current, values, paths) {
      const label = paths.includes("planned.label") ? String(values["planned.label"]) : undefined;
      const settings = current.architecture?.studio?.connections.find(
        (item) => item.connection === id,
      )?.settings;
      const limits = studioLinkTimeLimits(current, id);
      const changed = paths.some((path) => path.startsWith("settings."));
      return buildEditorCommand(current, {
        type: "editConnection",
        connection: id,
        ...(label !== undefined && { planned: { label } }),
        ...(changed &&
          limits && { settings: studioLinkSettingsWith(settings, draftLimits(values)) }),
      }).ops;
    },
  };
}

/**
 * One draft change for a time limit: Tries again set to 0 or cleared clears Wait between tries,
 * as chat does.
 */
export function linkSettingChange(path: string, value: number | undefined): DraftValues {
  return {
    [path]: value,
    ...(path === linkSettingPath("retries") &&
      !value && { [linkSettingPath("retryDelayMs")]: undefined }),
  };
}
