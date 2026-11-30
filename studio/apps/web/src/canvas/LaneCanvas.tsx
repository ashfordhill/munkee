// The lane canvas: the design's lane graph (`laneGraph`) on the board. The actor, its actions and
// every tile become board tiles; the user's lines to its actions, the entries and connections
// become directed wires, beaded only when that relationship is asynchronous. The pointer over a
// tile picks out its wires, and over a module's row that module's (`ends`). Lines carry no words;
// their accessible names say what they join. The selected tile's tabs come from `creation`, the
// removal's confirmation from `removal`, and connect mode's rules and new links from `connect`. A
// right-click on a tile or a line goes to `onTileMenu` or `onLineMenu`, which open the
// workspace's menu (`CanvasMenu.tsx`); a line's is its canonical relationship. A tile or action
// with a design warning carries a mark (`Warnings.tsx`). Every tile and container shows its kind
// label (`studioKindLabel`: a message channel's is Queue or Topic, by its mode) and the products,
// engines or providers it names, listed or typed (`studioTileProducts`: a line of their own on a
// tile, after the kind on a container's header), and a tile that can take modules
// (`moduleKinds`) has the host colour on its band (`host`).
// Every tile and line carries its lane band (`laneLayoutInput`), so the board stacks download,
// shared and upload.
//
// The Detailed view (`detailedView`) draws each module host as a container of its modules
// (`ContainerTile`) and each module's links from or into its row; every other tile and line is as
// in the Simple view, whose output this view never changes. One relationship may be drawn as
// several lines there. The workspace only ever sees canonical relationships: a clicked or
// right-clicked drawn line maps to its connection (`canonicalLine`), and a selected connection
// shows all of its drawn lines, the clicked one as the board's selected line (`drawnSelection`).
// The board keeps each view's layout hints apart (`view`).
//
// A container's rows are its modules (`ModuleRows`): clicking one opens that module in the
// inspector (`onOpenModule`). In Pointer mode every container that can take modules has a `+` in
// its footer, and in the Simple view the selected tile has one in its corner (`BoardModuleAdding`
// from `adding`): it opens the tile's module menu. While a module is open its host stays
// selected, with its link tab, but only the module's own drawn lines take the selection colour
// (the board's `selectedTileLines` and `highlighted`), and only its row is marked. A row's port
// mark turns blue with its line, whatever selected it. In the Simple view an open module only
// keeps its host selected.
//
// In Connect mode a row's dot is a drag source of its own (connect mode's rules take module IDs
// too). In either mode a right-click on a module's drawn line also hands the workspace the module
// link it draws (`disconnect`), whose menu item disconnects that link and leaves the tiles' link,
// and a right-click on a loader arrow goes to `onLoaderMenu`.
import {
  Board,
  type BoardHandle,
  type BoardMode,
  type BoardProps,
  type ConnectRules,
  type LineSpec,
  type Point,
  type TileSpec,
} from "@munkee/board";
import {
  type DesignDocument,
  LANE_ACTOR,
  type LaneGraph,
  laneActionName,
  moduleKinds,
  notedPieces,
  studioKindLabel,
  studioTileLabel,
  studioTileProducts,
  studioWarnings,
} from "@munkee/spec";
import { type Ref, useMemo, useState } from "react";
import type { CanvasView } from "../studio/preferences.ts";
import { growthMarksOf, openCounts } from "../studio/question-drafts.ts";
import { detailedView } from "./detailedView.ts";
import { layoutEngine } from "./elk.ts";
import { LineLegend } from "./LineLegend.tsx";
import { laneLayoutInput } from "./laneLayout.ts";
import { BoardModuleAdding, type ModuleAdding } from "./ModuleMenu.tsx";
import { NoteMark } from "./NoteMark.tsx";
import { QuestionMark } from "./QuestionMark.tsx";
import { canonicalLine, drawnSelection, type WorkspaceSelection } from "./selection.ts";
import { ActionTile } from "./tiles/ActionTile.tsx";
import { ACTOR_NAME, ActorTile } from "./tiles/ActorTile.tsx";
import { ContainerTile, ModuleRows } from "./tiles/ContainerTile.tsx";
import { Tile, tileShape } from "./tiles/Tile.tsx";
import { wireStep, wireTone } from "./wireColours.ts";
import "./canvas.css";

/** A tile's, action's or the user's name on the canvas. */
export function laneNodeName(design: DesignDocument, graph: LaneGraph, id: string): string {
  if (id === LANE_ACTOR) return ACTOR_NAME;
  const lane = graph.nodes.find((node) => node.id === id)?.action;
  if (lane) return laneActionName(design, lane) ?? id;
  return design.elements.find((element) => element.id === id)?.name ?? id;
}

export function LaneCanvas({
  design,
  graph,
  wires,
  view,
  selected,
  mode,
  onSelectTile,
  onSelectLine,
  onOpenModule,
  onClear,
  creation,
  removal,
  connect,
  onTileMenu,
  onLineMenu,
  onLoaderMenu,
  adding,
  ref,
}: {
  design: DesignDocument;
  /** `laneGraph(design)`. */
  graph: LaneGraph;
  /** Colour slot per sending tile (`assignWireSlots`). */
  wires: Readonly<Record<string, number>>;
  view: CanvasView;
  /**
   * A tile (with its open module, if any), or a canonical relationship (never a Detailed view's
   * drawn line).
   */
  selected: WorkspaceSelection;
  mode: BoardMode;
  onSelectTile: (id: string) => void;
  onSelectLine: (id: string) => void;
  /** A module's row was clicked (Detailed view): select its host with the module open. */
  onOpenModule: (host: string, module: string) => void;
  onClear: () => void;
  /** Tabs and fans for the selected tile (`useLaneCreation`). */
  creation?: Pick<BoardProps, "tabs" | "onPick">;
  /** The removal's confirmation (`useLaneRemoval`). */
  removal?: Pick<BoardProps, "hud">;
  /** Connect mode's allowed ends, refusals and new links (`useLaneConnect`). */
  connect?: ConnectRules;
  /** A right-click on a tile, action or the user, at the pointer (client pixels). */
  onTileMenu?: (tile: string, at: Point) => void;
  /**
   * A right-click on a line: its canonical relationship, the pointer and, in the Detailed view,
   * the module link that drawn line shows, if any.
   */
  onLineMenu?: (line: string, at: Point, disconnect?: { link: string; label: string }) => void;
  /** A right-click on a loader arrow (Detailed view): its module link and its label. */
  onLoaderMenu?: (link: string, label: string, at: Point) => void;
  /** The tiles' module menus and the pick, for the `+` (Pointer mode only). */
  adding?: ModuleAdding;
  ref?: Ref<BoardHandle>;
}) {
  const { tiles, lines, warnings, containerLabel, wire, slot, notes, asked, lineMark, marked } =
    useMemo(() => {
      const notes = notedPieces(design);
      const counts = openCounts(design);
      const asked = (place: string) => counts.get(place);
      const allMarks = growthMarksOf(design);
      const marked = (tile: string) => {
        const here = allMarks.filter((item) => item.tile === tile);
        return here.length ? here : undefined;
      };
      const lineMark = (id: string) => {
        const noted = notes.links.has(id);
        const count = asked(`link:${id}`);
        return noted || count
          ? {
              mark: (
                <span className="lane-line-marks">
                  <NoteMark noted={noted} inline />
                  <QuestionMark count={count} inline />
                </span>
              ),
            }
          : {};
      };
      const name = (id: string) => laneNodeName(design, graph, id);
      // A tile's colour slot; the user and the actions have none and are slate.
      const laneNodes = new Set(
        graph.nodes.filter((node) => node.id === LANE_ACTOR || node.action).map((node) => node.id),
      );
      const slot = (tile: string) => (laneNodes.has(tile) ? undefined : (wires[tile] ?? 0));
      const sends = new Set(graph.edges.map((edge) => edge.source));
      const wire = (tile: string) => (rank: number, of: number) =>
        wireTone(slot(tile), (wireStep(rank, of) + 0.5) / of);
      const dot = (tile: string) => (sends.has(tile) ? { dot: wireTone(slot(tile), 0.5) } : {});
      const settings = new Map(
        design.architecture?.studio?.elements.map((row) => [row.element, row.settings]),
      );
      // A plain tile has a line for its kind and one for its products; a container's header joins
      // them on its kind line.
      const kindLabel = (id: string) => {
        const found = settings.get(id);
        return found && studioKindLabel(found);
      };
      const productLabel = (id: string) => {
        const found = settings.get(id);
        return found ? studioTileProducts(found).join(" · ") || undefined : undefined;
      };
      const containerLabel = (id: string) => {
        const found = settings.get(id);
        return found && studioTileLabel(found);
      };
      const warnings = new Map<string, string[]>();
      for (const item of studioWarnings(design))
        warnings.set(item.node, [...(warnings.get(item.node) ?? []), item.message]);
      // One layout tile per node and one layout line per edge, in the graph's order.
      const input = laneLayoutInput(graph);
      const box = (i: number) => {
        const { w, h, band } = input.tiles[i] ?? { w: 0, h: 0 };
        return { w, h, ...(band !== undefined && { band }) };
      };
      const tiles: TileSpec[] = graph.nodes.map((node, i) =>
        node.id === LANE_ACTOR
          ? {
              id: node.id,
              ...box(i),
              ...dot(node.id),
              shape: "rect",
              label: ACTOR_NAME,
              content: <ActorTile noted={notes.design} questions={asked("design")} />,
            }
          : node.action
            ? {
                id: node.id,
                ...box(i),
                ...dot(node.id),
                shape: "rect",
                label: name(node.id),
                content: (
                  <ActionTile
                    lane={node.action}
                    name={name(node.id)}
                    warnings={warnings.get(node.id)}
                    noted={notes.actions.has(node.action)}
                  />
                ),
              }
            : {
                id: node.id,
                ...box(i),
                ...dot(node.id),
                shape: tileShape(node.kind),
                label: name(node.id),
                content: (
                  <Tile
                    id={node.id}
                    kind={node.kind}
                    name={name(node.id)}
                    label={kindLabel(node.id)}
                    product={productLabel(node.id)}
                    host={moduleKinds(design, node.id).length > 0}
                    warnings={warnings.get(node.id)}
                    noted={notes.tiles.has(node.id)}
                    questions={asked(`tile:${node.id}`)}
                    marks={marked(node.id)}
                  />
                ),
              },
      );
      const lines: LineSpec[] = graph.edges.map((edge, i) => ({
        id: edge.id,
        source: edge.source,
        wire: wire(edge.source),
        target: edge.target,
        dashed: edge.dashed,
        directed: true,
        label: `${name(edge.source)} to ${name(edge.target)}`,
        detail: design.connections.find((item) => item.id === edge.id)?.planned.label,
        ...(input.lines[i]?.band !== undefined && { band: input.lines[i]?.band }),
        ...lineMark(edge.id),
      }));
      return {
        tiles,
        lines,
        warnings,
        containerLabel,
        wire,
        slot,
        notes,
        asked,
        lineMark,
        marked,
      };
    }, [design, graph, wires]);

  // The Detailed view: containers in place of module hosts, and the projection's lines.
  const detailed = useMemo(() => {
    if (view !== "detailed") return undefined;
    const projection = detailedView(design, graph, (id) => laneNodeName(design, graph, id));
    // Both are in node order; a container keeps its tile's ID, name and band.
    const detailedTiles = tiles.map((tile, i): TileSpec => {
      const box = projection.tiles[i];
      const container = projection.containers.get(tile.id);
      if (!box || !container) return tile;
      const { dot: _dot, ...plain } = tile;
      return {
        ...plain,
        w: box.w,
        h: box.h,
        ...(box.ports && { ports: box.ports }),
        shape: "rect",
        content: (
          <ContainerTile
            id={tile.id}
            wire={wireTone(slot(tile.id), 0.5)}
            kind={graph.nodes[i]?.kind}
            name={tile.label}
            label={containerLabel(tile.id)}
            rows={container.rows}
            loaders={container.loaders}
            addable={container.addable}
            warnings={warnings.get(tile.id)}
            noted={notes.tiles.has(tile.id)}
            notedModules={notes.modules}
            questions={asked(`tile:${tile.id}`)}
            moduleQuestions={(module) => asked(`module:${module}`)}
            marks={marked(tile.id)}
          />
        ),
      };
    });
    // A relationship drawn as several lines is one entry in Choose relationship (`group`).
    // A module's row is an end of its own: the pointer over it picks out only its wires.
    const detailedLines: LineSpec[] = projection.lines.map((line) => ({
      ...line,
      wire: wire(line.source),
      ends: {
        ...(line.sourceModule !== undefined && { source: line.sourceModule }),
        ...(line.targetModule !== undefined && { target: line.targetModule }),
      },
      group: line.connection,
      detail: design.connections.find((item) => item.id === line.connection)?.planned.label,
      // One mark per relationship: on its first drawn line.
      ...(projection.lines.find((other) => other.connection === line.connection) === line &&
        lineMark(line.connection)),
    }));
    return { projection, tiles: detailedTiles, lines: detailedLines };
  }, [
    view,
    design,
    graph,
    tiles,
    warnings,
    containerLabel,
    wire,
    slot,
    notes,
    asked,
    lineMark,
    marked,
  ]);

  // The drawn line last clicked, so it (not its first sibling) shows as the selected line.
  const [clicked, setClicked] = useState<string>();
  const drawn = useMemo(
    () => (detailed ? drawnSelection(detailed.projection, selected, clicked) : undefined),
    [detailed, selected, clicked],
  );
  const rows = useMemo(
    () => ({
      ...(drawn?.open !== undefined && { open: drawn.open }),
      lit: drawn?.lit ?? [],
      onOpen: onOpenModule,
      ...(onLoaderMenu && { onLoaderMenu }),
    }),
    [drawn, onOpenModule, onLoaderMenu],
  );
  const canonical = (line: string) =>
    detailed ? canonicalLine(detailed.projection.connectionOf, line) : line;
  // The `+`: every addable container's, and the selected tile's in the Simple view; none in
  // Connect mode.
  const boardAdding = useMemo(
    () => (adding && mode === "select" ? { ...adding, selected: selected.tile } : undefined),
    [adding, mode, selected.tile],
  );

  return (
    <div className="lane-canvas">
      <BoardModuleAdding value={boardAdding}>
        <ModuleRows value={rows}>
          <Board
            lanes
            ref={ref}
            tiles={detailed?.tiles ?? tiles}
            lines={detailed?.lines ?? lines}
            engine={layoutEngine}
            selected={drawn?.selected ?? selected}
            mode={mode}
            onSelectTile={onSelectTile}
            onSelectLine={(line) => {
              setClicked(line);
              onSelectLine(canonical(line));
            }}
            onClear={onClear}
            {...creation}
            {...(removal?.hud && { hud: removal.hud })}
            {...connect}
            {...(onTileMenu && { onTileMenu })}
            {...(onLineMenu && {
              onLineMenu: (line: string, at: Point) =>
                onLineMenu(
                  canonical(line),
                  at,
                  detailed?.projection.lines.find((item) => item.id === line)?.disconnect,
                ),
            })}
            view={view}
            {...(drawn && {
              highlighted: drawn.highlighted,
              selectedTileLines: drawn.selectedTileLines,
            })}
          />
        </ModuleRows>
      </BoardModuleAdding>
      <LineLegend />
    </div>
  );
}
