import { buildSupportedAuthoringCommand, installedSupport } from "@munkee/spec";

/** The mouse's commands, checked against the same installed support as chat's. */
export const buildEditorCommand = (
  design: Parameters<typeof buildSupportedAuthoringCommand>[0],
  command: Parameters<typeof buildSupportedAuthoringCommand>[1],
) => buildSupportedAuthoringCommand(design, command, installedSupport);
