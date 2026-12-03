import {
  BaseEdge,
  Background,
  Controls,
  getStraightPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  getNodesBounds,
  getViewportForBounds,
  useReactFlow,
} from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';

import type { Design } from '../types/project';
import { setFullGraphExporter } from '../utils/canvasExport';
import { buildGraph } from '../utils/layout';
import type { GraphNode } from '../utils/layout';
import { DeviceIcon } from './icons/DeviceIcons';

type DeviceNodeData = { node: GraphNode } & Record<string, unknown>;
type DeviceNode = Node<DeviceNodeData, 'device'>;

/** PT-style node: just the device icon with the name and model printed underneath, no box. */
const ICON = 64;

function DeviceNodeView({ data }: NodeProps<DeviceNode>): ReactElement {
  const d = data.node;
  // Both handles sit at the icon's center; the edge trims itself back to the icon edge, so a
  // link always touches the icon exactly, whichever device is the edge's source.
  const center = { top: ICON / 2, bottom: 'auto' as const, left: '50%', transform: 'translate(-50%, -50%)' };
  return (
    <div className="dev-node" title={`${d.label} - ${d.model}`}>
      <Handle type="target" position={Position.Top} style={center} />
      <DeviceIcon kind={d.category} size={ICON} />
      <div className="dev-name">
        {d.label}
        {d.auto ? <span className="badge">auto</span> : null}
      </div>
      <div className="dev-model">{d.model}</div>
      <Handle type="source" position={Position.Bottom} style={center} />
    </div>
  );
}

const nodeTypes = { device: DeviceNodeView };

/**
 * Registers a PNG renderer for the WHOLE graph (not just what is on screen). It sizes the
 * image to the graph bounds, so a 48-device office exports at full detail instead of tiny specks.
 */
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
      const blob = await toBlob(vp, {
        backgroundColor: '#070B14',
        width: w,
        height: h,
        pixelRatio: scale,
        style: { width: `${w}px`, height: `${h}px`, transform: `translate(${v.x}px, ${v.y}px) scale(${v.zoom})` },
      });
      if (blob === null) throw new Error('PNG export failed: the browser could not render the graph.');
      return blob;
    });
    return () => setFullGraphExporter(null);
  }, [getNodes]);
  return null;
}

/**
 * Straight PT-style link. Handles sit at each icon's center, so the line is clipped back by
 * the icon radius at both ends: the cable and its green link-up triangle stop right at the
 * icon edge - touching the device, never floating and never crossing it.
 */
const ICON_R = 30;

function PortEdge(props: EdgeProps): ReactElement {
  const { sourceX, sourceY, targetX, targetY, style, markerEnd, markerStart, id } = props;
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const len = Math.hypot(dx, dy);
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
  const [path] = getStraightPath({ sourceX: sx, sourceY: sy, targetX: tx, targetY: ty });
  return <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} markerStart={markerStart} />;
}

const edgeTypes = { port: PortEdge };

const CABLE_STYLE: Record<string, { color: string; dash?: string; width?: number }> = {
  // Colors echo Packet Tracer's own cable icons: copper is dark there, so on this dark
  // canvas copper is light; serial is red and console is light blue, as in PT.
  'Copper Straight-Through': { color: '#C7D2E8', width: 2 },
  'Copper Cross-Over': { color: '#C7D2E8', dash: '8 6', width: 2.5 },
  'Serial DCE': { color: '#F43F5E', width: 2.5 },
  Console: { color: '#7DD3FC', dash: '2 4', width: 2 },
};

/** Green end triangles, as PT shows a link once it is up. */
const LINK_UP = '#3DDC74';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export function TopologyCanvas({ design, revealKey }: { design: Design; revealKey: number }): ReactElement {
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
        ariaLabel: `${e.source} to ${e.target}: ${e.label}, ${e.cable}`,
        data: { dashed: st.dash !== undefined, core: e.kind !== 'access' },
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
  }, [revealKey, design]);

  const animate = !skipped && !reduced;
  const nodeDelay = (rank: number): number => Math.min(rank * 140, 3500);
  const edgeDelay = (rank: number): number => Math.min(flow.nodes.length * 140 + rank * 170, 3500 + 5000);

  const animatedNodes: DeviceNode[] = useMemo(
    () =>
      flow.nodes.map((n, i) => ({
        ...n,
        className: animate ? 'ndg-node-reveal' : undefined,
        style: animate ? { animationDelay: `${nodeDelay(flow.nodeRank.indexOf(i))}ms` } : undefined,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, animate, replayNonce, revealKey],
  );
  const animatedEdges: Edge[] = useMemo(
    () =>
      flow.edges.map((e, i) => ({
        ...e,
        className: animate ? (`ndg-edge-reveal ${(e.data as { dashed?: boolean } | undefined)?.dashed ? 'edge-fade' : 'edge-draw'}`) : undefined,
        style: { ...e.style, ...(animate ? { animationDelay: `${edgeDelay(flow.edgeRank.indexOf(i))}ms` } : null) },
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, animate, replayNonce, revealKey],
  );

  return (
    <div className="canvas-stack">
      <div className="canvas panel" data-testid="topology-canvas" aria-label="Network topology" style={flow.nodes.length > 24 ? { height: 'min(86vh, 900px)' } : undefined}>
      <div className="canvas-actions">
        <button type="button" className="chip" onClick={() => { setSkipped(false); setReplayNonce((n) => n + 1); }}>
          Replay
        </button>
        <button type="button" className="chip" onClick={() => setSkipped(true)} disabled={!animate}>
          Skip
        </button>
      </div>
      <ReactFlow
        key={`${flow.nodes.map((d) => d.id).join('|')}:${revealKey}:${replayNonce}:${animate ? 'anim' : 'still'}`}
        nodes={animatedNodes}
        edges={animatedEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.2}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <FullGraphExporter />
        <Background color="#1F2A44" gap={22} />
        <Controls showInteractive={false} />
      </ReactFlow>
      </div>
      <ul className="legend">
        <li><i style={{ background: '#C7D2E8' }} /> Copper Straight-Through</li>
        <li><i style={{ background: '#C7D2E8', backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 3px, #0B1220 3px 6px)' }} /> Copper Cross-Over</li>
        <li><i style={{ background: '#F43F5E' }} /> Serial DCE</li>
        <li><i style={{ background: '#7DD3FC' }} /> Console</li>
        <li><i style={{ background: LINK_UP, clipPath: 'polygon(50% 0, 100% 100%, 0 100%)', borderRadius: 0 }} /> link up (after you paste the configs)</li>
        <li className="mono">ports for every cable are in the Cables tab</li>
      </ul>
    </div>
  );
}
