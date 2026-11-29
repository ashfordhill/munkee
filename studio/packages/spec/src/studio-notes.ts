/**
 * Where a designer's note (`note.ts`) lives: the design's on its system, a tile's on its studio
 * binding, a module's on the module, a link's on its connection binding or its lane entry, and an
 * action's on the action. `setNote` (a studio command) writes one; these helpers read them.
 */
import { z } from "zod";
import type { DesignDocument } from "./design.ts";
import { idSchema } from "./ids.ts";
import { type StudioModel, studioLaneSchema } from "./studio-model.ts";

/** The piece a note belongs to. A link is a connection or a lane entry, by its ID. */
export const noteTargetSchema = z.union([
  z.literal("design"),
  z.strictObject({ tile: idSchema }),
  z.strictObject({ module: idSchema }),
  z.strictObject({ link: idSchema }),
  z.strictObject({ action: studioLaneSchema }),
]);
export type NoteTarget = z.infer<typeof noteTargetSchema>;

/** The stored object that holds the target's note, or why there is none, in plain words. */
export function noteHolder(
  design: DesignDocument,
  studio: StudioModel | undefined,
  target: Exclude<NoteTarget, "design">,
): { note?: string } | string {
  if ("tile" in target) {
    const binding = studio?.elements.find((item) => item.element === target.tile);
    if (binding) return binding;
    return design.elements.some((item) => item.id === target.tile)
      ? `Tile "${target.tile}" has no studio settings, so it can't hold a note.`
      : `There is no tile "${target.tile}".`;
  }
  if ("module" in target)
    return (
      studio?.components?.find((item) => item.id === target.module) ??
      `There is no module "${target.module}".`
    );
  if ("link" in target)
    return (
      studio?.connections.find((item) => item.connection === target.link) ??
      studio?.entries?.find((item) => item.id === target.link) ??
      `There is no link "${target.link}".`
    );
  return (
    studio?.actions?.find((item) => item.lane === target.action) ??
    `This design has no ${target.action} action.`
  );
}

/** The target's note, if it has one. */
export function designNote(design: DesignDocument, target: NoteTarget): string | undefined {
  if (target === "design") return design.architecture?.system.note;
  const holder = noteHolder(design, design.architecture?.studio, target);
  return typeof holder === "string" ? undefined : holder.note;
}

/** The IDs of the pieces that have a note, by kind, for the canvas's marks. */
export function notedPieces(design: DesignDocument) {
  const studio = design.architecture?.studio;
  const ids = <T>(items: readonly T[] | undefined, id: (item: T) => string) =>
    new Set((items ?? []).filter((item) => !!(item as { note?: string }).note).map(id));
  return {
    design: !!design.architecture?.system.note,
    tiles: ids(studio?.elements, (item) => item.element),
    modules: ids(studio?.components, (item) => item.id),
    links: new Set([
      ...ids(studio?.connections, (item) => item.connection),
      ...ids(studio?.entries, (item) => item.id),
    ]),
    actions: ids(studio?.actions, (item) => item.lane),
  };
}
