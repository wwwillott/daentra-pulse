import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ClickSpark from '../vendor/ClickSpark';
import { allocateClient, filterClinicsBySpecialty } from './allocateClient.mjs';
import NeuralCanvas from './NeuralCanvas';
import StageDrawer from './StageDrawer';
import { CHANNELS, STAGE_DEFS } from './topology.mjs';
import './scope.css';

const CAMERA_SHIFT_PCT = {
  sources: 0,
  features: -10,
  neural: -34,
  surge: -48,
  gpu: -54,
};

const SCENARIOS = [
  { id: 'baseline', label: 'BASE' },
  { id: 'inversion', label: 'INV' },
  { id: 'q4', label: 'Q4' },
  { id: 'storm', label: 'STORM' },
];

const SPECIALTIES = [
  { id: 'All', label: 'ALL' },
  { id: 'Dental', label: 'DENT' },
  { id: 'Urgent Care / Medical', label: 'MED' },
];

export default function OscilloscopeApp({ payload, onBackendEvent }) {
  const [scenario, setScenario] = useState('baseline');
  const [specialty, setSpecialty] = useState('All');
  const [activeStage, setActiveStage] = useState(null);
  const [activeSourceTab, setActiveSourceTab] = useState('trends');
  const [activeFeatureId, setActiveFeatureId] = useState(null);
  const [activeNeuralTarget, setActiveNeuralTarget] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [params, setParams] = useState({ w1: 1, w2: 1, w3: 1, alpha: 1, gamma: 1 });
  const [reducedMotion, setReducedMotion] = useState(false);
  const eventSeqRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onKeyDown = event => {
      if (event.target?.tagName === 'INPUT') return;
      if (event.key === 'Escape') {
        setActiveStage(null);
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const order = STAGE_DEFS.map(s => s.id);
        const curIdx = activeStage ? order.indexOf(activeStage) : -1;
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        const nextIdx =
          curIdx === -1
            ? delta > 0
              ? 0
              : order.length - 1
            : (curIdx + delta + order.length) % order.length;
        setActiveStage(order[nextIdx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeStage]);

  const meta = payload?.meta || {};
  const scenarioData = payload?.scenarios?.[scenario] || payload?.scenarios?.baseline || {};

  const filteredClinics = useMemo(
    () => filterClinicsBySpecialty(payload?.clinics || [], specialty),
    [payload?.clinics, specialty]
  );

  const allocation = useMemo(
    () =>
      allocateClient(
        filteredClinics,
        scenarioData?.surge_multiplier ?? 1.0,
        params,
        meta.constants || {}
      ),
    [filteredClinics, scenarioData?.surge_multiplier, params, meta.constants]
  );

  const emitBackend = useCallback(
    patch => {
      if (!onBackendEvent) return;
      eventSeqRef.current += 1;
      onBackendEvent({ id: `${Date.now()}-${eventSeqRef.current}`, ...patch });
    },
    [onBackendEvent]
  );

  const handleSelectStage = stageId => {
    setActiveStage(prev => {
      if (prev === stageId) {
        if (stageId === 'features' && activeFeatureId !== null) {
          setActiveFeatureId(null);
          return stageId;
        }
        if (stageId === 'neural' && activeNeuralTarget !== null) {
          setActiveNeuralTarget(null);
          return stageId;
        }
        return null;
      }
      setActiveFeatureId(null);
      setActiveNeuralTarget(null);
      return stageId;
    });
  };

  const handleSelectSource = sourceTab => {
    setActiveSourceTab(sourceTab);
    setActiveFeatureId(null);
    setActiveNeuralTarget(null);
    setActiveStage('sources');
  };

  const handleSelectFeature = featureId => {
    setActiveFeatureId(featureId);
    setActiveNeuralTarget(null);
    setActiveStage('features');
  };

  const handleSelectNeural = targetId => {
    setActiveNeuralTarget(targetId);
    setActiveFeatureId(null);
    setActiveStage('neural');
  };

  const handleChangeParam = (key, value) => {
    setParams(prev => ({ ...prev, [key]: value }));
  };

  const isExpanded = activeStage !== null;
  const shiftPct = isExpanded ? CAMERA_SHIFT_PCT[activeStage] ?? 0 : 0;
  const isSynthetic =
    meta.offline ||
    String(meta.clinic_source || '').includes('synthetic') ||
    String(meta.trends_source || '').includes('synthetic');

  return (
    <ClickSpark
      sparkColor={CHANNELS.dental}
      sparkSize={8}
      sparkRadius={16}
      sparkCount={6}
      duration={280}
      disabled={reducedMotion}
      className="scope-spark-host"
    >
      <div className={`scope-shell${isExpanded ? ' is-expanded' : ''}`} data-reduced={reducedMotion}>
        <header className="scope-topbar">
          <div className="topbar-brand">
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-word">DAENTRA</span>
            <span className="brand-sep">//</span>
            <span className="brand-sub">PULSE</span>
          </div>

          <div className="topbar-controls">
            <div className="seg-group" role="group" aria-label="Metro">
              {['SF', 'SLC'].map(m => (
                <button
                  key={m}
                  type="button"
                  className={`seg-btn${(meta.metro || 'SF') === m ? ' is-active' : ''}`}
                  onClick={() => {
                    if ((meta.metro || 'SF') !== m) emitBackend({ metro: m });
                  }}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="seg-group" role="group" aria-label="Scenario">
              {SCENARIOS.map(sc => (
                <button
                  key={sc.id}
                  type="button"
                  className={`seg-btn${scenario === sc.id ? ' is-active' : ''}`}
                  onClick={() => setScenario(sc.id)}
                >
                  {sc.label}
                </button>
              ))}
            </div>

            <div className="seg-group" role="group" aria-label="Service line">
              {SPECIALTIES.map(sp => (
                <button
                  key={sp.id}
                  type="button"
                  className={`seg-btn${specialty === sp.id ? ' is-active' : ''}`}
                  onClick={() => setSpecialty(sp.id)}
                >
                  {sp.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`status-pill${isSynthetic ? ' is-sim' : ' is-live'}`}
              onClick={() => emitBackend({ offline: !meta.offline })}
              title="Toggle offline synthetic mode"
            >
              <i aria-hidden="true" />
              <span>{isSynthetic ? 'SIM' : 'LIVE'}</span>
            </button>
          </div>
        </header>

        <main className="scope-workspace">
          <section className="canvas-viewport" aria-label="Neural pipeline canvas">
            <div
              className="canvas-camera"
              style={{ transform: `translate3d(${shiftPct}%, 0, 0)` }}
            >
              <NeuralCanvas
                scenarioData={scenarioData}
                allocation={allocation}
                activeStage={activeStage}
                activeSourceTab={activeSourceTab}
                activeFeatureId={activeFeatureId}
                activeNeuralTarget={activeNeuralTarget}
                hoveredId={hoveredId}
                onHover={setHoveredId}
                onSelectStage={handleSelectStage}
                onSelectSource={handleSelectSource}
                onSelectFeature={handleSelectFeature}
                onSelectNeural={handleSelectNeural}
                reducedMotion={reducedMotion}
              />
            </div>
          </section>

          {isExpanded && (
            <StageDrawer
              activeStage={activeStage}
              activeSourceTab={activeSourceTab}
              onSelectSource={setActiveSourceTab}
              activeFeatureId={activeFeatureId}
              onSelectFeature={setActiveFeatureId}
              activeNeuralTarget={activeNeuralTarget}
              onSelectNeural={setActiveNeuralTarget}
              scenario={scenario}
              onSelectScenario={setScenario}
              payload={payload}
              scenarioData={scenarioData}
              allocation={allocation}
              params={params}
              onChangeParam={handleChangeParam}
              onHover={setHoveredId}
              onRequestBackend={emitBackend}
              onClose={() => setActiveStage(null)}
              reducedMotion={reducedMotion}
            />
          )}
        </main>

        <nav className="scope-rail" aria-label="Pipeline stages">
          <div className="rail-stages">
            {STAGE_DEFS.map((stage, idx) => (
              <button
                key={stage.id}
                type="button"
                className={`rail-btn${activeStage === stage.id ? ' is-active' : ''}`}
                aria-current={activeStage === stage.id ? 'step' : undefined}
                onClick={() => handleSelectStage(stage.id)}
              >
                <span className="rail-idx">{idx + 1}</span>
                <span>{stage.label}</span>
              </button>
            ))}
          </div>

          <div className="rail-actions">
            {isExpanded && (
              <button
                type="button"
                className="rail-overview-btn"
                onClick={() => setActiveStage(null)}
              >
                OVERVIEW
              </button>
            )}
          </div>
        </nav>
      </div>
    </ClickSpark>
  );
}
