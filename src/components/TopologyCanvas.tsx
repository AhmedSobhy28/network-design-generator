import {
  BaseEdge,
  Background,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
} from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useMemo } from 'react';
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
      <DeviceIcon kind={d.category} size={60} />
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

/**
 * Bezier edge whose port label sits 70% of the way to the target, so labels of
 * edges that leave the same device do not stack on top of each other.
 */
function PortEdge(props: EdgeProps): ReactElement {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, markerEnd, label, id } = props;
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const lx = sourceX + (targetX - sourceX) * 0.7;
  const ly = sourceY + (targetY - sourceY) * 0.7;
  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
      {label ? (
        <EdgeLabelRenderer>
          <div
            className="edge-label mono"
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const edgeTypes = { port: PortEdge };

const CABLE_STYLE: Record<string, { color: string; dash?: string }> = {
  'Copper straight-through': { color: '#8FA3C7' },
  'Copper cross-over': { color: '#22D3EE', dash: '7 5' },
  'Serial DCE': { color: '#FF6B8B' },
  Console: { color: '#FBBF24', dash: '2 4' },
};

function toFlow(design: Design): { nodes: DeviceNode[]; edges: Edge[] } {
  const g = buildGraph(design);
  const nodes: DeviceNode[] = g.nodes.map((n) => ({
    id: n.id,
    type: 'device',
    position: { x: n.x, y: n.y },
    data: { node: n },
  }));
  const edges: Edge[] = g.edges.map((e) => {
    const st = CABLE_STYLE[e.cable] ?? CABLE_STYLE['Copper straight-through'];
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'port',
      label: e.label,
      animated: e.kind === 'wan',
      style: { stroke: st.color, strokeWidth: 2, strokeDasharray: st.dash },
      markerEnd: { type: MarkerType.ArrowClosed, color: st.color, width: 12, height: 12 },
    };
  });
  return { nodes, edges };
}

export function TopologyCanvas({ design }: { design: Design }): ReactElement {
  const { nodes, edges } = useMemo(() => toFlow(design), [design]);
  return (
    <div className="canvas panel" data-testid="topology-canvas" aria-label="Network topology">
      <ReactFlow
        key={nodes.map((d) => d.id).join('|')}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.2}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#1F2A44" gap={22} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <ul className="legend">
        <li><i style={{ background: '#8FA3C7' }} /> straight-through</li>
        <li><i style={{ background: '#22D3EE' }} /> cross-over</li>
        <li><i style={{ background: '#FF6B8B' }} /> serial DCE</li>
        <li className="mono">label = port on the upper device | port on the lower device</li>
      </ul>
    </div>
  );
}
