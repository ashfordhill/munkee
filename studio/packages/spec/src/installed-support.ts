/**
 * The template support the mouse and chat offer: which templates, settings and callables count
 * as installed. A fixed copy of what the retired code generator's registry reported, kept so the
 * catalogue's rules stay as they were; nothing here generates code.
 */
import type { GenerationInstalledSupport } from "./generation-support.ts";
import data from "./installed-support.json" with { type: "json" };

export const installedSupport = data as unknown as GenerationInstalledSupport;
