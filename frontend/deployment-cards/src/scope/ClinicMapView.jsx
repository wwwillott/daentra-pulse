import { useMemo, useRef, useState } from 'react';
import { CHANNELS } from './topology.mjs';

const TILE_SIZE = 256;

function projectMercator(lat, lon) {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
  const rad = (clampedLat * Math.PI) / 180;
  const x = ((Number(lon) || 0) + 180) / 360;
  const y = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  return { x, y };
}

function tierColor(score) {
  if (score >= 75) return CHANNELS.surge;
  if (score >= 45) return CHANNELS.weather;
  return CHANNELS.dental;
}

export default function ClinicMapView({
  clinics = [],
  meta = {},
  surge = 1.0,
  scenario = 'baseline',
  onClose,
}) {
  const defaultCenter = meta.center || { lat: 37.7749, lon: -122.4194, zoom: 10.5 };
  const [center, setCenter] = useState(() => ({ lat: defaultCenter.lat, lon: defaultCenter.lon }));
  const [zoom, setZoom] = useState(() => defaultCenter.zoom || 10.5);
  const [pitch3d, setPitch3d] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [hoveredClinic, setHoveredClinic] = useState(null);
  const dragRef = useRef(null);

  // Sync camera if metro switches while map is open
  const metroKey = `${meta.metro}:${defaultCenter.lat}:${defaultCenter.lon}`;
  const lastMetroRef = useRef(metroKey);
  if (lastMetroRef.current !== metroKey) {
    lastMetroRef.current = metroKey;
    setCenter({ lat: defaultCenter.lat, lon: defaultCenter.lon });
    setZoom(defaultCenter.zoom || 10.5);
    setSelectedId(null);
    setHoveredClinic(null);
  }

  const width = 1200;
  const height = 660;
  const scale = TILE_SIZE * 2 ** zoom;
  const centerWorld = projectMercator(center.lat, center.lon);
  const centerPxX = centerWorld.x * scale;
  const centerPxY = centerWorld.y * scale;

  const tiles = useMemo(() => {
    const zInt = Math.max(2, Math.min(16, Math.round(zoom)));
    const tileScale = TILE_SIZE * 2 ** zInt;
    const scaleFactor = scale / tileScale;
    const cx = centerWorld.x * tileScale;
    const cy = centerWorld.y * tileScale;
    const halfW = width / (2 * scaleFactor);
    const halfH = height / (2 * scaleFactor);
    const minTx = Math.floor((cx - halfW) / TILE_SIZE);
    const maxTx = Math.floor((cx + halfW) / TILE_SIZE);
    const minTy = Math.max(0, Math.floor((cy - halfH) / TILE_SIZE));
    const maxTy = Math.min(2 ** zInt - 1, Math.floor((cy + halfH) / TILE_SIZE));
    const maxIdx = 2 ** zInt;
    const list = [];
    for (let tx = minTx; tx <= maxTx; tx += 1) {
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        const wrapX = ((tx % maxIdx) + maxIdx) % maxIdx;
        const left = width / 2 + (tx * TILE_SIZE - cx) * scaleFactor;
        const top = height / 2 + (ty * TILE_SIZE - cy) * scaleFactor;
        const size = TILE_SIZE * scaleFactor;
        list.push({
          key: `${zInt}-${tx}-${ty}`,
          url: `https://a.basemaps.cartocdn.com/dark_nolabels/${zInt}/${wrapX}/${ty}@2x.png`,
          x: left,
          y: top,
          size,
        });
      }
    }
    return list;
  }, [centerWorld.x, centerWorld.y, scale, zoom]);

  const points = useMemo(() => {
    const pitchFactor = pitch3d ? 0.72 : 1.0;
    return clinics
      .filter(c => Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lon)) && (Number(c.lat) !== 0 || Number(c.lon) !== 0))
      .map(c => {
        const w = projectMercator(c.lat, c.lon);
        const sx = width / 2 + (w.x * scale - centerPxX);
        const sy = height / 2 + (w.y * scale - centerPxY) * pitchFactor;
        const ops = Math.max(1, Number(c.estimated_operatories) || 1);
        const score = Number(c.priority_score) || 0;
        const colHeight = pitch3d ? Math.min(82, 8 + ops * 3.4) : 0;
        const heatRadius = Math.min(58, 16 + Math.sqrt(ops * Math.max(0.75, surge)) * 7);
        return {
          clinic: c,
          x: sx,
          y: sy,
          ops,
          score,
          color: tierColor(score),
          colHeight,
          heatRadius,
        };
      })
      .filter(p => p.x >= -80 && p.x <= width + 80 && p.y >= -80 && p.y <= height + 100)
      .sort((a, b) => a.y - b.y);
  }, [clinics, scale, centerPxX, centerPxY, pitch3d, surge]);

  const activeClinic =
    hoveredClinic ||
    (selectedId ? clinics.find(c => c.id === selectedId) : null) ||
    clinics[0] ||
    null;

  const handlePointerDown = event => {
    if (event.target?.closest?.('button')) return;
    dragRef.current = { x: event.clientX, y: event.clientY, lat: center.lat, lon: center.lon };
  };

  const handlePointerMove = event => {
    if (!dragRef.current) return;
    const dx = event.clientX - dragRef.current.x;
    const dy = event.clientY - dragRef.current.y;
    const degPerPxLon = 360 / scale;
    const degPerPxLat = degPerPxLon * Math.cos((dragRef.current.lat * Math.PI) / 180);
    setCenter({
      lon: dragRef.current.lon - dx * degPerPxLon,
      lat: Math.max(-80, Math.min(80, dragRef.current.lat + dy * degPerPxLat)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const resetView = () => {
    setCenter({ lat: defaultCenter.lat, lon: defaultCenter.lon });
    setZoom(defaultCenter.zoom || 10.5);
  };

  return (
    <section className="scope-map-view" aria-label="Market demand and capacity map">
      <div className="map-topbar">
        <div className="map-title-group">
          <button type="button" className="scope-btn" onClick={onClose}>
            ← NETWORK · ESC
          </button>
          <span className="map-metro-tag">{`${meta.metro_name || meta.metro || 'SF'} · ${scenario.toUpperCase()} (${surge.toFixed(2)}×)`}</span>
        </div>

        <div className="map-controls">
          <button type="button" className={`scope-btn${pitch3d ? ' is-active' : ''}`} onClick={() => setPitch3d(v => !v)}>
            {pitch3d ? '2.5D' : '2D'}
          </button>
          <button type="button" className="scope-btn" onClick={() => setZoom(z => Math.min(15, z + 0.6))} aria-label="Zoom in">
            +
          </button>
          <button type="button" className="scope-btn" onClick={() => setZoom(z => Math.max(7, z - 0.6))} aria-label="Zoom out">
            −
          </button>
          <button type="button" className="scope-btn" onClick={resetView}>
            RESET
          </button>
        </div>
      </div>

      <div
        className="map-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        <svg viewBox={`0 0 ${width} ${height}`} className="map-svg" role="img" aria-label="Clinic priority and demand heatmap">
          <defs>
            <radialGradient id="heat-mint" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={CHANNELS.dental} stopOpacity="0.28" />
              <stop offset="100%" stopColor={CHANNELS.dental} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="heat-amber" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={CHANNELS.weather} stopOpacity="0.32" />
              <stop offset="100%" stopColor={CHANNELS.weather} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="heat-surge" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={CHANNELS.surge} stopOpacity="0.38" />
              <stop offset="100%" stopColor={CHANNELS.surge} stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Phosphor graticule base (visible even offline) */}
          <g className="scope-graticule" aria-hidden="true">
            {Array.from({ length: 11 }, (_, i) => (
              <line key={`mv-${i}`} x1={i * 120} y1={0} x2={i * 120} y2={height} />
            ))}
            {Array.from({ length: 7 }, (_, i) => (
              <line key={`mh-${i}`} x1={0} y1={i * 110} x2={width} y2={i * 110} />
            ))}
          </g>

          {/* Optional dark map tiles */}
          <g opacity="0.45" className="map-tiles">
            {tiles.map(t => (
              <image
                key={t.key}
                href={t.url}
                x={t.x}
                y={t.y}
                width={t.size + 0.5}
                height={t.size + 0.5}
                preserveAspectRatio="none"
              />
            ))}
          </g>

          {/* Demand heatmap clouds */}
          <g className="map-heatmap">
            {points.map(p => (
              <circle
                key={`hm-${p.clinic.id}`}
                cx={p.x}
                cy={p.y}
                r={p.heatRadius}
                fill={p.score >= 75 ? 'url(#heat-surge)' : p.score >= 45 ? 'url(#heat-amber)' : 'url(#heat-mint)'}
              />
            ))}
          </g>

          {/* Extruded clinic priority columns */}
          <g className="map-columns">
            {points.map(p => {
              const isSelected = activeClinic?.id === p.clinic.id;
              return (
                <g
                  key={`col-${p.clinic.id}`}
                  className={`map-col-node${isSelected ? ' is-selected' : ''}`}
                  onPointerEnter={() => setHoveredClinic(p.clinic)}
                  onPointerLeave={() => setHoveredClinic(null)}
                  onClick={() => setSelectedId(p.clinic.id)}
                >
                  {pitch3d && (
                    <line
                      x1={p.x}
                      y1={p.y}
                      x2={p.x}
                      y2={p.y - p.colHeight}
                      stroke={p.color}
                      strokeWidth={isSelected ? 5.5 : 3.2}
                      strokeLinecap="round"
                      opacity={isSelected ? 1 : 0.78}
                    />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y - p.colHeight}
                    r={isSelected ? 5.5 : 3.4}
                    fill={p.color}
                    stroke="#050a09"
                    strokeWidth="1.2"
                  />
                </g>
              );
            })}
          </g>
        </svg>

        {!points.length && (
          <div className="map-empty-state">No geocoded clinics in this selection.</div>
        )}

        <div className="map-legend">
          <span><i style={{ background: CHANNELS.dental }} />{'<45'}</span>
          <span><i style={{ background: CHANNELS.weather }} />45–74</span>
          <span><i style={{ background: CHANNELS.surge }} />75–100</span>
          <span>HEIGHT = OPERATORIES</span>
          <span>{`${points.length} FACILITIES`}</span>
        </div>
      </div>

      {activeClinic && (
        <div className="map-inspector-bar">
          <div className="map-ins-main">
            <strong>{activeClinic.name}</strong>
            <span>{`${activeClinic.city} · ${activeClinic.specialty}`}</span>
            <small>{activeClinic.action_brief}</small>
          </div>
          <div className="map-ins-metrics">
            <div>
              <span>PRIORITY</span>
              <strong style={{ color: tierColor(Number(activeClinic.priority_score)) }}>
                {`${Number(activeClinic.priority_score).toFixed(1)}`}
              </strong>
            </div>
            <div>
              <span>OPERATORIES</span>
              <strong>{Math.round(activeClinic.estimated_operatories || 0)}</strong>
            </div>
            <div>
              <span>PLANNED GPUS</span>
              <strong style={{ color: CHANNELS.npi }}>{activeClinic.dynamic_gpus}</strong>
            </div>
            <div>
              <span>EST. /MO</span>
              <strong style={{ color: CHANNELS.savings }}>
                {`$${Math.round(activeClinic.dynamic_monthly_usd || 0).toLocaleString('en-US')}`}
              </strong>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
