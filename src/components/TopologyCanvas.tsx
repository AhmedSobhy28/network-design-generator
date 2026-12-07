import { exportBackground } from '../lib/theme';
import {
  BaseEdge,
  EdgeLabelRenderer,
  useViewport,
  Background,
  getStraightPath,
  getSmoothStepPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  getNodesBounds,
  getViewportForBounds,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { ReactElement } from 'react';

import { isEndDevice } from '../engine/catalog';
import { checkLink } from '../engine/manual';
import { traceLabel } from '../generators/trace';
import type { CanvasTrace } from '../generators/trace';
import type { Design } from '../types/project';
import { setFullGraphExporter } from '../utils/canvasExport';
import { buildGraph } from '../utils/layout';
import type { GraphNode } from '../utils/layout';
import { DeviceIcon } from './icons/DeviceIcons';

type DeviceNodeData = { node: GraphNode } & Record<string, unknown>;
type DeviceNode = Node<DeviceNodeData, 'device'>;

/** Where one cable sits in the traced route: still to come, travelling now, or already crossed. */
export interface TraceMark {
  state: 'wait' | 'past';
  /** The whole route failed, so every cable on it is drawn red. */
  bad: boolean;
  /** When the packet reaches this cable, in ms from the start of the run. */
  delay?: number;
}

/** The single packet marker that runs the whole route, drawn once by the first cable on it. */
export interface TraceRunner {
  d: string;
  ms: number;
  bad: boolean;
  /** Where on the route the packet turns red, as a fraction of the run (1 when it never turns). */
  shiftFrac?: number;
  /** Bumped to restart the run. */
  runKey: number;
}

/** PT-style node: just the device icon with the name and model printed underneath, no box. */
const ICON = 64;

function DeviceNodeView({ data }: NodeProps<DeviceNode>): ReactElement {
  const d = data.node;
  const tr = data.trace as TraceMark | undefined;
  const stop = data.traceStop === true;
  // Both handles sit at the icon's center; the edge trims itself back to the icon edge, so a
  // link always touches the icon exactly, whichever device is the edge's source.
  const center = { top: ICON / 2, bottom: 'auto' as const, left: '50%', transform: 'translate(-50%, -50%)' };
  return (
    <div className="dev-node" title={`${d.label} - ${d.model}`}>
      <Handle type="target" position={Position.Top} style={center} isConnectable={false} />
      <DeviceIcon kind={d.category} size={ICON} />
      {tr ? <span className={`dev-glow ${stop ? 'bad stay' : 'ok'}`} style={{ animationDelay: `${(data.traceDelay as number | undefined) ?? 0}ms` }} aria-hidden="true" /> : null}
      {tr && stop ? <span className="trace-stop" style={{ animationDelay: `${(data.traceDelay as number | undefined) ?? 0}ms` }} aria-hidden="true">✕</span> : null}
      <div className="dev-name">
        {d.label}
        {d.auto ? <span className="badge">auto</span> : null}
      </div>
      <div className="dev-model">{d.model}</div>
      <Handle type="source" position={Position.Bottom} style={center} isConnectable={false} />
      <Handle type="source" id="plug" position={Position.Bottom} className="plug" style={{ top: ICON / 2, left: 'calc(50% + 42px)', bottom: 'auto', transform: 'translate(-50%, -50%)' }} title="Drag from here onto another device to add a cable" />
    </div>
  );
}

const nodeTypes = { device: DeviceNodeView };

/**
 * Registers a PNG renderer for the WHOLE graph (not just what is on screen). It sizes the
 * image to the graph bounds, so a 48-device office exports at full detail instead of tiny specks.
 */
/** Keeps the whole drawing in frame: refits when the frame changes size (rotate, resize, tabs) and offers a Fit button. */
interface ViewActions { fit: () => void; zoomIn: () => void; zoomOut: () => void }

function FitKeeper({ fitRef }: { fitRef: MutableRefObject<ViewActions | null> }): null {
  const { fitView, zoomIn, zoomOut, getNodes, setViewport } = useReactFlow();
  useEffect(() => {
    // fitView drops its padding once the drawing is taller than the frame, which cut the labels of
    // the bottom row, so the viewport is worked out here with a margin of its own.
    const fit = (): void => {
      const el = document.querySelector<HTMLElement>('[data-testid="topology-canvas"] .react-flow');
      const nodes = getNodes();
      if (!el || nodes.length === 0) return;
      const box = getNodesBounds(nodes);
      if (box.width <= 0 || box.height <= 0) {
        void fitView({ padding: 0.2, duration: 0 });
        return;
      }
      void setViewport(getViewportForBounds(box, el.clientWidth, el.clientHeight, 0.1, 1.2, 0.08), { duration: 0 });
    };
    fitRef.current = { fit, zoomIn: () => { void zoomIn({ duration: 150 }); }, zoomOut: () => { void zoomOut({ duration: 150 }); } };
    const el = document.querySelector('[data-testid="topology-canvas"] .react-flow');
    if (!el || typeof ResizeObserver === 'undefined') return () => { fitRef.current = null; };
    let timer = 0;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) { first = false; return; }
      window.clearTimeout(timer);
      timer = window.setTimeout(fit, 120);
    });
    ro.observe(el);
    return () => { ro.disconnect(); window.clearTimeout(timer); fitRef.current = null; };
  }, [fitView, getNodes, setViewport, zoomIn, zoomOut, fitRef]);
  return null;
}

function FullGraphExporter(): null {
  const { getNodes } = useReactFlow();
  useEffect(() => {
    setFullGraphExporter(async (scale = 2) => {
      const { toBlob } = await import('html-to-image');
      const nodes = getNodes();
      const vp = document.querySelector<HTMLElement>('.react-flow__viewport');
      if (!vp || nodes.length === 0) throw new Error('The topology canvas is not on screen.');
      const b = getNodesBounds(nodes);
      const pad = 80;
      const w = Math.min(Math.max(Math.round(b.width + pad * 2), 900), 6000);
      const h = Math.min(Math.max(Math.round(b.height + pad * 2 + 40), 500), 6000);
      const v = getViewportForBounds(b, w, h, 0.1, 2, 0.08);
      // Capture a finished picture: stop the reveal animation first, or devices that have not
      // faded in yet (and anything below the first rows on a slow phone) come out blank.
      const root = document.documentElement;
      root.classList.add('ndg-exporting');
      let blob: Blob | null;
      try {
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        await new Promise((r) => window.setTimeout(r, 250));
        const opts = {
          backgroundColor: exportBackground(),
          width: w,
          height: h,
          pixelRatio: Math.min(scale, w * h * scale * scale > 36_000_000 ? 1 : scale),
          cacheBust: false,
          style: { width: `${w}px`, height: `${h}px`, transform: `translate(${v.x}px, ${v.y}px) scale(${v.zoom})` },
        };
        // The first render only warms up fonts and icons (some browsers skip them the first time).
        await toBlob(vp, { ...opts, pixelRatio: 0.2 });
        blob = await toBlob(vp, opts);
      } finally {
        root.classList.remove('ndg-exporting');
      }
      if (blob === null) throw new Error('PNG export failed: the browser could not render the graph.');
      return blob;
    });
    return () => setFullGraphExporter(null);
  }, [getNodes]);
  return null;
}

/**
 * The travelling packet: a green (or red) line over the cable, an arrow that runs along it while
 * the packet crosses, and a soft halo so the route stands out from the rest of the drawing.
 */
function TraceOverlay({ path, trace }: { path: string; trace: TraceMark }): ReactElement | null {
  if (trace.state === 'wait') return null;
  const color = trace.bad ? 'var(--danger)' : 'var(--ok)';
  return (
    <g className="trace-layer" style={{ animationDelay: `${trace.delay ?? 0}ms` }} pointerEvents="none">
      <path d={path} className="trace-halo" style={{ stroke: color }} />
      <path d={path} className="trace-line" style={{ stroke: color }} />
    </g>
  );
}

/**
 * One arrow for the whole route: it leaves the source, crosses the switch, the router, the next
 * switch and arrives at the target, without stopping between the cables. Only the first cable
 * of the route draws it, because the path below is the whole route joined into one line.
 */
function TraceArrow({ runner }: { runner: TraceRunner }): ReactElement {
  // The arrow carries the colour: green while the packet is getting through, and on a failing
  // route it turns red the moment it reaches the device where it dies, then stays red.
  const shift = Math.round((runner.shiftFrac ?? 1) * runner.ms);
  return (
    <g
      key={runner.runKey}
      className={`trace-runner${runner.bad ? ' bad' : ''}`}
      style={{
        color: 'var(--ok)',
        offsetPath: `path("${runner.d}")`,
        animationDuration: `${runner.ms}ms`,
        animationDelay: runner.bad ? `0ms, ${shift}ms` : undefined,
      } as React.CSSProperties}
      pointerEvents="none"
    >
      <g className="arrow-shape arrow-head">
        <path
          d="M 19 0 L -12 -14 Q -4 0 -12 14 Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </g>
    </g>
  );
}

/**
 * Straight PT-style link. Handles sit at each icon's center, so the line is clipped back by
 * the icon radius at both ends: the cable and its green link-up triangle stop right at the
 * icon edge - touching the device, never floating and never crossing it.
 */
const ICON_R = 30;

/**
 * How fast the packet travels, in pixels per millisecond. One steady speed for the whole route, so
 * the arrow glides across the drawing at the same pace whatever the number of hops - a long route
 * takes longer than a short one instead of each cable getting its own fixed timer.
 */
const RUN_SPEED = 0.17;
/** Never finish the run faster than this, however short the route is. */
const RUN_MIN_MS = 1200;

/**
 * The line drawn for one cable, shared by the cable itself and by the joined route, so the
 * packet always runs exactly along the cables that are on screen.
 */
function linkPath(sourceX: number, sourceY: number, targetX: number, targetY: number, elbow: boolean): string {
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const len = Math.hypot(dx, dy);
  if (elbow && Math.abs(dy) >= 60) {
    const downward = dy >= 0;
    const ux = downward ? sourceX : targetX;
    const uy = (downward ? sourceY : targetY) + 64;
    const lx = downward ? targetX : sourceX;
    const ly = (downward ? targetY : sourceY) - ICON_R;
    const [p] = getSmoothStepPath({ sourceX: ux, sourceY: uy, sourcePosition: Position.Bottom, targetX: lx, targetY: ly, targetPosition: Position.Top, borderRadius: 0, offset: 0 });
    if (downward) return p;
    return getSmoothStepPath({ sourceX: lx, sourceY: ly, sourcePosition: Position.Top, targetX: ux, targetY: uy, targetPosition: Position.Bottom, borderRadius: 0, offset: 0 })[0];
  }
  let sx = sourceX;
  let sy = sourceY;
  let tx = targetX;
  let ty = targetY;
  if (len > ICON_R * 2 + 12) {
    const ux = dx / len;
    const uy = dy / len;
    sx += ux * ICON_R;
    sy += uy * ICON_R;
    tx -= ux * ICON_R;
    ty -= uy * ICON_R;
  }
  return getStraightPath({ sourceX: sx, sourceY: sy, targetX: tx, targetY: ty })[0];
}

function PortEdge(props: EdgeProps): ReactElement {
  const { sourceX, sourceY, targetX, targetY, style, markerEnd, markerStart, id } = props;
  const { zoom } = useViewport();
  const trace = (props.data as { trace?: TraceMark } | undefined)?.trace;
  const runner = (props.data as { runner?: TraceRunner } | undefined)?.runner;
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const len = Math.hypot(dx, dy);
  const elbow = (props.data as { elbow?: boolean } | undefined)?.elbow === true && Math.abs(dy) >= 60;
  if (elbow) {
    // Tidy tree: leave the upper device below its name, run along one shared bus line, and
    // enter the lower device from the top. Siblings share the stem, so nothing crosses.
    const downward = dy >= 0;
    const ux = downward ? sourceX : targetX;
    const uy = (downward ? sourceY : targetY) + 64;
    const lx = downward ? targetX : sourceX;
    const ly = (downward ? targetY : sourceY) - ICON_R;
    const path = linkPath(sourceX, sourceY, targetX, targetY, true);
    const eports = (props.data as { ports?: string[] } | undefined)?.ports;
    const eshow = eports && eports.length === 2;
    const busY = (uy + ly) / 2;
    const up = Math.abs(lx - ux) > 40 ? { x: ux + (lx - ux) * 0.3, y: busY - 9 } : { x: ux, y: uy + 14 };
    const lo = { x: lx, y: ly - 14 };
    const [first, second] = eports ?? ['', ''];
    return (
      <>
        <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} markerStart={markerStart} />
        {trace ? <TraceOverlay path={path} trace={trace} /> : null}
        {runner ? <TraceArrow runner={runner} /> : null}
        {eshow ? (
          <EdgeLabelRenderer>
            <span className={zoom < 0.45 ? 'port-label lowzoom' : 'port-label'} style={{ transform: `translate(-50%, -50%) translate(${up.x}px, ${up.y}px)` }}>{downward ? first : second}</span>
            <span className={zoom < 0.45 ? 'port-label lowzoom' : 'port-label'} style={{ transform: `translate(-50%, -50%) translate(${lo.x}px, ${lo.y}px)` }}>{downward ? second : first}</span>
          </EdgeLabelRenderer>
        ) : null}
      </>
    );
  }
  let sx = sourceX;
  let sy = sourceY;
  let tx = targetX;
  let ty = targetY;
  if (len > ICON_R * 2 + 12) {
    const ux = dx / len;
    const uy = dy / len;
    sx += ux * ICON_R;
    sy += uy * ICON_R;
    tx -= ux * ICON_R;
    ty -= uy * ICON_R;
  }
  const path = linkPath(sourceX, sourceY, targetX, targetY, false);
  const ports = (props.data as { ports?: string[] } | undefined)?.ports;
  // port names near each end of the cable, like the labels PT can show; hidden when too small to read
  const show = ports && ports.length === 2 && len > 110;
  const at = (t: number): { x: number; y: number } => ({ x: sx + (tx - sx) * t, y: sy + (ty - sy) * t });
  const a = at(0.2);
  const b = at(0.8);
  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} markerStart={markerStart} />
      {trace ? <TraceOverlay path={path} trace={trace} /> : null}
      {runner ? <TraceArrow runner={runner} /> : null}
      {show ? (
        <EdgeLabelRenderer>
          <span className={zoom < 0.45 ? 'port-label lowzoom' : 'port-label'} style={{ transform: `translate(-50%, -50%) translate(${a.x}px, ${a.y}px)` }}>{ports[0]}</span>
          <span className={zoom < 0.45 ? 'port-label lowzoom' : 'port-label'} style={{ transform: `translate(-50%, -50%) translate(${b.x}px, ${b.y}px)` }}>{ports[1]}</span>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const edgeTypes = { port: PortEdge };

const CABLE_STYLE: Record<string, { color: string; dash?: string; width?: number }> = {
  Wireless: { color: 'var(--cable-wireless)', dash: '3 5', width: 1.6 },
  // Colors echo Packet Tracer's own cable icons: copper is dark there, so on this dark
  // canvas copper is light; serial is red and console is light blue, as in PT.
  'Copper Straight-Through': { color: 'var(--cable-copper)', width: 2 },
  'Copper Cross-Over': { color: 'var(--cable-copper)', dash: '8 6', width: 2.5 },
  'Serial DCE': { color: 'var(--cable-serial)', width: 2.5 },
  Console: { color: 'var(--cable-console)', dash: '2 4', width: 2 },
};

/** Where a device's handles sit inside its node: the icon's centre (see DeviceNodeView). */
const NODE_CX = 60;
const NODE_CY = 32;

/** Green end triangles, as PT shows a link once it is up. */
const LINK_UP = '#22B565';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export interface CanvasEdits {
  /** Returns null when the device was moved, or the reason it was refused. */
  onMoveDevice: (name: string, lanId: string) => string | null;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onMove: (positions: Record<string, { x: number; y: number }>) => void;
  onLink: (a: string, b: string) => void;
  onUnlink: (pairs: { a: string; b: string }[]) => void;
  onResetLayout: () => void;
}

export function TopologyCanvas({
  design,
  revealKey,
  edits,
  trace,
  onClearTrace,
}: {
  design: Design;
  revealKey: number;
  edits?: CanvasEdits;
  /** A ping route to walk across the drawing, hop by hop. */
  trace?: CanvasTrace | null;
  onClearTrace?: () => void;
}): ReactElement {
  const [note, setNote] = useState<{ kind: 'warn' | 'ok'; text: string } | null>(null);
  // A cable the person added can be picked and removed: click it, then Delete (or the button that
  // appears in the toolbar). Only manual cables are pickable; the generated ones are part of the design.
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const selectedLink = useMemo(() => {
    if (!selectedEdge) return null;
    return design.links.find((l) => l.id === selectedEdge && l.manual === true) ?? null;
  }, [design, selectedEdge]);
  const dropSelected = (): void => {
    if (selectedLink) edits?.onUnlink([{ a: selectedLink.from.device, b: selectedLink.to.device }]);
    setSelectedEdge(null);
  };
  useEffect(() => {
    if (!selectedLink) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        edits?.onUnlink([{ a: selectedLink.from.device, b: selectedLink.to.device }]);
        setSelectedEdge(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedLink, edits]);
  const fitRef = useRef<ViewActions | null>(null);
  useEffect(() => {
    if (!note) return undefined;
    const t = window.setTimeout(() => setNote(null), 9000);
    return () => window.clearTimeout(t);
  }, [note]);
  const flow = useMemo(() => {
    const g = buildGraph(design);
    const nodes: DeviceNode[] = g.nodes.map((n) => ({
      id: n.id,
      type: 'device',
      position: { x: n.x, y: n.y },
      data: { node: n },
    }));
    const edges: Edge[] = g.edges.map((e) => {
      const st = CABLE_STYLE[e.cable] ?? CABLE_STYLE['Copper Straight-Through'];
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: 'port',
        deletable: e.manual === true,
        selectable: e.manual === true,
        ariaLabel: `${e.source} to ${e.target}: ${e.label}, ${e.cable}`,
        data: { elbow: e.manual !== true && e.cable !== 'Wireless', dashed: st.dash !== undefined, core: e.kind !== 'access', ports: e.label.split(' | ') },
        style: { stroke: st.color, strokeWidth: st.width ?? 2, strokeDasharray: st.dash },
        markerStart: { type: MarkerType.ArrowClosed, color: LINK_UP, width: 14, height: 14 },
        markerEnd: { type: MarkerType.ArrowClosed, color: LINK_UP, width: 14, height: 14 },
      };
    });
    // Reveal order: core first (top of the tree and WAN/uplink cables), then downward and outward.
    const nodeIdx = new Map(g.nodes.map((n, i) => [n.id, i]));
    const nodeRank = [...g.nodes].sort((a, b) => a.y - b.y || a.x - b.x).map((n) => nodeIdx.get(n.id)!);
    const edgeRank = [...g.edges]
      .map((e, i) => ({ e, i }))
      .sort((x, y) => Number(x.e.kind === 'access') - Number(y.e.kind === 'access') || x.i - y.i)
      .map((x) => x.i);
    return { nodes, edges, nodeRank, edgeRank };
  }, [design]);

  const [skipped, setSkipped] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);
  const [reduced] = useState(prefersReducedMotion);
  useEffect(() => {
    setSkipped(false);
  }, [revealKey]);

  const animate = !skipped && !reduced;
  const nodeDelay = (rank: number): number => Math.min(rank * 140, 3500);
  const edgeDelay = (rank: number): number => Math.min(flow.nodes.length * 140 + rank * 170, 3500 + 5000);

  // The first fit can run before every node has been measured, which leaves the outermost row
  // half outside the frame. Fit once more when the reveal has finished.
  useEffect(() => {
    if (!animate) return undefined;
    const last = flow.nodes.length === 0 ? 0 : nodeDelay(flow.nodes.length - 1);
    const t = window.setTimeout(() => fitRef.current?.fit(), last + 700);
    return () => window.clearTimeout(t);
  }, [animate, revealKey, flow.nodes.length]);

  // The traced route: one arrow runs the whole way, one cable after another, without stopping.
  const [walkNonce, setWalkNonce] = useState(0);

  /** Which cables and devices the route uses. */
  const marks = useMemo(() => {
    if (!trace) return null;
    const edges = new Set<string>();
    trace.trace.steps.forEach((s, i) => {
      if (i > 0 && s.edgeId) edges.add(s.edgeId);
    });
    const nodes = new Set(trace.trace.steps.map((s) => s.device));
    return { edges, nodes, bad: !trace.trace.ok, stop: trace.trace.stopAt };
  }, [trace]);

  /**
   * The whole route joined into one line, so a single arrow can run it from the source to the
   * target: each cable's own path end to end, plus how far along it each device sits, so its
   * ring lights up as the packet reaches it.
   */
  const route = useMemo(() => {
    if (!trace || !marks) return null;
    const centre = new Map(flow.nodes.map((n) => [n.id, { x: n.position.x + NODE_CX, y: n.position.y + NODE_CY }]));
    const parts: string[] = [];
    const at: { id: string; along: number }[] = [{ id: trace.trace.steps[0].device, along: 0 }];
    let total = 0;
    for (let i = 1; i < trace.trace.steps.length; i += 1) {
      const a = centre.get(trace.trace.steps[i - 1].device);
      const b = centre.get(trace.trace.steps[i].device);
      if (!a || !b) continue;
      const edge = flow.edges.find((e) => e.id === trace.trace.steps[i].edgeId);
      const elbow = (edge?.data as { elbow?: boolean } | undefined)?.elbow === true;
      const d = linkPath(a.x, a.y, b.x, b.y, elbow);
      parts.push(parts.length === 0 ? d : d.replace(/^M[^A-Za-z]*/, ''));
      total += Math.hypot(b.x - a.x, b.y - a.y);
      at.push({ id: trace.trace.steps[i].device, along: total });
    }
    if (parts.length === 0) return null;
    return {
      d: parts.join(' '),
      ms: Math.max(RUN_MIN_MS, Math.round(total / RUN_SPEED)),
      at: at.map((x) => ({ id: x.id, frac: total > 0 ? x.along / total : 0 })),
    };
  }, [trace, marks, flow.nodes, flow.edges]);

  /** When the packet reaches each device, in ms from the start of the run. */
  const ringDelay = (id: string): number => {
    if (!route) return 0;
    const hit = route.at.find((x) => x.id === id);
    return hit ? Math.round(hit.frac * route.ms) : 0;
  };

  const animatedNodes: DeviceNode[] = useMemo(
    () =>
      flow.nodes.map((n, i) => {
        const onRoute = marks?.nodes.has(n.id) === true;
        const mark: TraceMark | undefined = onRoute ? { state: 'past', bad: marks!.bad } : undefined;
        const cls = [
          animate ? 'ndg-node-reveal' : '',
          onRoute ? `ndg-trace-node ${marks!.bad ? 'bad' : 'ok'}` : '',
          marks && !onRoute ? 'ndg-trace-dim' : '',
        ].filter(Boolean).join(' ');
        return {
          ...n,
          data: {
            ...n.data,
            trace: mark,
            traceDelay: ringDelay(n.id),
            traceStop: marks?.bad === true && marks.stop === n.id,
          },
          className: cls || undefined,
          style: animate ? { animationDelay: `${nodeDelay(flow.nodeRank.indexOf(i))}ms` } : undefined,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, animate, replayNonce, revealKey, marks, route],
  );
  const animatedEdges: Edge[] = useMemo(
    () =>
      flow.edges.map((e, i) => {
        const onRoute = marks?.edges.has(e.id) === true;
        const stepAt = trace ? trace.trace.steps.findIndex((st) => st.edgeId === e.id) : -1;
        const delay = route && stepAt > 0 ? Math.round((route.at[stepAt - 1]?.frac ?? 0) * route.ms) : 0;
        const mark: TraceMark | undefined = onRoute ? { state: 'past', bad: marks!.bad, delay } : undefined;
        const first = onRoute && trace ? trace.trace.steps[1]?.edgeId === e.id : false;
        const runner: TraceRunner | undefined =
          first && route && !reduced
            ? {
                d: route.d,
                ms: route.ms,
                bad: marks!.bad,
                shiftFrac: marks!.bad && marks!.stop ? (route.at.find((x) => x.id === marks!.stop)?.frac ?? 1) : 1,
                runKey: (trace!.key * 1000) + walkNonce,
              }
            : undefined;
        const cls = [
          animate ? `ndg-edge-reveal ${(e.data as { dashed?: boolean } | undefined)?.dashed ? 'edge-fade' : 'edge-draw'}` : '',
          mark ? `ndg-trace-edge ${mark.bad ? 'bad' : 'ok'}` : '',
          marks && !mark ? 'ndg-trace-dim' : '',
        ].filter(Boolean).join(' ');
        const color = mark ? (mark.bad ? 'var(--danger)' : 'var(--ok)') : LINK_UP;
        const size = mark ? 18 : 14;
        return {
          ...e,
          data: { ...(e.data as Record<string, unknown>), trace: mark, runner },
          selected: e.id === selectedEdge && design.links.some((l) => l.id === e.id && l.manual === true),
          className: cls || undefined,
          style: { ...e.style, ...(animate ? { animationDelay: `${edgeDelay(flow.edgeRank.indexOf(i))}ms` } : null) },
          markerStart: { type: MarkerType.ArrowClosed, color, width: size, height: size },
          markerEnd: { type: MarkerType.ArrowClosed, color, width: size, height: size },
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, animate, replayNonce, revealKey, marks, route, walkNonce, reduced, selectedEdge, design],
  );

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<DeviceNode>(animatedNodes);
  useEffect(() => {
    setRfNodes(animatedNodes);
  }, [animatedNodes, setRfNodes]);

  const onConnectEnd = (event: MouseEvent | TouchEvent, state: { fromNode?: { id: string } | null }): void => {
    const from = state.fromNode?.id;
    if (!from || !edits) return;
    const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
    const el = document.elementsFromPoint(pt.clientX, pt.clientY).map((e) => e.closest('.react-flow__node')).find((e): e is Element => e !== null);
    const to = el?.getAttribute('data-id');
    if (!to) return;
    const r = checkLink(design, from, to);
    if (!r.ok) {
      setNote({ kind: 'warn', text: `Wrong link, not made. ${r.reason}` });
      return;
    }
    edits.onLink(from, to);
    setNote({ kind: r.warn ? 'warn' : 'ok', text: `Cable added: ${from} ${r.portA} to ${to} ${r.portB} (${r.cable}).${r.warn ? ` Note: ${r.warn}` : ''}` });
  };

  return (
    <div className="canvas-stack">
      <div className="canvas panel" data-testid="topology-canvas" aria-label="Network topology" style={flow.nodes.length > 24 ? { height: 'min(86vh, 900px)' } : undefined}>
      <div className="canvas-actions">
        {trace ? (
          <span className={`trace-banner ${trace.trace.ok ? 'ok' : 'bad'}`} role="status">
            <b>{trace.trace.ok ? 'Ping works' : 'Ping fails'}</b>
            <span className="trace-path">{traceLabel(trace.trace)}</span>
          </span>
        ) : null}
        {trace ? (
          <button type="button" className="chip" onClick={() => setWalkNonce((n) => n + 1)}>
            Replay the route
          </button>
        ) : null}
        {trace && onClearTrace ? (
          <button type="button" className="chip" onClick={() => onClearTrace()}>
            Clear the route
          </button>
        ) : null}
        <button type="button" className="chip" onClick={() => { setSkipped(false); setReplayNonce((n) => n + 1); }}>
          Replay
        </button>
        <button type="button" className="chip" onClick={() => setSkipped(true)} disabled={!animate}>
          Skip
        </button>
        <span className="zoom-group" role="group" aria-label="Zoom">
          <button type="button" className="chip" onClick={() => fitRef.current?.zoomOut()} aria-label="Zoom out" title="Zoom out">&minus;</button>
          <button type="button" className="chip" onClick={() => fitRef.current?.zoomIn()} aria-label="Zoom in" title="Zoom in">+</button>
          <button type="button" className="chip" onClick={() => fitRef.current?.fit()} title="Fit the whole drawing in the frame">Fit</button>
        </span>
        {selectedLink ? (
          <button type="button" className="chip" onClick={dropSelected}>Delete cable</button>
        ) : null}
        {edits ? <button type="button" className="chip" onClick={() => edits.onUndo()} disabled={!edits.canUndo} title="Ctrl+Z">Undo</button> : null}
        {edits ? <button type="button" className="chip" onClick={() => edits.onRedo()} disabled={!edits.canRedo} title="Ctrl+Shift+Z">Redo</button> : null}
        {edits ? <button type="button" className="chip" onClick={() => edits.onResetLayout()}>Reset layout</button> : null}
      </div>
      {note ? (
        <div className={note.kind === 'warn' ? 'link-note float warn' : 'link-note float ok'} role={note.kind === 'warn' ? 'alert' : 'status'}>
          {note.text} <button type="button" className="link-btn" onClick={() => setNote(null)}>Dismiss</button>
        </div>
      ) : null}
      <ReactFlow
        key={`${flow.nodes.map((d) => d.id).join('|')}:${revealKey}:${replayNonce}:${animate ? 'anim' : 'still'}`}
        nodes={rfNodes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(e, _n, dragged) => {
          if (edits && dragged.length === 1) {
            const me = dragged[0];
            const mine = design.devices.find((d) => d.name === me.id);
            const pt = 'changedTouches' in e ? e.changedTouches[0] : e;
            const under = document
              .elementsFromPoint(pt.clientX, pt.clientY)
              .map((x) => x.closest('.react-flow__node'))
              .find((x): x is Element => x !== null && x.getAttribute('data-id') !== me.id);
            const other = design.devices.find((d) => d.name === under?.getAttribute('data-id'));
            if (mine && other && isEndDevice(mine.category) && !mine.auto && (other.category === 'switch' || isEndDevice(other.category)) && other.networkIds[0] && other.networkIds[0] !== mine.networkIds[0] && design.networks.some((n) => n.id === other.networkIds[0] && n.type === 'LAN')) {
              const why = edits.onMoveDevice(mine.name, other.networkIds[0]);
              const lan = design.networks.find((n) => n.id === other.networkIds[0])?.name ?? '';
              setNote(why ? { kind: 'warn', text: `Not moved. ${why}` } : { kind: 'ok', text: `${mine.name} moved to ${lan}.` });
              if (why) edits.onMove({ [me.id]: { x: Math.round(me.position.x), y: Math.round(me.position.y) } });
              return;
            }
          }
          edits?.onMove(Object.fromEntries(dragged.map((d) => [d.id, { x: Math.round(d.position.x), y: Math.round(d.position.y) }])))
        }}
        onConnectEnd={onConnectEnd as never}
        onEdgeClick={(_e, edge) => {
          const link = design.links.find((l) => l.id === edge.id);
          setSelectedEdge(link?.manual === true ? edge.id : null);
        }}
        onPaneClick={() => setSelectedEdge(null)}
        onEdgesDelete={(del) => {
          const by = new Map(design.links.map((l) => [l.id, l]));
          edits?.onUnlink(del.map((d) => by.get(d.id)).filter((l): l is NonNullable<typeof l> => !!l && l.manual === true).map((l) => ({ a: l.from.device, b: l.to.device })));
        }}
        edges={animatedEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.05}
        nodesConnectable={Boolean(edits)}
        proOptions={{ hideAttribution: true }}
      >
        <FullGraphExporter />
        <FitKeeper fitRef={fitRef} />
        <Background color="var(--grid)" gap={22} />
      </ReactFlow>
      </div>
      {edits ? <p className="hint canvas-hint">Drag a device to move it. Drag from the small dot under a device onto another device to add a cable. Click a cable you added and press Delete to remove it.</p> : null}
      <ul className="legend">
        <li><i style={{ background: 'var(--cable-copper)' }} /> Copper Straight-Through</li>
        <li><i style={{ background: 'var(--cable-copper)', backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 3px, var(--surface) 3px 6px)' }} /> Copper Cross-Over</li>
        <li><i style={{ background: 'var(--cable-serial)' }} /> Serial DCE</li>
        <li><i style={{ background: 'var(--cable-console)' }} /> Console</li>
        <li><i style={{ background: LINK_UP, clipPath: 'polygon(50% 0, 100% 100%, 0 100%)', borderRadius: 0 }} /> link up (after you paste the configs)</li>
        <li className="mono">ports for every cable are in the Cables tab</li>
      </ul>
    </div>
  );
}
