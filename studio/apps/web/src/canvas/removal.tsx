// Removal on the lane canvas, as in automation-illustrator: a tile's Remove tile (its right-click
// menu, `Workspace.tsx`) removes it and links its predecessors to its successors wherever the lane
// rules allow (`removeTile`). When that would cut tiles off, a panel at the bottom centre of the
// canvas lists them (marked on the board) with **Remove N tiles** and **Cancel**. An action's
// Remove action removes it with its entries (`removeAction`), unless that cuts tiles off; the user
// can't be removed, and neither can its line to an action. A line's Remove link removes that link
// (`removeLink`). Each removal is one batch and one undo step; a refusal goes to the studio notice
// in plain words. Afterwards the removed tile's first predecessor is selected (a removed line
// leaves nothing selected).
import { nextTileAfterRemoval, type TileHud } from "@munkee/board";
import {
  applyOperations,
  buildStudioCommand,
  type DesignDocument,
  designOperations,
  designOwnership,
  LANE_ACTOR,
  type LaneGraph,
  laneActionOf,
  laneGraph,
  laneRemoveActionRefusal,
  operationChanges,
  planRemoveTile,
  previewOwnership,
  type StudioCommand,
  studioDefinitions,
} from "@munkee/spec";
import { IconTrash } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useProject } from "../project/store.ts";
import { commitAction } from "../studio/actions.ts";
import { OperationChanges } from "../studio/OperationChanges.tsx";
import { OwnershipChanges } from "../studio/OwnershipChanges.tsx";
import { StudioIcon } from "../studio/StudioIcon.tsx";

type Removal = {
  /** Whether a tile can be removed: every tile and action, not the user. */
  removable: (tile: string) => boolean;
  /** Removes a tile or an action, through the confirmation when it takes other tiles. */
  onRemoveTile: (tile: string) => void;
  /** Removes a link (a connection or an entry); the user's line to an action goes with it. */
  onRemoveLine: (line: string) => void;
  /** The confirmation, while one is open. */
  hud?: TileHud;
};
type Pending = {
  tile: string;
  strands: string[];
  line?: string;
  revision: number;
  changes: ReturnType<typeof previewOwnership>["changes"];
  operationChanges: ReturnType<typeof operationChanges>;
};

export function useLaneRemoval({
  projectId,
  design,
  graph,
  tile,
  onRemoved,
}: {
  projectId: string;
  design: DesignDocument;
  graph: LaneGraph;
  /** The selected tile, if any, in either mode. */
  tile: string | undefined;
  /** A removal was saved; `next` is the tile to select, if any. */
  onRemoved: (next: string | undefined) => void;
}): Removal & { remove: (tile: string) => void } {
  const [pending, setPending] = useState<Pending>();
  // A confirmation belongs to its tile: selecting anything else drops it.
  const open = pending && (pending.line || pending.tile === tile) ? pending : undefined;
  useEffect(() => {
    if (pending && !pending.line && pending.tile !== tile) setPending(undefined);
  }, [pending, tile]);
  // Escape cancels it (optional; Cancel does the same).
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPending(undefined);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const commit = (id: string, strands: string[], revision?: number) => {
    setPending(undefined);
    const predecessors = graph.edges.filter((edge) => edge.target === id).map((e) => e.source);
    const successors = graph.edges.filter((edge) => edge.source === id).map((e) => e.target);
    void commitAction(projectId, (latest) => {
      if (revision !== undefined && latest.revision !== revision)
        throw new Error(
          "The design changed after the removal preview. Remove again to inspect the latest affected declarations.",
        );
      const lane = laneActionOf(id);
      if (lane) return buildStudioCommand(latest, { type: "removeAction", lane }).ops;
      return buildStudioCommand(latest, {
        type: "removeTile",
        tile: id,
        ...(strands.length > 0 && { alsoRemove: strands }),
      }).ops;
    }).then((ok) => {
      const latest = useProject.getState().loaded?.design;
      if (!ok || !latest) return;
      onRemoved(nextTileAfterRemoval(laneGraph(latest), predecessors, successors) ?? undefined);
    });
  };

  const effects = (command: StudioCommand) => {
    const result = applyOperations(design, buildStudioCommand(design, command).ops);
    if (!result.ok) throw new Error(result.errors.map((x) => x.message).join(" "));
    return {
      changes: previewOwnership(design, designOwnership(result.design)).changes,
      operationChanges: operationChanges(designOperations(design), designOperations(result.design)),
    };
  };
  const commitLine = (line: string, revision?: number) => {
    setPending(undefined);
    void commitAction(projectId, (latest) => {
      if (revision !== undefined && latest.revision !== revision)
        throw new Error(
          "The design changed after the removal preview. Preview this relationship removal again.",
        );
      return buildStudioCommand(latest, { type: "removeLink", link: line }).ops;
    }).then((ok) => {
      if (ok) onRemoved(undefined);
    });
  };
  const remove = (id: string) => {
    if (id === LANE_ACTOR) return;
    const lane = laneActionOf(id);
    if (lane) {
      const refusal = laneRemoveActionRefusal(design, lane);
      if (refusal) {
        useProject.getState().setNotice({ tone: "error", message: refusal });
        return;
      }
      try {
        const affected = effects({ type: "removeAction", lane });
        if (affected.changes.length || affected.operationChanges.length)
          setPending({ tile: id, strands: [], revision: design.revision, ...affected });
        else commit(id, []);
      } catch (error) {
        useProject.getState().setNotice({
          tone: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }
    const planned = planRemoveTile(design, id);
    if (!planned.ok) {
      useProject.getState().setNotice({ tone: "error", message: planned.message });
      return;
    }
    try {
      const affected = effects({
        type: "removeTile",
        tile: id,
        ...(planned.value.strands.length && { alsoRemove: planned.value.strands }),
      });
      if (
        planned.value.strands.length ||
        affected.changes.length ||
        affected.operationChanges.length
      )
        setPending({
          tile: id,
          strands: planned.value.strands,
          revision: design.revision,
          ...affected,
        });
      else commit(id, []);
    } catch (error) {
      useProject.getState().setNotice({
        tone: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return {
    remove,
    removable: (id) => id !== LANE_ACTOR,
    onRemoveTile: remove,
    onRemoveLine: (line) => {
      // The user's line to an action goes with the action (no menu); Delete leaves it too.
      if (graph.edges.find((edge) => edge.id === line)?.source === LANE_ACTOR) return;
      try {
        const affected = effects({ type: "removeLink", link: line });
        if (affected.changes.length || affected.operationChanges.length)
          setPending({
            tile: graph.edges.find((x) => x.id === line)?.source ?? LANE_ACTOR,
            strands: [],
            line,
            revision: design.revision,
            ...affected,
          });
        else commitLine(line);
      } catch (error) {
        useProject.getState().setNotice({
          tone: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    },
    ...(open && {
      hud: {
        tile: open.tile,
        marked: [open.tile, ...open.strands],
        content: (
          <RemoveConfirm
            design={design}
            graph={graph}
            pending={open}
            onConfirm={() =>
              open.line
                ? commitLine(open.line, open.revision)
                : commit(open.tile, open.strands, open.revision)
            }
            onCancel={() => setPending(undefined)}
          />
        ),
      },
    }),
  };
}

/** The tiles a removal takes with it (icon and name), with Remove N tiles and Cancel. */
function RemoveConfirm({
  design,
  graph,
  pending,
  onConfirm,
  onCancel,
}: {
  design: DesignDocument;
  graph: LaneGraph;
  pending: Pending;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Enter confirms, as in automation-illustrator; no scroll, so the board's camera stays put.
    confirm.current?.focus({ preventScroll: true });
  }, []);
  const name = (id: string) => design.elements.find((element) => element.id === id)?.name ?? id;
  const visual = (id: string) => {
    const kind = graph.nodes.find((node) => node.id === id)?.kind;
    return kind ? studioDefinitions[kind].visual : undefined;
  };
  const count = pending.strands.length + 1;
  return (
    <div
      className="lane-remove"
      role="dialog"
      aria-label={
        pending.line ? "Remove relationship declarations" : `Remove ${name(pending.tile)}`
      }
    >
      <p className="lane-remove-title">
        Removing {pending.line ? `relationship ${pending.line}` : name(pending.tile)} also removes
      </p>
      <ul className="lane-remove-list">
        {pending.strands.map((id) => (
          <li key={id} data-family={visual(id)?.color ?? "generic"}>
            <StudioIcon name={visual(id)?.icon} size={18} />
            {name(id)}
          </li>
        ))}
      </ul>
      {pending.changes.length ? (
        <details open>
          <summary>{pending.changes.length} affected ownership declarations</summary>
          <div className="lane-removal-declarations">
            <OwnershipChanges design={design} changes={pending.changes} />
          </div>
          <p>Unrelated custom requirements remain. One Undo restores this removal.</p>
        </details>
      ) : null}
      {pending.operationChanges.length ? (
        <details open>
          <summary>{pending.operationChanges.length} affected operation bindings</summary>
          <div className="lane-removal-declarations">
            <OperationChanges design={design} changes={pending.operationChanges} />
          </div>
          <p>One Undo restores this removal. Unrelated custom requirements remain.</p>
        </details>
      ) : null}
      <div className="lane-remove-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" ref={confirm} className="lane-remove-confirm" onClick={onConfirm}>
          <IconTrash size={16} aria-hidden />
          {pending.line ? "Remove relationship" : `Remove ${count} tiles`}
        </button>
      </div>
    </div>
  );
}
