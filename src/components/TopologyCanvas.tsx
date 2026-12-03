import {
  BaseEdge,
  Background,
  Controls,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
} from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';

import type { Design } from '../types/project';
import { buildGraph } from '../utils/layout';
import type { GraphNode } from '../utils/layout';
import { DeviceIcon } from './icons/DeviceIcons';

type DeviceNodeData = { node: GraphNode } & Record<string, unknown>;
type DeviceNode = Node<DeviceNodeData, 'device'>;

function DeviceNodeView({ data }: NodeProps<DeviceNode>): ReactElement {
  const d = data.node;
  return (
    <div className="dev-node" title={d.members.join(', ')}>
      <Handle type="target" position={Position.Top} />
      <DeviceIcon kind={d.category} size={76} />
      <div className="dev-name">
        {d.label}
        {d.auto ? <span className="badge">auto</span> : null}
      </div>
      <div className="dev-model">{d.model}</div>
      {d.members.length > 1 ? <div className="dev-model mono">{d.members[0]} to {d.members[d.members.length - 1]}</div> : null}
      {d.ip ? <div className="dev-ip mono">{d.ip}</div> : null}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { device: DeviceNodeView };

/** Orthogonal (right-angle) edge with a calm port label at the midpoint. */
function PortEdge(props: EdgeProps): ReactElement {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, markerEnd, label, id, data } = props;
  const [path, lx, ly] = getSmoothStepPath({
    sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 14,
  });
  const reveal = (data as { reveal?: boolean; labelDelay?: string } | undefined)?.reveal === true;
  const labelDelay = (data as { labelDelay?: string } | undefined)?.labelDelay;
  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
      {label ? (
        <EdgeLabelRenderer>
          <div
            className={reveal ? 'edge-label mono reveal' : 'edge-label mono'}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, animationDelay: labelDelay }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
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
        label: e.label,
        data: { dashed: st.dash !== undefined, core: e.kind !== 'access' },
        style: { stroke: st.color, strokeWidth: st.width ?? 2, strokeDasharray: st.dash },
        markerEnd: { type: MarkerType.ArrowClosed, color: st.color, width: 12, height: 12 },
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
        data: animate ? { dashed: (e.data as { dashed?: boolean } | undefined)?.dashed, reveal: true, labelDelay: `${edgeDelay(flow.edgeRank.indexOf(i)) + 400}ms` } : e.data,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow, animate, replayNonce, revealKey],
  );

  return (
    <div className="canvas panel" data-testid="topology-canvas" aria-label="Network topology">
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
        <Background color="#1F2A44" gap={22} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <ul className="legend">
        <li><i style={{ background: '#C7D2E8' }} /> Copper Straight-Through</li>
        <li><i style={{ background: '#C7D2E8', backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 3px, #0B1220 3px 6px)' }} /> Copper Cross-Over</li>
        <li><i style={{ background: '#F43F5E' }} /> Serial DCE</li>
        <li><i style={{ background: '#7DD3FC' }} /> Console</li>
        <li className="mono">label: upper port | lower port</li>
      </ul>
    </div>
  );
}
