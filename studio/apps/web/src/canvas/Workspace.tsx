// The Design tab: the chat rail, the lane canvas and the inspector rail, with Export diagram, Undo,
// Redo and the rail toggles in the app header and Pointer, Connect, Fit and
// Detailed | Simple on the canvas
// (the mode is view state; the view is a per-project browser preference, Detailed by default;
// the selection carries across both). The selected tile's tabs add tiles (`creation.tsx`), and the
// `+` in a tile or in the inspector's Modules section adds modules (`ModuleMenu.tsx`, one
// command); a new tile or module opens with its name focused. Connect mode links tiles, and in the
// Detailed view modules, by dragging (`connect.ts`). In either mode a right-click opens a small
// menu at the pointer (`CanvasMenu.tsx`): a tile's **Remove tile**, an action's **Remove action**,
// a line's **Remove link** (`removal.tsx`), after its module link's own Disconnect item on a
// Detailed module line, and a loader arrow's **Disconnect** (`connect.ts`); the user and its lines
// to its actions have none. A new selection or revision closes it. Settings and modules are edited
// in the inspector (`TileInspector.tsx`), an action's name in its own (`ActionInspector`), and an
// entry's lane in its own (`EntrySummary`).
// The selection (`selection.ts`) is a tile or a line, and with a tile, its open module. A tile's or
// an action's Connections row selects the other end (`jump`) and puts the tile it left on the trail;
// while the trail has a tile, a Back to it heads the inspector (`back`). Opening or closing a module
// of the same tile keeps the trail; every other selection empties it.
import type { BoardHandle, BoardMode, Point } from "@munkee/board";
import {
  applyOperations,
  buildStudioCommand,
  type DesignDocument,
  designOperations,
  designOwnership,
  LANE_ACTOR,
  type LaneEdge,
  type LaneGraph,
  laneActionNode,
  laneActionOf,
  laneEntryRefusal,
  laneGraph,
  moduleKinds,
  operationChanges,
  ownerSelectionReference,
  type StudioComponentKind,
  type StudioLane,
  studioActionDefaults,
  studioDefinitions,
  studioKeptIn,
  studioLanes,
  studioWarnings,
} from "@munkee/spec";
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowLeft,
  IconArrowRight,
  IconDownload,
  IconFocusCentered,
  IconLayoutSidebarRight,
  IconLink,
  IconMessageCircle,
  IconMessageQuestion,
  IconPointer,
  IconX,
} from "@tabler/icons-react";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ChatPanel } from "../chat/ChatPanel.tsx";
import { ConfigurationDialog } from "../components/ConfigurationDialog.tsx";
import { formDrafts } from "../project/form-drafts.ts";
import { canRedo, canUndo, useProject } from "../project/store.ts";
import { ActionForm } from "../studio/ActionForm.tsx";
import { commitAction } from "../studio/actions.ts";
import { ConnectionForm } from "../studio/ConnectionForm.tsx";
import { DraftFeedback } from "../studio/DraftFeedback.tsx";
import { TargetInspector } from "../studio/InspectorForm.tsx";
import { NoteField } from "../studio/NoteField.tsx";
import { OperationChanges } from "../studio/OperationChanges.tsx";
import { type CanvasView, useStudioPreferences } from "../studio/preferences.ts";
import { OpenQuestions, openWords, QuestionList } from "../studio/QuestionList.tsx";
import { openCounts } from "../studio/question-drafts.ts";
import { StudioIcon } from "../studio/StudioIcon.tsx";
import "../studio/studio.css";
import { CanvasMenu, type CanvasMenuItem } from "./CanvasMenu.tsx";
import { useLaneConnect } from "./connect.ts";
import { startsSelected, useLaneCreation } from "./creation.tsx";
import { ExportDiagram } from "./ExportDiagram.tsx";
import { LaneCanvas, laneNodeName } from "./LaneCanvas.tsx";
import { LaneIcon, laneNames } from "./LaneIcon.tsx";
import { addModule, type ModuleAdding, moduleMenuGroups } from "./ModuleMenu.tsx";
import { RailResize } from "./RailResize.tsx";
import { useLaneRemoval } from "./removal.tsx";
import { SourceDiagnostics } from "./SourceDiagnostics.tsx";
import {
  followKeys,
  followSelection,
  followTrail,
  liveSelection,
  liveTrail,
  type WorkspaceSelection,
} from "./selection.ts";
import { dialogOpen, historyKey, inField } from "./shortcuts.ts";
import { ConnectionList, hasLines, LaneNodeIcon, TileInspector } from "./TileInspector.tsx";
import { WarningList } from "./Warnings.tsx";
import { assignWireSlots } from "./wireColours.ts";

type Loaded = NonNullable<ReturnType<typeof useProject.getState>["loaded"]>;

export function Workspace() {
  const loaded = useProject((state) => state.loaded);
  if (!loaded) return null;
  return <ProjectWorkspace key={loaded.project.id} loaded={loaded} />;
}

function ProjectWorkspace({ loaded }: { loaded: Loaded }) {
  useSyncExternalStore(formDrafts.subscribe, formDrafts.snapshot);
  const projectId = loaded.project.id;
  const hasDraft = formDrafts
    .forProject(projectId)
    .some(
      (entry) =>
        entry.flight || (entry.paths.size && !entry.problem && !Object.keys(entry.errors).length),
    );
  const historyBusy = useProject((state) => state.historyBusy);
  const failed = formDrafts.hasProblems(projectId);
  const undoable = useProject(canUndo);
  const redoable = useProject(canRedo);
  const notice = useProject((state) => state.notice);
  const [preferences, setPreferences] = useStudioPreferences(projectId);
  const [mode, setMode] = useState<BoardMode>("select");
  const graph = useMemo(() => laneGraph(loaded.design), [loaded.design]);
  // Each sending tile's colour slot, kept for life in this browser's preferences.
  const wireSlots = useMemo(() => {
    const tiles = new Set(graph.nodes.map((node) => node.id));
    const senders = graph.nodes
      .filter((node) => node.id !== LANE_ACTOR && !node.action)
      .filter((node) => graph.edges.some((edge) => edge.source === node.id))
      .map((node) => node.id);
    return assignWireSlots(preferences.wires, senders, tiles);
  }, [graph, preferences.wires]);
  useEffect(() => {
    if (JSON.stringify(wireSlots) === JSON.stringify(preferences.wires)) return;
    setPreferences((current) => ({ ...current, wires: wireSlots }));
  }, [wireSlots, preferences.wires, setPreferences]);
  const [pick, setPick] = useState<WorkspaceSelection>(() => startsSelected(graph));
  // The tiles the Connections rows left, oldest first: view state, never in the design or chat.
  const [kept, setTrail] = useState<readonly string[]>([]);
  // A rename that re-keyed IDs (IDs follow names) moves the selection and the trail to the new IDs
  // at once, before anything renders the old ones. The inspector's pages keep their React keys
  // (`keyOf`), so a field being typed in keeps its focus and draft.
  const [followed, setFollowed] = useState(() => ({
    renamed: loaded.renamed,
    keys: {} as Readonly<Record<string, string>>,
  }));
  if (loaded.renamed !== followed.renamed) {
    const renamed = loaded.renamed;
    setFollowed({
      renamed,
      keys: renamed?.length
        ? followKeys(followed.keys, renamed, loaded.design.revision)
        : followed.keys,
    });
    if (renamed?.length) {
      setPick((current) => followSelection(current, renamed));
      setTrail((current) => followTrail(current, renamed));
    }
  }
  const trail = liveTrail(graph, kept);
  const keyOf = (id: string) => followed.keys[id] ?? id;
  const [headerHost, setHeaderHost] = useState<HTMLElement | null>(null);
  const [focusName, setFocusName] = useState<string>();
  const [exportOpen, setExportOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [ownerPick, setOwnerPick] = useState<string>();
  const ownership = designOwnership(loaded.design);
  const selectedOwner = ownership.owners.find((x) => x.id === ownerPick);
  const board = useRef<BoardHandle>(null);
  const selection = liveSelection(loaded.design, graph, pick);

  useEffect(() => {
    setHeaderHost(document.getElementById("studio-header-controls"));
  }, []);
  useEffect(() => {
    // Chat messages carry the open module, or the selected element, connection or entry; the
    // user, its actions and its lines to them have no design ID.
    const id = selection.module ?? selection.line ?? selection.tile;
    const ids = selectedOwner
      ? [ownerSelectionReference(selectedOwner.id)]
      : id && !id.startsWith("@")
        ? [id]
        : [];
    useProject.setState({ architectureSelection: ids });
  }, [selection.tile, selection.line, selection.module, selectedOwner]);
  useEffect(() => () => useProject.setState({ architectureSelection: undefined }), []);
  useEffect(() => {
    // A new tile or module opens with its Name field focused, ready to rename.
    if (!focusName || focusName !== (selection.module ?? selection.tile)) return;
    const field = document.querySelector<HTMLInputElement>(
      '.studio-inspector :is(input[id$="-element.name"], input[id$="-action.name"], input[id$="-component.name"])',
    );
    if (!field) return;
    field.focus();
    field.select();
    setFocusName(undefined);
  });
  // Optional shortcuts (`shortcuts.ts`; mouse remains sufficient): Ctrl/Cmd+Z and
  // Ctrl/Cmd+Shift+Z or Ctrl+Y press the header's Undo and Redo while they are enabled and no
  // dialog is open, V and C the Pointer and Connect buttons, Escape returns to Pointer (once
  // nothing else, such as a dialog or a drag, took it), and Delete/Backspace remove the selected
  // tile or line, as its menu's Remove item does. None acts while focus is in a field.
  const removeSelected = useRef(() => {});
  const historyEnabled = useRef({ undo: false, redo: false });
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (inField(target)) return;
      const step = historyKey(event);
      if (step) {
        if (!historyEnabled.current[step] || dialogOpen()) return;
        event.preventDefault();
        void useProject.getState()[step]();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key.toLowerCase();
      const modes: Record<string, BoardMode> = { v: "select", c: "connect" };
      const next = modes[key];
      if (next) setMode(next);
      if (key === "escape" && !event.defaultPrevented && !target?.closest('[role="dialog"]'))
        setMode("select");
      if (key !== "delete" && key !== "backspace") return;
      event.preventDefault();
      removeSelected.current();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  /** Selects a tile (with one of its modules open, or none) or a line, or clears, with a trail. */
  const choose = (next: WorkspaceSelection, nextTrail: readonly string[]) => {
    if (
      next.tile !== selection.tile ||
      next.line !== selection.line ||
      next.module !== selection.module
    )
      void formDrafts.flushProject(projectId, true);
    setOwnerPick(undefined);
    setPick(next);
    setTrail(nextTrail);
    if (next.tile || next.line)
      setPreferences((current) =>
        current.inspectorOpen ? current : { ...current, inspectorOpen: true },
      );
  };
  /** Selects a tile (with one of its modules open, or none) or a line, or clears; no trail. */
  const select = (next: WorkspaceSelection) => choose(next, []);
  /** A Connections row: selects `to`, with the selected tile on the trail. */
  const jump = (to: string) =>
    choose({ tile: to }, selection.tile ? [...trail, selection.tile] : trail);
  /** Back: selects the trail's last tile and takes it off. */
  const backTo = trail.at(-1);
  const back = () => {
    if (backTo !== undefined) choose({ tile: backTo }, trail.slice(0, -1));
  };
  const creation = useLaneCreation({
    projectId,
    projectName: loaded.project.name,
    design: loaded.design,
    graph,
    tile: mode === "select" ? selection.tile : undefined,
    onCreated: (tile) => {
      select({ tile });
      setFocusName(tile);
    },
  });
  // A module added from a tile's `+` (the board's or the inspector's) opens with its Name focused.
  const moduleAdded = useRef((_tile: string, _module: string) => {});
  moduleAdded.current = (tile, module) => {
    select({ tile, module });
    setFocusName(module);
  };
  const adding = useMemo<ModuleAdding>(() => {
    const design = loaded.design;
    const groups = new Map<string, ReturnType<typeof moduleMenuGroups> | undefined>();
    return {
      groups: (tile) => {
        if (!groups.has(tile)) {
          const kind = graph.nodes.find((node) => node.id === tile)?.kind;
          const kinds = moduleKinds(design, tile);
          groups.set(tile, kind && kinds.length ? moduleMenuGroups(kinds, kind) : undefined);
        }
        return groups.get(tile);
      },
      add: (tile: string, kind: StudioComponentKind) =>
        void addModule(projectId, tile, kind).then((module) => {
          if (module) moduleAdded.current(tile, module);
        }),
    };
  }, [projectId, loaded.design, graph]);
  const { disconnectModule, ...connect } = useLaneConnect({ projectId, design: loaded.design });
  const { remove, ...removal } = useLaneRemoval({
    projectId,
    design: loaded.design,
    graph,
    tile: selection.tile,
    onRemoved: (tile) => select(tile ? { tile } : {}),
  });
  removeSelected.current = () => {
    if (mode !== "select") return;
    if (selection.tile) remove(selection.tile);
    else if (selection.line) removal.onRemoveLine(selection.line);
  };
  // The right-click menu: its place, its title and its items, made for this revision.
  const [menu, setMenu] = useState<{ at: Point; title: string; items: CanvasMenuItem[] }>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new selection or revision closes it
  useEffect(
    () => setMenu(undefined),
    [selection.tile, selection.line, selection.module, loaded.design.revision],
  );
  const nameOf = (id: string) => laneNodeName(loaded.design, graph, id);
  const tileMenu = (tile: string, at: Point) => {
    // The user can't be removed: no menu.
    if (!removal.removable(tile)) {
      setMenu(undefined);
      return;
    }
    setMenu({
      at,
      title: nameOf(tile),
      items: [
        {
          label: laneActionOf(tile) ? "Remove action" : "Remove tile",
          // As Delete does, on the selected tile, so a confirmation that opens stays with it.
          onPick: () => {
            select({ tile });
            remove(tile);
          },
        },
      ],
    });
  };
  const lineMenu = (line: string, at: Point, disconnect?: { link: string; label: string }) => {
    const edge = graph.edges.find((item) => item.id === line);
    // The user's line to an action goes with the action: no menu.
    if (!edge || edge.source === LANE_ACTOR) {
      setMenu(undefined);
      return;
    }
    setMenu({
      at,
      title: `${nameOf(edge.source)} → ${nameOf(edge.target)}`,
      items: [
        ...(disconnect
          ? [{ label: disconnect.label, onPick: () => disconnectModule(disconnect.link) }]
          : []),
        { label: "Remove link", onPick: () => removal.onRemoveLine(line) },
      ],
    });
  };
  const loaderMenu = (link: string, label: string, at: Point) =>
    setMenu({
      at,
      title: label,
      items: [{ label: "Disconnect", onPick: () => disconnectModule(link) }],
    });
  const view = preferences.view;
  const showView = (next: CanvasView) =>
    setPreferences((current) => (current.view === next ? current : { ...current, view: next }));
  const toggle = (rail: "chatOpen" | "inspectorOpen") => {
    if (rail === "inspectorOpen") void formDrafts.flushProject(projectId, true);
    setPreferences((current) => ({ ...current, [rail]: !current[rail] }));
  };

  // The questions button: every open question of the design, in the system inspector's panel.
  const openTotal = [...openCounts(loaded.design).values()].reduce((sum, n) => sum + n, 0);
  const showQuestions = () => {
    select({});
    if (!preferences.inspectorOpen)
      setPreferences((current) => ({ ...current, inspectorOpen: true }));
    requestAnimationFrame(() =>
      document.querySelector("[data-open-questions]")?.scrollIntoView({ block: "start" }),
    );
  };
  // The header's buttons and their keys: Undo also runs while an edit is pending (it saves the
  // edit first); Redo doesn't.
  const history = {
    undo: !historyBusy && !failed && (undoable || hasDraft),
    redo: !historyBusy && !failed && redoable && !hasDraft,
  };
  historyEnabled.current = history;
  // Two groups in the top bar: Export diagram beside Design | Settings, and on the right Undo,
  // Redo and the rail toggles. Below 1100px Export diagram shows its icon only.
  const header = (
    <>
      <div className="studio-header-start">
        <button
          type="button"
          className="diagram-export-trigger"
          title={
            hasDraft || failed || historyBusy
              ? "Finish saving edits before exporting"
              : "Export diagram"
          }
          aria-label="Export diagram"
          disabled={hasDraft || failed || historyBusy}
          onClick={() => setExportOpen(true)}
        >
          <IconDownload size={18} />
          <span className="diagram-export-label">Export diagram</span>
        </button>
      </div>
      <div className="studio-header-actions lane-header-actions">
        <button
          type="button"
          className="lane-questions-trigger"
          title={`${openWords(openTotal)}: list them`}
          aria-label={`${openWords(openTotal)}: list them`}
          onClick={showQuestions}
        >
          <IconMessageQuestion size={18} />
          <span>{openTotal}</span>
        </button>
        <button
          type="button"
          title="Undo"
          aria-label="Undo"
          disabled={!history.undo}
          onClick={() => void useProject.getState().undo()}
        >
          <IconArrowBackUp size={18} />
        </button>
        <button
          type="button"
          title="Redo"
          aria-label="Redo"
          disabled={!history.redo}
          onClick={() => void useProject.getState().redo()}
        >
          <IconArrowForwardUp size={18} />
        </button>
        <button
          type="button"
          title={preferences.chatOpen ? "Collapse chat" : "Open chat"}
          aria-label={preferences.chatOpen ? "Collapse chat" : "Open chat"}
          aria-pressed={preferences.chatOpen}
          onClick={() => toggle("chatOpen")}
        >
          <IconMessageCircle size={18} />
        </button>
        <button
          type="button"
          title={preferences.inspectorOpen ? "Collapse inspector" : "Open inspector"}
          aria-label={preferences.inspectorOpen ? "Collapse inspector" : "Open inspector"}
          aria-pressed={preferences.inspectorOpen}
          onClick={() => toggle("inspectorOpen")}
        >
          <IconLayoutSidebarRight size={18} />
        </button>
      </div>
    </>
  );

  return (
    <div className="studio-workspace">
      {exportOpen ? (
        <ExportDiagram
          board={board}
          view={view}
          onDiagnostics={() => {
            setExportOpen(false);
            setDiagnosticsOpen(true);
          }}
          onClose={() => setExportOpen(false)}
        />
      ) : null}
      {diagnosticsOpen ? (
        <SourceDiagnostics
          design={loaded.design}
          projectName={loaded.project.name}
          onClose={() => setDiagnosticsOpen(false)}
          onTarget={(target) => {
            setDiagnosticsOpen(false);
            if (target.owner) {
              select({});
              setOwnerPick(target.owner);
            } else if (target.connection) select({ line: target.connection });
            else if (target.element) select({ tile: target.element });
          }}
        />
      ) : null}
      {headerHost ? createPortal(header, headerHost) : null}
      {preferences.chatOpen ? (
        <>
          <aside
            className="studio-chat studio-rail"
            style={{ width: preferences.chatWidth }}
            aria-label="Chat rail"
          >
            <div className="studio-rail-header">
              <strong>Chat</strong>
              <button type="button" aria-label="Close chat" onClick={() => toggle("chatOpen")}>
                <IconX size={17} />
              </button>
            </div>
            <ChatPanel />
          </aside>
          <RailResize
            side="chat"
            value={preferences.chatWidth}
            onChange={(chatWidth) => setPreferences((current) => ({ ...current, chatWidth }))}
          />
        </>
      ) : null}
      <div className="studio-center">
        <LaneCanvas
          ref={board}
          design={loaded.design}
          graph={graph}
          wires={wireSlots}
          view={view}
          selected={selection}
          mode={mode}
          onSelectTile={(tile) => select({ tile })}
          onSelectLine={(line) => select({ line })}
          onOpenModule={(tile, module) => select({ tile, module })}
          onClear={() => select({})}
          creation={creation}
          removal={removal}
          connect={connect}
          onTileMenu={tileMenu}
          onLineMenu={lineMenu}
          onLoaderMenu={loaderMenu}
          adding={adding}
        />
        {menu ? (
          <CanvasMenu
            key={`${menu.at.x},${menu.at.y}`}
            at={menu.at}
            title={menu.title}
            items={menu.items}
            onClose={() => setMenu(undefined)}
          />
        ) : null}
        <div className="studio-tools" role="toolbar" aria-label="Canvas tools">
          <button
            type="button"
            title="Pointer (V)"
            aria-label="Pointer"
            aria-pressed={mode === "select"}
            onClick={() => setMode("select")}
          >
            <IconPointer size={19} />
          </button>
          <button
            type="button"
            title="Connect (C)"
            aria-label="Connect"
            aria-pressed={mode === "connect"}
            onClick={() => setMode((current) => (current === "connect" ? "select" : "connect"))}
          >
            <IconLink size={19} />
          </button>
          <button type="button" title="Fit" aria-label="Fit" onClick={() => board.current?.fit()}>
            <IconFocusCentered size={19} />
          </button>
          <fieldset className="studio-view-toggle" aria-label="View">
            {(
              [
                ["detailed", "Detailed"],
                ["simple", "Simple"],
              ] as const
            ).map(([choice, label]) => (
              <button
                key={choice}
                type="button"
                aria-pressed={view === choice}
                onClick={() => showView(choice)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
        {notice ? (
          <div className="studio-notice" role={notice.tone === "error" ? "alert" : "status"}>
            <span>{notice.message}</span>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => useProject.getState().setNotice(undefined)}
            >
              <IconX size={16} />
            </button>
          </div>
        ) : null}
        <DraftFeedback projectId={projectId} />
      </div>
      {preferences.inspectorOpen ? (
        <>
          <RailResize
            side="inspector"
            value={preferences.inspectorWidth}
            onChange={(inspectorWidth) =>
              setPreferences((current) => ({ ...current, inspectorWidth }))
            }
          />
          <aside
            className="studio-inspector studio-rail"
            style={{ width: preferences.inspectorWidth }}
            aria-label="Inspector rail"
          >
            <div className="studio-rail-header">
              <strong>Inspector</strong>
              <button
                type="button"
                aria-label="Close inspector"
                onClick={() => toggle("inspectorOpen")}
              >
                <IconX size={17} />
              </button>
            </div>
            {backTo !== undefined ? (
              <TrailBack graph={graph} to={backTo} name={nameOf} onBack={back} />
            ) : null}
            <Inspector
              key={selection.tile ? keyOf(selection.tile) : (selection.line ?? LANE_ACTOR)}
              loaded={loaded}
              graph={graph}
              selection={selection}
              moduleKey={selection.module && keyOf(selection.module)}
              onSelect={select}
              onModule={(module) => {
                if (selection.tile) choose({ tile: selection.tile, module }, trail);
              }}
              onJump={jump}
              adding={adding}
            />
            {selectedOwner ? (
              <p className="studio-field-help" role="status">
                Selected logical owner for chat · {selectedOwner.id}
              </p>
            ) : null}
          </aside>
        </>
      ) : null}
    </div>
  );
}

/**
 * The inspector's first element while the trail has a tile: Back to the last one, drawn as a module
 * page's Back to its tile (an arrow, the tile's icon and its name).
 */
function TrailBack({
  graph,
  to,
  name,
  onBack,
}: {
  graph: LaneGraph;
  to: string;
  name: (id: string) => string;
  onBack: () => void;
}) {
  return (
    <div className="lane-inspector-trail">
      <button
        type="button"
        className="lane-inspector-back"
        aria-label={`Back to ${name(to)}`}
        title={`Back to ${name(to)}`}
        onClick={onBack}
      >
        <IconArrowLeft size={16} aria-hidden />
        <LaneNodeIcon graph={graph} id={to} size={16} className="lane-inspector-back-icon" />
        <span>{name(to)}</span>
      </button>
    </div>
  );
}

/**
 * A tile, an action, a connection, an entry, the user's line to an action, or (for the actor and
 * no selection) the system.
 */
function Inspector({
  loaded,
  graph,
  selection,
  moduleKey,
  onSelect,
  onModule,
  onJump,
  adding,
}: {
  loaded: Loaded;
  graph: LaneGraph;
  selection: WorkspaceSelection;
  /** The open module's page key, which stays when a rename re-keys the module. */
  moduleKey?: string;
  onSelect: (next: WorkspaceSelection) => void;
  /** Opens one of the selected tile's modules, or (undefined) returns to the tile; keeps the trail. */
  onModule: (module?: string) => void;
  /** A Connections row: selects the other end, with a Back to this tile. */
  onJump: (to: string) => void;
  /** The tiles' module menus and the pick, for the Modules section's `+`. */
  adding: ModuleAdding;
}) {
  const { design, project } = loaded;
  const name = (id: string) => laneNodeName(design, graph, id);
  const edge = selection.line ? graph.edges.find((item) => item.id === selection.line) : undefined;
  const action = selection.tile ? laneActionOf(selection.tile) : undefined;
  if (action)
    return (
      <ActionInspector
        projectId={project.id}
        design={design}
        graph={graph}
        lane={action}
        name={name}
        onJump={onJump}
      />
    );
  if (selection.tile && selection.tile !== LANE_ACTOR)
    return (
      <TileInspector
        projectId={project.id}
        design={design}
        graph={graph}
        id={selection.tile}
        name={name(selection.tile)}
        nameOf={name}
        module={selection.module}
        moduleKey={moduleKey}
        onModule={onModule}
        onJump={onJump}
        adding={adding}
      />
    );
  const started = edge && edge.source === LANE_ACTOR ? laneActionOf(edge.target) : undefined;
  if (edge && started)
    return (
      <div className="studio-selection-summary">
        <h2 className="lane-inspector-title">
          <LaneIcon lane={started} size={22} />
          {name(edge.target)}
        </h2>
        <p className="lane-inspector-kind">
          The user's {studioActionDefaults[started]} action, which starts the{" "}
          {laneNames[started].toLowerCase()} lane. The line goes with the action.
        </p>
        <EntryPath
          name={name}
          graph={graph}
          from={LANE_ACTOR}
          to={edge.target}
          onSelect={onSelect}
        />
      </div>
    );
  if (edge?.lane)
    return (
      <EntrySummary
        projectId={project.id}
        design={design}
        edge={edge}
        lane={edge.lane}
        name={name}
        graph={graph}
        onSelect={onSelect}
      />
    );
  if (edge) {
    const connection = design.connections.find((item) => item.id === edge.id);
    const channelUse = design.architecture?.studio?.connections.find(
      (item) => item.connection === edge.id,
    )?.settings.channelUse;
    const kindOf = (id: string) => graph.nodes.find((node) => node.id === id)?.kind;
    // A queue's link into a database says the queue is kept in it.
    const keptIn = studioKeptIn(kindOf(edge.source), kindOf(edge.target));
    return (
      <div className="studio-selection-summary">
        <h2>Connection</h2>
        <EntryPath
          name={name}
          graph={graph}
          from={edge.source}
          to={edge.target}
          onSelect={onSelect}
        />
        <p className="lane-connection-label">{connection?.planned.label}</p>
        <dl className="lane-facts" aria-label="Relationship">
          <dt>Interaction</dt>
          <dd>{edge.async ? "Asynchronous (beads)" : "Request / response (solid)"}</dd>
          <dt>Arrow</dt>
          <dd>
            {keptIn
              ? "Queue → the database it is kept in"
              : channelUse === "publish"
                ? "Publisher → channel"
                : channelUse === "consume"
                  ? "Channel → consumer"
                  : edge.async
                    ? "Sender → receiver"
                    : "Caller → target"}
          </dd>
        </dl>
        {keptIn ? (
          <p className="studio-field-help">
            {name(edge.source)} is a table in {name(edge.target)}: the tiles that publish to it
            write its messages there inside their own transactions, and the tiles that consume it
            drain them. Its questions and {name(edge.target)}'s apply to both.
          </p>
        ) : null}
        <ConnectionForm projectId={project.id} connection={edge.id} design={design} />
        <NoteField
          projectId={project.id}
          target={{ link: edge.id }}
          design={design}
          label={`${name(edge.source)} to ${name(edge.target)}`}
        />
        <QuestionList projectId={project.id} design={design} place={{ link: edge.id }} />
      </div>
    );
  }
  return (
    <div className="studio-selection-summary">
      <TargetInspector
        projectId={project.id}
        label={project.name}
        design={design}
        warnings={<WarningList warnings={studioWarnings(design)} name={name} onSelect={onSelect} />}
        openQuestions={
          <OpenQuestions
            design={design}
            name={(place) => {
              if (place === "design") return "The whole design";
              if ("tile" in place) return name(place.tile);
              if ("module" in place) {
                const module = design.architecture?.studio?.components?.find(
                  (item) => item.id === place.module,
                );
                return module ? `${name(module.host)} › ${module.name}` : place.module;
              }
              const line = graph.edges.find((item) => item.id === place.link);
              return line ? `${name(line.source)} → ${name(line.target)}` : place.link;
            }}
            onSelect={onSelect}
          />
        }
      />
    </div>
  );
}

/**
 * Two buttons joined by an arrow, each selecting its tile: a line's two ends (the user or an
 * action, and a tile; or a connection's two tiles).
 */
function EntryPath({
  name,
  graph,
  from,
  to,
  onSelect,
}: {
  name: (id: string) => string;
  graph: LaneGraph;
  from: string;
  to: string;
  onSelect: (next: WorkspaceSelection) => void;
}) {
  const end = (id: string) => {
    const node = graph.nodes.find((item) => item.id === id);
    const visual = node?.kind ? studioDefinitions[node.kind].visual : undefined;
    return (
      <button
        type="button"
        data-family={visual?.color ?? "generic"}
        onClick={() => onSelect({ tile: id })}
      >
        {node?.action ? (
          <LaneIcon lane={node.action} size={18} />
        ) : visual ? (
          <StudioIcon name={visual.icon} size={18} />
        ) : null}
        {name(id)}
      </button>
    );
  };
  return (
    <div className="lane-entry">
      {end(from)}
      <IconArrowRight size={18} aria-hidden />
      {end(to)}
    </div>
  );
}

/**
 * A lane action: its name (the word on its tile), its lane (fixed), its warnings, then its
 * Connections: the user's line to it and its entries, as a tile's are. An action with no entry is
 * flagged by a warning.
 */
function ActionInspector({
  projectId,
  design,
  graph,
  lane,
  name,
  onJump,
}: {
  projectId: string;
  design: DesignDocument;
  graph: LaneGraph;
  lane: StudioLane;
  name: (id: string) => string;
  onJump: (to: string) => void;
}) {
  const node = laneActionNode(lane);
  const idPrefix = useId();
  return (
    <div className="studio-selection-summary">
      <h2 className="lane-inspector-title">
        <LaneIcon lane={lane} size={22} />
        {name(node)}
      </h2>
      <p className="lane-inspector-kind">
        {studioActionDefaults[lane]} action: what the user does in the{" "}
        {laneNames[lane].toLowerCase()} lane
      </p>
      <WarningList warnings={studioWarnings(design).filter((item) => item.node === node)} />
      <ActionForm projectId={projectId} lane={lane} design={design} />
      <NoteField
        projectId={projectId}
        target={{ action: lane }}
        design={design}
        label={name(node)}
      />
      <dl className="lane-facts">
        <dt>Lane</dt>
        <dd>
          <LaneIcon lane={lane} size={14} />
          {laneNames[lane]}
        </dd>
      </dl>
      {hasLines(graph, node) ? (
        <section aria-labelledby={`${idPrefix}-connections`}>
          <h3 id={`${idPrefix}-connections`} className="lane-inspector-section">
            Connections
          </h3>
          <ConnectionList design={design} graph={graph} id={node} name={name} onJump={onJump} />
        </section>
      ) : null}
    </div>
  );
}

/**
 * An entry line: its action, the lane row (download or upload; a click is `setEntryLane`, which
 * moves it to that lane's action; a lane with no action or a full one is disabled with the
 * reason as its tooltip) and the tile the action reaches.
 */
function EntrySummary({
  projectId,
  design,
  edge,
  lane,
  name,
  graph,
  onSelect,
}: {
  projectId: string;
  design: DesignDocument;
  edge: LaneEdge;
  lane: StudioLane;
  name: (id: string) => string;
  graph: LaneGraph;
  onSelect: (next: WorkspaceSelection) => void;
}) {
  const [pending, setPending] = useState<{
    lane: StudioLane;
    revision: number;
    changes: ReturnType<typeof operationChanges>;
  }>();
  const commitMove = (next: StudioLane, revision?: number) => {
    setPending(undefined);
    void commitAction(projectId, (latest) => {
      if (revision !== undefined && latest.revision !== revision)
        throw new Error(
          "The design changed after this entry move preview. Preview its operation bindings again.",
        );
      return buildStudioCommand(latest, { type: "setEntryLane", entry: edge.id, lane: next }).ops;
    });
  };
  const move = (next: StudioLane) => {
    try {
      const candidate = applyOperations(
        design,
        buildStudioCommand(design, { type: "setEntryLane", entry: edge.id, lane: next }).ops,
      );
      if (!candidate.ok) throw new Error(candidate.errors.map((x) => x.message).join(" "));
      const changes = operationChanges(
        designOperations(design),
        designOperations(candidate.design),
      );
      if (changes.length) setPending({ lane: next, revision: design.revision, changes });
      else commitMove(next);
    } catch (error) {
      useProject.getState().setNotice({
        tone: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const choices = useMemo(
    () =>
      studioLanes.map((choice) => ({
        lane: choice,
        refusal: choice === lane ? undefined : laneEntryRefusal(design, edge.id, choice),
      })),
    [design, edge.id, lane],
  );
  return (
    <div className="studio-selection-summary">
      {pending ? (
        <ConfigurationDialog
          title="Move entry operation bindings"
          size="lg"
          onClose={() => setPending(undefined)}
          footer={
            <div className="lane-remove-actions">
              <button type="button" onClick={() => setPending(undefined)}>
                Cancel
              </button>
              <button
                type="button"
                disabled={pending.revision !== design.revision}
                onClick={() => commitMove(pending.lane, pending.revision)}
              >
                Move entry & clear bindings
              </button>
            </div>
          }
        >
          <p>
            Moving this canonical entry to {laneNames[pending.lane]} clears {pending.changes.length}{" "}
            operation bindings. It never retargets them. One Undo restores the whole move; unrelated
            requirements remain.
          </p>
          <OperationChanges design={design} changes={pending.changes} />
        </ConfigurationDialog>
      ) : null}
      <h2 className="lane-inspector-title">
        <LaneIcon lane={lane} size={22} />
        {name(edge.source)}
      </h2>
      <p className="lane-inspector-kind">Lane entry, {laneNames[lane].toLowerCase()} lane</p>
      <fieldset className="lane-kinds" aria-label="Lanes">
        {choices.map((choice) => {
          const current = choice.lane === lane;
          return (
            <button
              key={choice.lane}
              type="button"
              className="lane-kind"
              aria-label={`${laneNames[choice.lane]} lane`}
              aria-pressed={current}
              title={choice.refusal ?? `${laneNames[choice.lane]} lane`}
              disabled={!!choice.refusal}
              onClick={() => {
                if (current) return;
                move(choice.lane);
              }}
            >
              <LaneIcon lane={choice.lane} size={22} />
            </button>
          );
        })}
      </fieldset>
      <EntryPath
        name={name}
        graph={graph}
        from={edge.source}
        to={edge.target}
        onSelect={onSelect}
      />
      <NoteField
        projectId={projectId}
        target={{ link: edge.id }}
        design={design}
        label={`${name(edge.source)} to ${name(edge.target)}`}
      />
    </div>
  );
}
