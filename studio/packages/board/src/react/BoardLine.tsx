// Ported from automation-illustrator src/board/routing/FlowArrow.tsx (0803c4a).
// One line: the ELK route from the shown layout (a right-angle fallback until ELK has routed
// it), solid or dashed, a 44px hit band, and an optional chip at the rect ELK kept clear for it.
// The dashes are drawn per segment with their phase locked to the world, so shared trunks keep
// the same gaps. The selected line, and the selected tile's own lines, take the selection colour.
//
// Changes from automation-illustrator: no restitch preview, stretch, insert hover or label editor;
// a right-click goes to the board's caller (`onLineMenu`), which draws its own menu. The chip holds
// caller content (an icon) instead of condition text.
import { BaseEdge, type Edge, EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import type { CSSProperties, ReactNode } from "react";
import type { Point } from "../layout/metrics.ts";
import {
  DASH_GAP,
  DASH_LENGTH,
  DASH_PERIOD,
  orthogonalPolyline,
  pathLength,
  pointAtLength,
  polylineDrawSegments,
  polylineToSvg,
} from "../layout/polyline.ts";
import { useBoardContext } from "./context.ts";
import { directionArrow } from "./directionArrow.ts";
import {
  WIRE_BEADS,
  WIRE_EDGE_WIDTH,
  WIRE_HEAD_EDGE,
  WIRE_HEAD_FILL,
  WIRE_HIT_WIDTH,
  WIRE_WIDTH,
  wireArt,
} from "./wirePath.ts";

/** The invisible hit band, wider than the drawn stroke. */
export const LINE_HIT_WIDTH = 44;
export const LINE_WIDTH = 2.75;
export const LINE_WIDTH_SELECTED = 4;

/** A wire's colour in each theme, and its outline's; without `edge` the outline is the wire ink. */
export type WireTone = { light: string; dark: string; edge?: { light: string; dark: string } };

/** A wire's or a dot's colour variables (`board.css`). */
export function wireVars(tone: WireTone): CSSProperties {
  return {
    "--wire-light": tone.light,
    "--wire-dark": tone.dark,
    ...(tone.edge && { "--wire-edge-light": tone.edge.light, "--wire-edge-dark": tone.edge.dark }),
  } as CSSProperties;
}

export type BoardLineData = {
  dashed: boolean;
  directed?: boolean;
  /** A line into or out of the selected tile: the selection colour at the normal width. */
  linked?: boolean;
  /** Accessible name of the line and its chip; never drawn. */
  label?: string;
  chip?: ReactNode;
  /** A mark at its middle, outside the layout (`LineSpec.mark`). */
  mark?: ReactNode;
  bridges?: Point[][];
  wire?: WireTone;
  /** The pointer is over another tile or end: this wire fades. */
  faded?: boolean;
  /** Board-owned frame/port coordinates; independent of React Flow's DOM handle measurement. */
  anchors?: { source: Point; target: Point };
};

export type BoardLineEdge = Edge<BoardLineData, "line">;

export function BoardLine({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  selected,
  data,
}: EdgeProps<BoardLineEdge>) {
  const { layout, selectLine } = useBoardContext();
  const dashed = Boolean(data?.dashed);
  const route = layout?.routes[id];
  const points =
    route && route.length >= 2 ? route : orthogonalPolyline(sourceX, sourceY, targetX, targetY);
  const path = polylineToSvg(points);
  const width = selected ? LINE_WIDTH_SELECTED : LINE_WIDTH;
  const ink = selected || data?.linked ? "var(--board-select)" : "var(--board-line)";
  const segments = dashed ? polylineDrawSegments(points, DASH_PERIOD) : [];
  const arrow = data?.directed ? directionArrow(points) : undefined;

  const rect = layout?.chips[id];
  const mid = pointAtLength(points, pathLength(points) / 2);
  const chip = rect
    ? { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, w: rect.w, h: rect.h }
    : { x: mid.x, y: mid.y, w: undefined, h: undefined };

  const chipNode = data?.chip ? (
    <EdgeLabelRenderer>
      <button
        type="button"
        className="board-chip nopan nowheel"
        data-selected={selected || undefined}
        aria-label={data.label}
        tabIndex={-1}
        style={{
          transform: `translate(-50%, -50%) translate(${chip.x}px, ${chip.y}px)`,
          width: chip.w,
          height: chip.h,
        }}
        onClick={(event) => {
          event.stopPropagation();
          selectLine(id);
        }}
      >
        {data.chip}
      </button>
    </EdgeLabelRenderer>
  ) : null;

  // Beside a chip the mark sits at the chip's corner; otherwise at the line's middle.
  const markAt = rect ? { x: rect.x + rect.w, y: rect.y } : mid;
  const markNode = data?.mark ? (
    <EdgeLabelRenderer>
      <span
        className="board-line-mark"
        data-selected={selected || undefined}
        style={{ transform: `translate(-50%, -50%) translate(${markAt.x}px, ${markAt.y}px)` }}
      >
        {data.mark}
      </span>
    </EdgeLabelRenderer>
  ) : null;

  if (data?.wire) {
    const art = wireArt(
      points,
      data.anchors?.source ?? { x: sourceX, y: sourceY },
      Boolean(data.directed),
    );
    const edge = selected || data.linked ? "var(--board-select)" : "var(--wire-edge)";
    const beads = dashed ? WIRE_BEADS : undefined;
    const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
    return (
      <>
        <g className="board-wire" data-faded={data.faded || undefined} style={wireVars(data.wire)}>
          <path
            className="board-wire-edge"
            d={art.body}
            fill="none"
            pointerEvents="none"
            style={{
              stroke: edge,
              strokeWidth: selected ? WIRE_EDGE_WIDTH + 2 : WIRE_EDGE_WIDTH,
              strokeDasharray: beads,
              ...round,
            }}
          />
          <path
            className="board-wire-fill"
            d={art.body}
            fill="none"
            pointerEvents="none"
            style={{ strokeWidth: WIRE_WIDTH, strokeDasharray: beads, ...round }}
          />
          {art.head ? (
            <>
              <path
                className="board-line-arrow"
                d={art.head}
                pointerEvents="none"
                style={{
                  stroke: edge,
                  fill: edge,
                  strokeWidth: WIRE_HEAD_EDGE,
                  strokeLinejoin: "round",
                }}
              />
              <path
                className="board-wire-head"
                d={art.head}
                pointerEvents="none"
                style={{ strokeWidth: WIRE_HEAD_FILL, strokeLinejoin: "round" }}
              />
            </>
          ) : null}
        </g>
        <BaseEdge
          id={id}
          path={art.body}
          className={dashed ? "board-line is-dashed" : "board-line"}
          interactionWidth={WIRE_HIT_WIDTH}
          style={{ stroke: "transparent", strokeWidth: WIRE_EDGE_WIDTH }}
        />
        {chipNode}
        {markNode}
      </>
    );
  }

  return (
    <>
      {data?.bridges?.map((bridge) => (
        <path
          key={polylineToSvg(bridge)}
          className="board-line-crossing"
          d={polylineToSvg(bridge)}
          fill="none"
          pointerEvents="none"
          style={{ stroke: "var(--board-paper)", strokeWidth: width + 8 }}
        />
      ))}
      <BaseEdge
        id={id}
        path={path}
        className={dashed ? "board-line is-dashed" : "board-line"}
        interactionWidth={LINE_HIT_WIDTH}
        style={{
          stroke: dashed ? "transparent" : ink,
          strokeWidth: width,
          strokeLinecap: "butt",
          strokeLinejoin: "miter",
        }}
      />
      {segments.map((seg) => (
        <path
          key={`${seg.x1},${seg.y1},${seg.x2},${seg.y2}`}
          className="board-line-dash"
          d={`M ${seg.x1} ${seg.y1} L ${seg.x2} ${seg.y2}`}
          fill="none"
          pointerEvents="none"
          style={{
            stroke: ink,
            strokeWidth: width,
            strokeDasharray: `${DASH_LENGTH} ${DASH_GAP}`,
            strokeDashoffset: seg.dashOffset,
            strokeLinecap: "butt",
          }}
        />
      ))}
      {arrow ? (
        <path
          className="board-line-arrow"
          d={arrow}
          fill="none"
          pointerEvents="none"
          style={{ stroke: ink, strokeWidth: width, strokeLinejoin: "miter" }}
        />
      ) : null}
      {chipNode}
      {markNode}
    </>
  );
}
