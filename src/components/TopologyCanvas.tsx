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

import type { Device, Link, NetworkDesign } from '../types/network';
import { layoutDevices } from '../utils/layout';
import { DeviceIcon } from './icons/DeviceIcons';

type DeviceNodeData = { device: Device } & Record<string, unknown>;
type DeviceNode = Node<DeviceNodeData, 'device'>;

function DeviceNodeView({ data }: NodeProps<DeviceNode>): ReactElement {
  const d = data.device;
  return (
    <div className="dev-node">
      <Handle type="target" position={Position.Top} />
      <DeviceIcon kind={d.kind} size={60} />
      <div className="dev-name">
        {d.name}
        {d.count && d.count > 1 ? <span className="badge">x{d.count}</span> : null}
      </div>
      <div className="dev-model">{d.model}</div>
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

const EDGE_COLORS: Record<Link['kind'], string> = {
  routed: '#22D3EE',
  trunk: '#8B5CF6',
  uplink: '#8B5CF6',
  access: '#8493B0',
};

function buildGraph(design: NetworkDesign): { nodes: DeviceNode[]; edges: Edge[] } {
  const pos = new Map(layoutDevices(design.devices).map((p) => [p.id, p]));
  const nodes: DeviceNode[] = design.devices.map((device) => ({
    id: device.id,
    type: 'device',
    position: { x: pos.get(device.id)?.x ?? 0, y: pos.get(device.id)?.y ?? 0 },
    data: { device },
  }));
  const edges: Edge[] = design.links.map((l) => ({
    id: l.id,
    source: l.from.device,
    target: l.to.device,
    type: 'port',
    label: `${l.from.port} | ${l.to.port}`,
    animated: l.kind !== 'access',
    style: { stroke: EDGE_COLORS[l.kind], strokeWidth: 2 },
    markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLORS[l.kind], width: 12, height: 12 },
  }));
  return { nodes, edges };
}

export function TopologyCanvas({ design }: { design: NetworkDesign }): ReactElement {
  const { nodes, edges } = useMemo(() => buildGraph(design), [design]);
  return (
    <div className="canvas panel" data-testid="topology-canvas" aria-label="Network topology">
      <ReactFlow
        key={design.devices.map((d) => d.id).join('|')}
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
        <li><i style={{ background: '#22D3EE' }} /> routed /30</li>
        <li><i style={{ background: '#8B5CF6' }} /> trunk</li>
        <li><i style={{ background: '#8493B0' }} /> access</li>
      </ul>
    </div>
  );
}
