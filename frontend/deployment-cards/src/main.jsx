import 'maplibre-gl/dist/maplibre-gl.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import Tutorial from './tutorial/Tutorial';
import OscilloscopeApp from './scope/OscilloscopeApp';
import PulseCursor from './PulseCursor';
import { connectStreamlit, isEmbeddedInStreamlit } from './bridge.mjs';

function StandaloneOscilloscope() {
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');
  const staticModeRef = useRef(false);

  const loadStatic = useCallback(async (metro = 'SF', offline = false) => {
    const mode = offline ? 'sim' : 'live';
    const res = await fetch(`./data/pipeline-${metro}-${mode}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    staticModeRef.current = true;
    return res.json();
  }, []);

  const load = useCallback(async (metro = 'SF', offline = false, refresh = false) => {
    try {
      if (!staticModeRef.current) {
        const qs = new URLSearchParams({
          metro,
          offline: String(offline),
          refresh: String(refresh),
        });
        const res = await fetch(`/api/pipeline?${qs.toString()}`);
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          setPayload(await res.json());
          setError('');
          return;
        }
      }
      const staticPayload = await loadStatic(metro, offline);
      setPayload(staticPayload);
      setError('');
    } catch (err) {
      setError(String(err?.message || err));
    }
  }, [loadStatic]);

  useEffect(() => {
    load('SF', false, false);
  }, [load]);

  const handleBackendEvent = useCallback(
    async event => {
      if (!event) return;
      if (event.csvImport) {
        if (staticModeRef.current) {
          setPayload(prev =>
            prev
              ? {
                  ...prev,
                  meta: {
                    ...prev.meta,
                    import_feedback: { ok: false, message: 'Static snapshot host — run locally for CSV import' },
                  },
                }
              : prev
          );
          return;
        }
        try {
          const res = await fetch('/api/import-trends', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              metro: event.csvImport.metro || payload?.meta?.metro || 'SF',
              dental_csv: event.csvImport.dental,
              medical_csv: event.csvImport.medical,
            }),
          });
          if (!res.ok) {
            const detail = await res.json().catch(() => ({}));
            throw new Error(detail.detail || `HTTP ${res.status}`);
          }
          setPayload(await res.json());
        } catch (err) {
          setPayload(prev =>
            prev
              ? {
                  ...prev,
                  meta: {
                    ...prev.meta,
                    import_feedback: { ok: false, message: String(err?.message || err) },
                  },
                }
              : prev
          );
        }
        return;
      }
      if (event.refresh && staticModeRef.current) {
        setPayload(prev =>
          prev
            ? {
                ...prev,
                meta: {
                  ...prev.meta,
                  import_feedback: { ok: false, message: 'Static snapshot host — run locally for live refresh' },
                },
              }
            : prev
        );
        return;
      }
      const metro = event.metro || payload?.meta?.metro || 'SF';
      const offline = event.offline !== undefined ? Boolean(event.offline) : Boolean(payload?.meta?.offline);
      const refresh = Boolean(event.refresh);
      load(metro, offline, refresh);
    },
    [load, payload]
  );

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: 'monospace', color: '#ff5c77', background: '#050a09', minHeight: '100vh' }}>
        DAENTRA // PULSE — {error}
      </div>
    );
  }
  if (!payload) {
    return (
      <div style={{ padding: 24, fontFamily: 'monospace', color: '#3df5a7', background: '#050a09', minHeight: '100vh' }}>
        ACQUIRING SIGNAL...
      </div>
    );
  }
  return <OscilloscopeApp payload={payload} onBackendEvent={handleBackendEvent} />;
}

const element = document.getElementById('root');
const root = createRoot(element);

if (isEmbeddedInStreamlit(window)) {
  const bridge = connectStreamlit(
    window,
    args => {
      root.render(
        <>
          <PulseCursor />
          {args.mode === 'oscilloscope' ? (
            <OscilloscopeApp payload={args.payload} onBackendEvent={bridge.setValue} />
          ) : args.mode === 'tutorial' ? (
            <Tutorial
              key={JSON.stringify([args.data?.context, args.data?.example, args.data?.model?.surge, args.lessons?.map(l => l.id)])}
              data={args.data}
              lessons={args.lessons}
            />
          ) : (
            <App clinics={args.clinics} />
          )}
        </>
      );
    },
    () => Math.max(window.innerHeight || 0, element.getBoundingClientRect().height + 8, 760)
  );
  const observer = new ResizeObserver(bridge.resize);
  observer.observe(element);
} else {
  root.render(
    <>
      <PulseCursor />
      <StandaloneOscilloscope />
    </>
  );
}
