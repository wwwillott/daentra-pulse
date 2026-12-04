import { useMemo } from 'react';
import Magnet from '../vendor/Magnet';
import CountUp from '../vendor/CountUp';
import {
  CHANNELS,
  EDGES,
  FEATURE_META,
  NODES,
  NODE_MAP,
  VIEWBOX,
  edgePath,
  getHighlightedSet,
} from './topology.mjs';

function SourceVectorIcon({ kind }) {
  if (kind === 'npi') {
    return (
      <svg viewBox="0 0 28 28" className="src-svg" aria-hidden="true">
        <rect x="3" y="6" width="22" height="16" rx="3" />
        <circle cx="14" cy="14" r="4.5" />
        <path d="M8 6V4h4M19 9h2" />
      </svg>
    );
  }
  if (kind === 'trends') {
    return (
      <svg viewBox="0 0 28 28" className="src-svg" aria-hidden="true">
        <path d="M3 16h4l3-8 4 12 3-7 2 3h6" />
        <circle cx="24" cy="16" r="1.5" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (kind === 'weather') {
    return (
      <svg viewBox="0 0 28 28" className="src-svg" aria-hidden="true">
        <path d="M7 18h13a4 4 0 0 0 .5-7.96A5.5 5.5 0 0 0 9.6 9.2 4.2 4.2 0 0 0 7 18Z" />
        <path d="M10 21l-1.5 3M15 21l-1.5 3M20 21l-1.5 3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className="src-svg" aria-hidden="true">
      <circle cx="14" cy="14" r="9.5" />
      <path d="M7.5 14c2-4.5 4.5-4.5 6.5 0s4.5 4.5 6.5 0" />
    </svg>
  );
}

export default function NeuralCanvas({
  scenarioData,
  allocation,
  activeStage,
  activeSourceTab,
  hoveredId,
  onHover,
  onSelectStage,
  onSelectSource,
  reducedMotion = false,
}) {
  const importance = scenarioData?.input_importance || [];
  const hiddenGroups = scenarioData?.hidden_groups || [];
  const attention = scenarioData?.attention_weights || [];
  const latestFeatures = scenarioData?.latest_features || [];
  const surge = Number(scenarioData?.surge_multiplier ?? 1.0);
  const dynamicGpus = Number(allocation?.metrics?.dynamic_gpus_allocated ?? 0);
  const staticGpus = Number(allocation?.metrics?.static_gpus_required ?? 0);
  const clinicCount = Number(allocation?.metrics?.clinic_count ?? 0);

  const highlighted = useMemo(() => getHighlightedSet(hoveredId), [hoveredId]);

  const maxImportance = Math.max(...importance, 0.01);
  const maxAttention = Math.max(...attention, 0.01);
  const hiddenAbsMax = Math.max(...hiddenGroups.map(v => Math.abs(v)), 0.01);

  const edgeState = edge => {
    if (!highlighted) return 'idle';
    return highlighted.edges.has(edge.id) ? 'hot' : 'dim';
  };

  const nodeState = node => {
    if (!highlighted) return 'idle';
    return highlighted.nodes.has(node.id) ? 'hot' : 'dim';
  };

  const edgeStrokeWidth = edge => {
    const state = edgeState(edge);
    if (edge.layer === 'attn-surge' || edge.layer === 'surge-gpu') {
      return state === 'hot' ? 3.8 : 2.6;
    }
    if (edge.layer === 'capacity-bus') {
      return state === 'hot' ? 3.4 : 2.1;
    }
    if (edge.featureIndex !== undefined) {
      const imp = (importance[edge.featureIndex] || 0) / maxImportance;
      return (state === 'hot' ? 2.1 : 1.05) + imp * 1.4;
    }
    if (edge.gruIndex !== undefined) {
      const act = Math.abs(hiddenGroups[edge.gruIndex] || 0) / hiddenAbsMax;
      return (state === 'hot' ? 2.0 : 1.1) + act * 1.2;
    }
    return state === 'hot' ? 2.2 : 1.2;
  };

  const hoveredNode = hoveredId && NODE_MAP[hoveredId] ? NODE_MAP[hoveredId] : null;
  const sourceNodes = NODES.filter(n => n.kind === 'source');
  const featureNodes = NODES.filter(n => n.kind === 'feature');
  const gruNodes = NODES.filter(n => n.kind === 'gru');
  const attnNode = NODE_MAP.attn;
  const surgeNode = NODE_MAP.surge;
  const gpuNode = NODE_MAP.gpu;

  const isStageActive = stageId => activeStage === stageId;

  return (
    <div className="scope-canvas-stage" data-has-hover={Boolean(highlighted)}>
      <svg
        className="scope-svg"
        viewBox={`0 0 ${VIEWBOX.width} ${VIEWBOX.height}`}
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label="Interactive neural network pipeline oscilloscope"
      >
        <defs>
          <filter id="phosphor-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="phosphor-hot" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Oscilloscope graticule grid */}
        <g className="scope-graticule" aria-hidden="true">
          {Array.from({ length: 13 }, (_, i) => (
            <line key={`vg-${i}`} x1={i * 110 + 20} y1={18} x2={i * 110 + 20} y2={VIEWBOX.height - 18} />
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <line key={`hg-${i}`} x1={18} y1={i * 105 + 25} x2={VIEWBOX.width - 18} y2={i * 105 + 25} />
          ))}
          <line x1={18} y1={340} x2={VIEWBOX.width - 18} y2={340} className="graticule-axis" />
          {/* Stage guide columns */}
          {[360, 655, 890, 1075, 1252].map(x => (
            <line key={`col-${x}`} x1={x} y1={28} x2={x} y2={VIEWBOX.height - 28} className="graticule-stage-line" />
          ))}
        </g>

        {/* Stage headers at top of graticule (ultra minimal) */}
        <g className="stage-headers" aria-hidden="true">
          {[
            { id: 'sources', x: 108, text: 'INPUTS' },
            { id: 'features', x: 360, text: 'FEATURES · 10' },
            { id: 'neural', x: 772, text: 'GRU · ATTENTION' },
            { id: 'surge', x: 1075, text: '72H SURGE' },
            { id: 'gpu', x: 1252, text: 'GPU BUS' },
          ].map(h => (
            <text
              key={h.id}
              x={h.x}
              y={30}
              textAnchor="middle"
              className={`stage-header-text${isStageActive(h.id) ? ' is-active' : ''}`}
            >
              {h.text}
            </text>
          ))}
        </g>

        {/* Neural threads (edges) */}
        <g className="scope-threads">
          {EDGES.map(edge => {
            const state = edgeState(edge);
            const pathD = edgePath(edge);
            const color = CHANNELS[edge.channel] || CHANNELS.neutral;
            const sw = edgeStrokeWidth(edge);
            return (
              <g key={edge.id} className="thread-group" data-state={state}>
                <path
                  d={pathD}
                  className={`thread-line${!reducedMotion && state !== 'dim' ? ' thread-pulse' : ''}`}
                  stroke={color}
                  strokeWidth={sw}
                  filter={state === 'hot' ? 'url(#phosphor-hot)' : undefined}
                />
                <path
                  d={pathD}
                  className="thread-hit"
                  onPointerEnter={() => onHover(edge.id)}
                  onPointerLeave={() => onHover(null)}
                />
              </g>
            );
          })}
        </g>

        {/* Capacity bus micro-label */}
        <text
          x={680}
          y={626}
          textAnchor="middle"
          className="capacity-bus-tag"
          data-state={
            !highlighted ? 'idle' : highlighted.edges.has('e:src-npi->gpu') ? 'hot' : 'dim'
          }
        >
          {`${clinicCount} CLINICS · CAPACITY BUS`}
        </text>

        {/* Feature nodes (10) */}
        {featureNodes.map(node => {
          const state = nodeState(node);
          const color = CHANNELS[node.channel];
          const imp = (importance[node.featureIndex] || 0) / maxImportance;
          const r = 10 + imp * 7;
          const val = latestFeatures[node.featureIndex] ?? 0;
          return (
            <g
              key={node.id}
              transform={`translate(${node.x}, ${node.y})`}
              className={`scope-node scope-node--feature${isStageActive('features') ? ' is-selected' : ''}`}
              data-state={state}
              role="button"
              tabIndex={0}
              aria-label={`${node.name} feature stage`}
              onPointerEnter={() => onHover(node.id)}
              onPointerLeave={() => onHover(null)}
              onFocus={() => onHover(node.id)}
              onBlur={() => onHover(null)}
              onClick={() => onSelectStage('features')}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStage('features');
                }
              }}
            >
              <circle r={r + 8} fill="transparent" />
              <circle
                r={r}
                className="node-core"
                stroke={color}
                fill="#071311"
                filter={state === 'hot' ? 'url(#phosphor-hot)' : 'url(#phosphor-glow)'}
              />
              <circle r={Math.max(2.5, imp * 5.5)} fill={color} opacity={0.85} />
              <text x={20} y={4} className="node-code" fill={color}>
                {node.label}
              </text>
              <text x={-18} y={4} textAnchor="end" className="node-val">
                {Number(val).toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* GRU hidden group nodes (8) */}
        {gruNodes.map(node => {
          const state = nodeState(node);
          const rawAct = hiddenGroups[node.gruIndex] ?? 0;
          const norm = Math.abs(rawAct) / hiddenAbsMax;
          const color = rawAct >= 0 ? CHANNELS.dental : CHANNELS.medical;
          const r = 14 + norm * 6;
          return (
            <g
              key={node.id}
              transform={`translate(${node.x}, ${node.y})`}
              className={`scope-node scope-node--gru${isStageActive('neural') ? ' is-selected' : ''}`}
              data-state={state}
              role="button"
              tabIndex={0}
              aria-label={`GRU cluster ${node.label}`}
              onPointerEnter={() => onHover(node.id)}
              onPointerLeave={() => onHover(null)}
              onFocus={() => onHover(node.id)}
              onBlur={() => onHover(null)}
              onClick={() => onSelectStage('neural')}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStage('neural');
                }
              }}
            >
              <circle r={r + 8} fill="transparent" />
              <rect
                x={-r}
                y={-r}
                width={r * 2}
                height={r * 2}
                rx={6}
                className="node-core"
                stroke={color}
                fill="#071311"
                filter={state === 'hot' ? 'url(#phosphor-hot)' : 'url(#phosphor-glow)'}
              />
              <text y={4} textAnchor="middle" className="node-code" fill={color}>
                {node.label}
              </text>
            </g>
          );
        })}

        {/* Temporal Attention Collector */}
        <g
          transform={`translate(${attnNode.x}, ${attnNode.y})`}
          className={`scope-node scope-node--attn${isStageActive('neural') ? ' is-selected' : ''}`}
          data-state={nodeState(attnNode)}
          role="button"
          tabIndex={0}
          aria-label="14-day temporal attention stage"
          onPointerEnter={() => onHover('attn')}
          onPointerLeave={() => onHover(null)}
          onFocus={() => onHover('attn')}
          onBlur={() => onHover(null)}
          onClick={() => onSelectStage('neural')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectStage('neural');
            }
          }}
        >
          <rect
            x={-28}
            y={-88}
            width={56}
            height={176}
            rx={10}
            className="node-core"
            stroke={CHANNELS.medical}
            fill="#071311"
            filter={nodeState(attnNode) === 'hot' ? 'url(#phosphor-hot)' : 'url(#phosphor-glow)'}
          />
          {attention.slice(0, 14).map((w, idx) => {
            const barW = Math.max(4, (w / maxAttention) * 38);
            const isPeak = w === Math.max(...attention);
            return (
              <rect
                key={`aw-${idx}`}
                x={-19}
                y={-70 + idx * 10}
                width={barW}
                height={6}
                rx={1.5}
                fill={isPeak ? CHANNELS.weather : CHANNELS.medical}
                opacity={isPeak ? 1 : 0.72}
              />
            );
          })}
          <text y={108} textAnchor="middle" className="node-code" fill={CHANNELS.medical}>
            ATTN
          </text>
        </g>

        {/* 72H Surge Prediction Output Node */}
        <g
          transform={`translate(${surgeNode.x}, ${surgeNode.y})`}
          className={`scope-node scope-node--surge${isStageActive('surge') ? ' is-selected' : ''}`}
          data-state={nodeState(surgeNode)}
          role="button"
          tabIndex={0}
          aria-label={`72-hour surge prediction ${surge.toFixed(2)}x`}
          onPointerEnter={() => onHover('surge')}
          onPointerLeave={() => onHover(null)}
          onFocus={() => onHover('surge')}
          onBlur={() => onHover(null)}
          onClick={() => onSelectStage('surge')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectStage('surge');
            }
          }}
        >
          <circle r={54} fill="transparent" />
          <circle
            r={44}
            className="node-core"
            stroke={surge >= 1.4 ? CHANNELS.surge : CHANNELS.dental}
            fill="#081312"
            strokeWidth="2.2"
            filter={nodeState(surgeNode) === 'hot' ? 'url(#phosphor-hot)' : 'url(#phosphor-glow)'}
          />
          <circle
            r={37}
            fill="none"
            stroke={surge >= 1.4 ? CHANNELS.surge : CHANNELS.dental}
            strokeWidth="1"
            strokeDasharray="3 4"
            opacity="0.55"
          />
          <text y={-18} textAnchor="middle" className="node-micro">
            72H
          </text>
          <foreignObject x={-42} y={-8} width={84} height={32}>
            <div
              className="node-live-counter node-live-counter--surge"
              style={{ color: surge >= 1.4 ? CHANNELS.surge : CHANNELS.dental }}
            >
              <CountUp to={surge} decimals={2} duration={0.6} suffix="×" trigger="load" />
            </div>
          </foreignObject>
        </g>

        {/* GPU Allocation Output Node */}
        <g
          transform={`translate(${gpuNode.x}, ${gpuNode.y})`}
          className={`scope-node scope-node--gpu${isStageActive('gpu') ? ' is-selected' : ''}`}
          data-state={nodeState(gpuNode)}
          role="button"
          tabIndex={0}
          aria-label={`GPU allocation ${dynamicGpus} dynamic GPUs`}
          onPointerEnter={() => onHover('gpu')}
          onPointerLeave={() => onHover(null)}
          onFocus={() => onHover('gpu')}
          onBlur={() => onHover(null)}
          onClick={() => onSelectStage('gpu')}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectStage('gpu');
            }
          }}
        >
          <rect
            x={-50}
            y={-56}
            width={100}
            height={112}
            rx={10}
            className="node-core"
            stroke={CHANNELS.npi}
            fill="#071311"
            strokeWidth="2.2"
            filter={nodeState(gpuNode) === 'hot' ? 'url(#phosphor-hot)' : 'url(#phosphor-glow)'}
          />
          <text y={-28} textAnchor="middle" className="node-micro">
            GPU PLAN
          </text>
          <foreignObject x={-46} y={-14} width={92} height={32}>
            <div className="node-live-counter node-live-counter--gpu" style={{ color: CHANNELS.npi }}>
              <CountUp to={dynamicGpus} decimals={0} duration={0.6} separator="," trigger="load" />
            </div>
          </foreignObject>
          <text y={34} textAnchor="middle" className="node-sub-num">
            {`/ ${staticGpus.toLocaleString('en-US')} PEAK`}
          </text>
        </g>
      </svg>

      {/* Left-edge clickable Data Source Icons (HTML + React Bits Magnet for tactile feel & a11y) */}
      <div className="source-icons-layer" aria-label="Data sources">
        {sourceNodes.map(node => {
          const state = nodeState(node);
          const isSelected = activeStage === 'sources' && activeSourceTab === node.sourceTab;
          const color = CHANNELS[node.channel];
          const topPct = (node.y / VIEWBOX.height) * 100;
          const leftPct = (node.x / VIEWBOX.width) * 100;
          return (
            <div
              key={node.id}
              className="source-icon-anchor"
              style={{ top: `${topPct}%`, left: `${leftPct}%`, '--src-color': color }}
              data-state={state}
            >
              <Magnet padding={22} magnetStrength={3.2} disabled={reducedMotion}>
                <button
                  type="button"
                  className={`source-icon-btn${isSelected ? ' is-selected' : ''}`}
                  aria-label={`Inspect ${node.label} data source`}
                  aria-pressed={isSelected}
                  onPointerEnter={() => onHover(node.id)}
                  onPointerLeave={() => onHover(null)}
                  onFocus={() => onHover(node.id)}
                  onBlur={() => onHover(null)}
                  onClick={() => onSelectSource(node.sourceTab)}
                >
                  <SourceVectorIcon kind={node.sourceTab} />
                  <span className="source-icon-code">{node.label}</span>
                </button>
              </Magnet>
            </div>
          );
        })}
      </div>

      {/* Floating hover coordinate probe */}
      {hoveredNode && hoveredNode.kind !== 'source' && (
        <div
          className="hover-probe"
          style={{
            left: `${Math.min(86, Math.max(12, (hoveredNode.x / VIEWBOX.width) * 100))}%`,
            top: `${Math.max(8, ((hoveredNode.y - 46) / VIEWBOX.height) * 100)}%`,
            '--probe-color': CHANNELS[hoveredNode.channel] || CHANNELS.dental,
          }}
        >
          <span>{hoveredNode.label}</span>
          {hoveredNode.featureIndex !== undefined && (
            <strong>
              {`VAL ${(latestFeatures[hoveredNode.featureIndex] ?? 0).toFixed(2)} · S:${(
                (importance[hoveredNode.featureIndex] ?? 0) * 100
              ).toFixed(0)}%`}
            </strong>
          )}
          {hoveredNode.gruIndex !== undefined && (
            <strong>{`ACT ${(hiddenGroups[hoveredNode.gruIndex] ?? 0).toFixed(3)}`}</strong>
          )}
          {hoveredNode.id === 'attn' && (
            <strong>{`PEAK ${(Math.max(...attention, 0) * 100).toFixed(0)}%`}</strong>
          )}
          {hoveredNode.id === 'surge' && <strong>{`${surge.toFixed(2)}× / 72H`}</strong>}
          {hoveredNode.id === 'gpu' && <strong>{`${dynamicGpus} DYN / ${staticGpus} STK`}</strong>}
        </div>
      )}
    </div>
  );
}

export { FEATURE_META };
