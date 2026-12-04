import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CHANNELS } from './topology.mjs';

const CARTO_DARK_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const INITIAL_PITCH = 48;
const INITIAL_BEARING = -14;

function tierColor(score) {
  if (score >= 75) return '#ee9199';
  if (score >= 45) return '#e9bd7a';
  return '#79dcc5';
}

export default function ClinicMapView({
  clinics = [],
  meta = {},
  surge = 1.0,
  scenario = 'baseline',
  onClose,
}) {
  const defaultCenter = meta.center || { lat: 37.7749, lon: -122.4194, zoom: 10.5 };
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const overlayRef = useRef(null);
  const lastMetroRef = useRef(`${meta.metro}:${defaultCenter.lat}:${defaultCenter.lon}`);
  const layerCtorRef = useRef(null);
  const buildDeckLayersRef = useRef(null);

  const [pitch3d, setPitch3d] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [hoverInfo, setHoverInfo] = useState(null);
  const [mapError, setMapError] = useState('');

  const geoClinics = useMemo(
    () =>
      clinics
        .map(c => ({
          ...c,
          lat: Number(c.lat),
          lon: Number(c.lon),
          estimated_operatories: Math.max(1, Number(c.estimated_operatories) || 1),
          priority_score: Number(c.priority_score) || 0,
        }))
        .filter(c => Number.isFinite(c.lat) && Number.isFinite(c.lon) && (c.lat !== 0 || c.lon !== 0)),
    [clinics]
  );

  const buildDeckLayers = useCallback(
    ctors => {
      if (!ctors) return [];
      const { HeatmapLayer, ColumnLayer } = ctors;
      return [
        new HeatmapLayer({
          id: 'daentra-demand-heatmap',
          data: geoClinics,
          getPosition: d => [d.lon, d.lat],
          getWeight: d => Math.max(0.05, d.estimated_operatories * Math.max(0.5, surge)),
          radiusPixels: 42,
          intensity: 0.65,
          threshold: 0.06,
          colorRange: [
            [25, 87, 93, 0],
            [82, 159, 142, 80],
            [233, 189, 122, 130],
            [238, 145, 153, 180],
          ],
        }),
        new ColumnLayer({
          id: 'daentra-priority-columns',
          data: geoClinics,
          getPosition: d => [d.lon, d.lat],
          getElevation: d => Math.max(120, d.estimated_operatories * 100),
          elevationScale: pitch3d ? 1 : 0.02,
          radius: 90,
          extruded: true,
          coverage: 0.78,
          pickable: true,
          autoHighlight: true,
          highlightColor: [61, 245, 167, 255],
          getFillColor: d =>
            d.priority_score >= 75
              ? [238, 145, 153, 235]
              : d.priority_score >= 45
                ? [233, 189, 122, 220]
                : [121, 220, 197, 195],
          material: {
            ambient: 0.25,
            diffuse: 0.65,
            shininess: 32,
            specularColor: [60, 70, 80],
          },
          onHover: info => {
            setHoverInfo(info?.object ? { clinic: info.object, x: info.x, y: info.y } : null);
          },
          onClick: info => {
            if (info?.object) setSelectedId(info.object.id);
          },
        }),
      ];
    },
    [geoClinics, pitch3d, surge]
  );

  buildDeckLayersRef.current = buildDeckLayers;

  // Initialize MapLibre + Deck.gl overlay in browser only
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return undefined;

    let cancelled = false;
    let map = null;
    let overlay = null;

    (async () => {
      try {
        const [maplibreMod, { MapboxOverlay }, { ColumnLayer }, { HeatmapLayer }] =
          await Promise.all([
            import('maplibre-gl'),
            import('@deck.gl/mapbox'),
            import('@deck.gl/layers'),
            import('@deck.gl/aggregation-layers'),
          ]);

        if (cancelled || !mapContainerRef.current) return;

        const maplibregl = maplibreMod.default || maplibreMod;
        maplibregl.setWorkerUrl?.('./maplibre-gl-worker.js');
        layerCtorRef.current = { ColumnLayer, HeatmapLayer };
        map = new maplibregl.Map({
          container: mapContainerRef.current,
          style: CARTO_DARK_STYLE,
          center: [defaultCenter.lon, defaultCenter.lat],
          zoom: defaultCenter.zoom ?? 10.5,
          pitch: INITIAL_PITCH,
          bearing: INITIAL_BEARING,
          antialias: true,
          attributionControl: { compact: true },
        });

        overlay = new MapboxOverlay({
          interleaved: false,
          layers: buildDeckLayersRef.current(layerCtorRef.current),
        });

        map.addControl(overlay);
        mapRef.current = map;
        overlayRef.current = overlay;
      } catch (err) {
        if (!cancelled) {
          setMapError(err?.message || 'WebGL map unavailable in this browser.');
        }
      }
    })();

    return () => {
      cancelled = true;
      overlayRef.current = null;
      mapRef.current = null;
      if (map && overlay) {
        try {
          map.removeControl(overlay);
        } catch {
          // ignore teardown errors
        }
      }
      if (map) {
        try {
          map.remove();
        } catch {
          // ignore teardown errors
        }
      }
    };
    // Run once on mount; data/camera updates are pushed via refs below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push layer updates when clinics, surge, or pitch mode changes
  useEffect(() => {
    if (overlayRef.current && layerCtorRef.current) {
      overlayRef.current.setProps({
        layers: buildDeckLayers(layerCtorRef.current),
      });
    }
  }, [buildDeckLayers]);

  // Fly camera when metro changes while map is open
  useEffect(() => {
    const metroKey = `${meta.metro}:${defaultCenter.lat}:${defaultCenter.lon}`;
    if (lastMetroRef.current !== metroKey) {
      lastMetroRef.current = metroKey;
      setSelectedId(null);
      setHoverInfo(null);
      mapRef.current?.flyTo({
        center: [defaultCenter.lon, defaultCenter.lat],
        zoom: defaultCenter.zoom ?? 10.5,
        pitch: pitch3d ? INITIAL_PITCH : 0,
        bearing: pitch3d ? INITIAL_BEARING : 0,
        duration: 700,
      });
    }
  }, [meta.metro, defaultCenter.lat, defaultCenter.lon, defaultCenter.zoom, pitch3d]);

  const togglePitch = () => {
    setPitch3d(prev => {
      const next = !prev;
      mapRef.current?.easeTo({
        pitch: next ? INITIAL_PITCH : 0,
        bearing: next ? INITIAL_BEARING : 0,
        duration: 550,
      });
      return next;
    });
  };

  const resetView = () => {
    mapRef.current?.flyTo({
      center: [defaultCenter.lon, defaultCenter.lat],
      zoom: defaultCenter.zoom ?? 10.5,
      pitch: pitch3d ? INITIAL_PITCH : 0,
      bearing: pitch3d ? INITIAL_BEARING : 0,
      duration: 650,
    });
  };

  const activeClinic =
    hoverInfo?.clinic ||
    (selectedId ? geoClinics.find(c => c.id === selectedId) : null) ||
    geoClinics[0] ||
    clinics[0] ||
    null;

  return (
    <section className="scope-map-view" aria-label="Market demand and capacity map">
      <div className="map-topbar">
        <div className="map-title-group">
          <button type="button" className="scope-btn" onClick={onClose}>
            ← NETWORK · ESC
          </button>
          <span className="map-metro-tag">
            {`${meta.metro_name || meta.metro || 'SF'} · ${scenario.toUpperCase()} (${surge.toFixed(2)}×)`}
          </span>
        </div>

        <div className="map-controls">
          <button
            type="button"
            className={`scope-btn${pitch3d ? ' is-active' : ''}`}
            onClick={togglePitch}
          >
            {pitch3d ? '3D' : '2D'}
          </button>
          <button
            type="button"
            className="scope-btn"
            onClick={() => mapRef.current?.zoomIn({ duration: 240 })}
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="scope-btn"
            onClick={() => mapRef.current?.zoomOut({ duration: 240 })}
            aria-label="Zoom out"
          >
            −
          </button>
          <button type="button" className="scope-btn" onClick={resetView}>
            RESET
          </button>
        </div>
      </div>

      <div className="map-stage">
        <div ref={mapContainerRef} className="map-deck-canvas" role="region" aria-label="Deck.gl clinic priority map" />

        {mapError && <div className="map-empty-state">{mapError}</div>}
        {!mapError && !geoClinics.length && (
          <div className="map-empty-state">No geocoded clinics in this selection.</div>
        )}

        {hoverInfo?.clinic && (
          <div
            className="map-hover-tooltip"
            style={{
              left: Math.max(12, Math.min((hoverInfo.x || 0) + 14, 920)),
              top: Math.max(12, (hoverInfo.y || 0) - 18),
            }}
          >
            <strong>{hoverInfo.clinic.name}</strong>
            <span>{`Priority ${Number(hoverInfo.clinic.priority_score || 0).toFixed(2)} / 100`}</span>
            <span>{`${Math.round(hoverInfo.clinic.estimated_operatories || 0)} estimated operatories`}</span>
            <span>{`${hoverInfo.clinic.dynamic_gpus ?? 0} planned GPUs`}</span>
          </div>
        )}

        <div className="map-legend">
          <span><i style={{ background: '#79dcc5' }} />{'PRIORITY <45'}</span>
          <span><i style={{ background: '#e9bd7a' }} />45–74</span>
          <span><i style={{ background: '#ee9199' }} />75–100</span>
          <span>HEIGHT = OPS</span>
          <span>{`${geoClinics.length} FACILITIES`}</span>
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
                {`${Number(activeClinic.priority_score || 0).toFixed(1)}`}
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
