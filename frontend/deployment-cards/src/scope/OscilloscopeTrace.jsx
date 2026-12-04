import { useMemo, useState } from 'react';

export function buildTracePath(values, width, height, minVal, maxVal, padX = 8, padY = 10) {
  if (!Array.isArray(values) || !values.length) return '';
  const w = Math.max(1, width - padX * 2);
  const h = Math.max(1, height - padY * 2);
  const span = maxVal - minVal || 1;
  return values
    .map((raw, i) => {
      const v = Number.isFinite(Number(raw)) ? Number(raw) : 0;
      const x = padX + (i * w) / Math.max(1, values.length - 1);
      const y = padY + h - ((v - minVal) / span) * h;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export default function OscilloscopeTrace({
  series = [],
  xLabels = [],
  height = 148,
  zeroLine = false,
  minOverride,
  maxOverride,
  ariaLabel = 'Oscilloscope waveform',
}) {
  const width = 560;
  const padX = 10;
  const padY = 12;
  const [hoverIdx, setHoverIdx] = useState(null);

  const { minVal, maxVal, length } = useMemo(() => {
    const all = series.flatMap(s => (Array.isArray(s.values) ? s.values.filter(v => Number.isFinite(Number(v))).map(Number) : []));
    const maxLen = Math.max(0, ...series.map(s => (Array.isArray(s.values) ? s.values.length : 0)));
    if (!all.length) return { minVal: 0, maxVal: 1, length: maxLen };
    let lo = minOverride !== undefined ? minOverride : Math.min(...all);
    let hi = maxOverride !== undefined ? maxOverride : Math.max(...all);
    if (zeroLine) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    if (Math.abs(hi - lo) < 1e-6) {
      lo -= 0.5;
      hi += 0.5;
    }
    const pad = (hi - lo) * 0.08;
    return {
      minVal: minOverride !== undefined ? minOverride : lo - pad,
      maxVal: maxOverride !== undefined ? maxOverride : hi + pad,
      length: maxLen,
    };
  }, [series, minOverride, maxOverride, zeroLine]);

  const mapX = idx => padX + (idx * (width - padX * 2)) / Math.max(1, length - 1);
  const mapY = val => {
    const v = Number.isFinite(Number(val)) ? Number(val) : 0;
    const h = height - padY * 2;
    return padY + h - ((v - minVal) / (maxVal - minVal || 1)) * h;
  };

  const handleMove = event => {
    if (length < 2) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = ((event.clientX - rect.left) / Math.max(1, rect.width)) * width;
    const norm = Math.min(1, Math.max(0, (relX - padX) / Math.max(1, width - padX * 2)));
    setHoverIdx(Math.round(norm * (length - 1)));
  };

  const activeIdx = hoverIdx !== null && hoverIdx < length ? hoverIdx : length > 0 ? length - 1 : null;

  return (
    <div className="scope-trace-wrap">
      <svg
        className="scope-trace-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        onPointerMove={handleMove}
        onPointerLeave={() => setHoverIdx(null)}
      >
        {/* Graticule divisions */}
        {[0.25, 0.5, 0.75].map(frac => (
          <line
            key={`h-${frac}`}
            x1={padX}
            x2={width - padX}
            y1={padY + frac * (height - padY * 2)}
            y2={padY + frac * (height - padY * 2)}
            className="graticule-line"
          />
        ))}
        {[0.2, 0.4, 0.6, 0.8].map(frac => (
          <line
            key={`v-${frac}`}
            y1={padY}
            y2={height - padY}
            x1={padX + frac * (width - padX * 2)}
            x2={padX + frac * (width - padX * 2)}
            className="graticule-line"
          />
        ))}
        {zeroLine && (
          <line
            x1={padX}
            x2={width - padX}
            y1={mapY(0)}
            y2={mapY(0)}
            className="graticule-zero"
          />
        )}

        {/* Traces */}
        {series.map(s => {
          const d = buildTracePath(s.values, width, height, minVal, maxVal, padX, padY);
          if (!d) return null;
          const baseLineY = zeroLine ? mapY(0) : height - padY;
          const areaD = s.fillArea
            ? `${d} L${mapX(s.values.length - 1).toFixed(1)},${baseLineY.toFixed(1)} L${mapX(0).toFixed(1)},${baseLineY.toFixed(1)} Z`
            : null;
          return (
            <g key={s.id}>
              {areaD && <path d={areaD} fill={s.color} opacity="0.11" />}
              <path
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={s.width || 1.9}
                strokeDasharray={s.dashed ? '5 4' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={s.opacity ?? 0.94}
              />
            </g>
          );
        })}

        {/* Active crosshair */}
        {activeIdx !== null && (
          <g className="trace-crosshair">
            <line
              x1={mapX(activeIdx)}
              x2={mapX(activeIdx)}
              y1={padY}
              y2={height - padY}
              stroke="rgba(184, 255, 223, 0.3)"
              strokeDasharray="2 3"
            />
            {series.map(s => {
              const val = s.values?.[activeIdx];
              if (!Number.isFinite(Number(val))) return null;
              return (
                <circle
                  key={`dot-${s.id}`}
                  cx={mapX(activeIdx)}
                  cy={mapY(val)}
                  r="3.2"
                  fill={s.color}
                  stroke="#050a09"
                  strokeWidth="1.2"
                />
              );
            })}
          </g>
        )}
      </svg>

      <div className="trace-readout-bar">
        <span className="trace-date">{activeIdx !== null && xLabels[activeIdx] ? xLabels[activeIdx] : 'LIVE'}</span>
        <div className="trace-channels">
          {series.map(s => {
            const val = activeIdx !== null ? s.values?.[activeIdx] : null;
            const formatted = Number.isFinite(Number(val)) ? Number(val).toFixed(s.digits ?? 1) : '--';
            return (
              <span key={s.id} className="trace-ch-val" style={{ '--ch-color': s.color }}>
                <i className="ch-dot" aria-hidden="true" />
                <span>{s.label}</span>
                <strong>{formatted}{s.unit || ''}</strong>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
