// Oscilloscope neural pipeline graph coordinates, channel palette, and causal path isolation.

export const VIEWBOX = { width: 1520, height: 680 };

export const CHANNELS = {
  dental: '#3df5a7',
  medical: '#4dd8ff',
  weather: '#ffb84d',
  calendar: '#8ea6ff',
  npi: '#79e8c8',
  surge: '#ff5c77',
  savings: '#ffd166',
  neutral: '#9ec4b7',
};

export const STAGE_DEFS = [
  { id: 'sources', label: 'SOURCES', x: 110, cameraShiftX: 0 },
  { id: 'features', label: 'FEATURES', x: 360, cameraShiftX: -175 },
  { id: 'neural', label: 'NEURAL', x: 745, cameraShiftX: -520 },
  { id: 'surge', label: 'SURGE', x: 1075, cameraShiftX: -720 },
  { id: 'gpu', label: 'GPU', x: 1235, cameraShiftX: -760 },
  { id: 'savings', label: 'SAVINGS', x: 1420, cameraShiftX: -900 },
];

export const FEATURE_META = [
  { id: 'feat-0', index: 0, code: 'D·VEL', name: 'Dental velocity', channel: 'dental', source: 'src-trends' },
  { id: 'feat-1', index: 1, code: 'M·VEL', name: 'Medical velocity', channel: 'medical', source: 'src-trends' },
  { id: 'feat-2', index: 2, code: 'D·ACC', name: 'Dental accel', channel: 'dental', source: 'src-trends' },
  { id: 'feat-3', index: 3, code: 'M·ACC', name: 'Medical accel', channel: 'medical', source: 'src-trends' },
  { id: 'feat-4', index: 4, code: 'FFT·Δ', name: 'FFT residual', channel: 'dental', source: 'src-trends' },
  { id: 'feat-5', index: 5, code: 'WK·PWR', name: 'Weekly harmonic', channel: 'medical', source: 'src-trends' },
  { id: 'feat-6', index: 6, code: 'SIN·7D', name: 'Weekday sin', channel: 'calendar', source: 'src-calendar' },
  { id: 'feat-7', index: 7, code: 'COS·7D', name: 'Weekday cos', channel: 'calendar', source: 'src-calendar' },
  { id: 'feat-8', index: 8, code: 'Q4·RSH', name: 'Q4 benefit flag', channel: 'calendar', source: 'src-calendar' },
  { id: 'feat-9', index: 9, code: 'WX·SHK', name: 'Weather shock', channel: 'weather', source: 'src-weather' },
];

const FEATURE_TO_GRU = {
  'feat-0': [0, 1, 3],
  'feat-1': [0, 2, 4],
  'feat-2': [1, 2, 5],
  'feat-3': [2, 3, 6],
  'feat-4': [1, 4, 7],
  'feat-5': [3, 5, 6],
  'feat-6': [4, 5, 7],
  'feat-7': [4, 6, 7],
  'feat-8': [0, 5, 7],
  'feat-9': [3, 6, 7],
};

export const NODES = [
  { id: 'src-trends', stage: 'sources', sourceTab: 'trends', x: 108, y: 164, label: 'TRENDS', channel: 'dental', kind: 'source' },
  { id: 'src-calendar', stage: 'sources', sourceTab: 'calendar', x: 108, y: 368, label: 'CYCLE', channel: 'calendar', kind: 'source' },
  { id: 'src-weather', stage: 'sources', sourceTab: 'weather', x: 108, y: 492, label: 'WEATHER', channel: 'weather', kind: 'source' },
  { id: 'src-npi', stage: 'sources', sourceTab: 'npi', x: 108, y: 598, label: 'NPI CAM', channel: 'npi', kind: 'source' },
  ...FEATURE_META.map((f, i) => ({
    id: f.id,
    stage: 'features',
    featureIndex: f.index,
    x: 360,
    y: 72 + i * 48,
    label: f.code,
    name: f.name,
    channel: f.channel,
    kind: 'feature',
  })),
  ...Array.from({ length: 8 }, (_, g) => ({
    id: `gru-${g}`,
    stage: 'neural',
    gruIndex: g,
    x: 655,
    y: 96 + g * 53,
    label: `H${g + 1}`,
    channel: 'dental',
    kind: 'gru',
  })),
  { id: 'attn', stage: 'neural', x: 890, y: 282, label: 'ATTN·14D', channel: 'medical', kind: 'attention' },
  { id: 'surge', stage: 'surge', x: 1068, y: 282, label: '72H SURGE', channel: 'surge', kind: 'surge' },
  { id: 'gpu', stage: 'gpu', x: 1235, y: 332, label: 'GPU BUS', channel: 'npi', kind: 'gpu' },
  { id: 'savings', stage: 'savings', x: 1420, y: 332, label: 'SAVINGS · $', channel: 'savings', kind: 'savings' },
];

export const NODE_MAP = Object.fromEntries(NODES.map(n => [n.id, n]));

function buildEdges() {
  const edges = [];
  for (const f of FEATURE_META) {
    edges.push({
      id: `e:${f.source}->${f.id}`,
      from: f.source,
      to: f.id,
      channel: f.channel,
      layer: 'source-feature',
      featureIndex: f.index,
    });
  }
  for (const f of FEATURE_META) {
    for (const g of FEATURE_TO_GRU[f.id]) {
      edges.push({
        id: `e:${f.id}->gru-${g}`,
        from: f.id,
        to: `gru-${g}`,
        channel: f.channel,
        layer: 'feature-gru',
        featureIndex: f.index,
        gruIndex: g,
      });
    }
  }
  for (let g = 0; g < 8; g += 1) {
    edges.push({
      id: `e:gru-${g}->attn`,
      from: `gru-${g}`,
      to: 'attn',
      channel: 'dental',
      layer: 'gru-attn',
      gruIndex: g,
    });
  }
  edges.push({ id: 'e:attn->surge', from: 'attn', to: 'surge', channel: 'surge', layer: 'attn-surge' });
  edges.push({ id: 'e:surge->gpu', from: 'surge', to: 'gpu', channel: 'surge', layer: 'surge-gpu' });
  edges.push({ id: 'e:src-npi->gpu', from: 'src-npi', to: 'gpu', channel: 'npi', layer: 'capacity-bus' });
  edges.push({ id: 'e:gpu->savings', from: 'gpu', to: 'savings', channel: 'savings', layer: 'gpu-savings' });
  return edges;
}

export const EDGES = buildEdges();
export const EDGE_MAP = Object.fromEntries(EDGES.map(e => [e.id, e]));

const INCOMING = new Map();
const OUTGOING = new Map();
for (const edge of EDGES) {
  if (!OUTGOING.has(edge.from)) OUTGOING.set(edge.from, []);
  if (!INCOMING.has(edge.to)) INCOMING.set(edge.to, []);
  OUTGOING.get(edge.from).push(edge);
  INCOMING.get(edge.to).push(edge);
}

function walkUpstream(startNode, nodes, edges) {
  const queue = [startNode];
  const visited = new Set([startNode]);
  while (queue.length) {
    const cur = queue.shift();
    for (const edge of INCOMING.get(cur) || []) {
      edges.add(edge.id);
      if (!visited.has(edge.from)) {
        visited.add(edge.from);
        nodes.add(edge.from);
        queue.push(edge.from);
      }
    }
  }
}

function walkDownstream(startNode, nodes, edges) {
  const queue = [startNode];
  const visited = new Set([startNode]);
  while (queue.length) {
    const cur = queue.shift();
    for (const edge of OUTGOING.get(cur) || []) {
      edges.add(edge.id);
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        nodes.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
}

/**
 * Given a hovered node ID or edge ID, return the full causal upstream + downstream
 * sets of node IDs and edge IDs to illuminate while dimming the rest of the network.
 */
export function getHighlightedSet(hoveredId) {
  if (!hoveredId) return null;
  const nodes = new Set();
  const edges = new Set();

  if (EDGE_MAP[hoveredId]) {
    const edge = EDGE_MAP[hoveredId];
    edges.add(edge.id);
    nodes.add(edge.from);
    nodes.add(edge.to);
    walkUpstream(edge.from, nodes, edges);
    walkDownstream(edge.to, nodes, edges);
    return { nodes, edges };
  }

  if (NODE_MAP[hoveredId]) {
    nodes.add(hoveredId);
    walkUpstream(hoveredId, nodes, edges);
    walkDownstream(hoveredId, nodes, edges);
    return { nodes, edges };
  }

  return null;
}

export function edgePath(edge) {
  const a = NODE_MAP[edge.from];
  const b = NODE_MAP[edge.to];
  if (!a || !b) return '';
  if (edge.layer === 'capacity-bus') {
    return `M ${a.x + 26} ${a.y} C ${a.x + 280} ${a.y + 38}, ${b.x - 300} ${a.y + 38}, ${b.x - 36} ${b.y + 22}`;
  }
  const dx = Math.abs(b.x - a.x) * 0.48;
  return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
}
