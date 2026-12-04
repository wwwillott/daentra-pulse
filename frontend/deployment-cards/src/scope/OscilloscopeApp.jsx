import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ClickSpark from '../vendor/ClickSpark';
import { allocateClient, filterClinicsBySpecialty } from './allocateClient.mjs';
import NeuralCanvas from './NeuralCanvas';
import StageDrawer from './StageDrawer';
import WireGlobeButton from './WireGlobeButton';
import ClinicMapView from './ClinicMapView';
import GhostFibers from '../vendor/GhostFibers.jsx';
import { GUIDE_STEPS } from './guideSteps.mjs';
import { CHANNELS, STAGE_DEFS } from './topology.mjs';
import './scope.css';

const CAMERA_SHIFT_PCT = {
  sources: 0,
  features: -10,
  neural: -30,
  surge: -44,
  gpu: -52,
  savings: -60,
};

const SPECIALTIES = [
  { id: 'All', label: 'ALL' },
  { id: 'Dental', label: 'DENT' },
  { id: 'Urgent Care / Medical', label: 'MED' },
];

export default function OscilloscopeApp({
  payload,
  onBackendEvent,
  initialStage = null,
  initialGuideStep = null,
  initialMapOpen = false,
}) {
  const [scenario, setScenario] = useState('baseline');
  const [specialty, setSpecialty] = useState('Urgent Care / Medical');
  const [mapOpen, setMapOpen] = useState(Boolean(initialMapOpen));
  const [guideStep, setGuideStep] = useState(() =>
    Number.isInteger(initialGuideStep) && initialGuideStep >= 0 && initialGuideStep < GUIDE_STEPS.length
      ? initialGuideStep
      : null
  );
  const initialGuide = guideStep !== null ? GUIDE_STEPS[guideStep] : null;
  const [activeStage, setActiveStage] = useState(initialStage || (initialGuide ? initialGuide.stage : null));
  const [activeSourceTab, setActiveSourceTab] = useState(initialGuide ? initialGuide.sourceTab : 'trends');
  const [activeFeatureId, setActiveFeatureId] = useState(initialGuide ? initialGuide.featureId : null);
  const [activeNeuralTarget, setActiveNeuralTarget] = useState(initialGuide ? initialGuide.neuralTarget : null);
  const [hoveredId, setHoveredId] = useState(null);
  const [params, setParams] = useState({ w1: 1, w2: 1, w3: 1, alpha: 0.8, gamma: 0.1 });
  const [reducedMotion, setReducedMotion] = useState(false);
  const eventSeqRef = useRef(0);

  const goToGuideStep = useCallback(index => {
    const clamped = Math.max(0, Math.min(GUIDE_STEPS.length - 1, index));
    const step = GUIDE_STEPS[clamped];
    setGuideStep(clamped);
    setActiveStage(step.stage);
    setActiveSourceTab(step.sourceTab || 'trends');
    setActiveFeatureId(step.featureId || null);
    setActiveNeuralTarget(step.neuralTarget || null);
  }, []);

  const closeGuide = useCallback(() => {
    setGuideStep(null);
  }, []);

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
        if (mapOpen) {
          setMapOpen(false);
        } else if (guideStep !== null) {
          closeGuide();
        } else {
          setActiveStage(null);
        }
        return;
      }
      if (mapOpen) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        if (guideStep !== null) {
          event.preventDefault();
          goToGuideStep(guideStep + delta);
          return;
        }
        const order = STAGE_DEFS.map(s => s.id);
        const curIdx = activeStage ? order.indexOf(activeStage) : -1;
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
  }, [activeStage, guideStep, mapOpen, goToGuideStep, closeGuide]);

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
    setGuideStep(null);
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
    setGuideStep(null);
    setActiveSourceTab(sourceTab);
    setActiveFeatureId(null);
    setActiveNeuralTarget(null);
    setActiveStage('sources');
  };

  const handleSelectFeature = featureId => {
    setGuideStep(null);
    setActiveFeatureId(featureId);
    setActiveNeuralTarget(null);
    setActiveStage('features');
  };

  const handleSelectNeural = targetId => {
    setGuideStep(null);
    setActiveNeuralTarget(targetId);
    setActiveFeatureId(null);
    setActiveStage('neural');
  };

  const currentGuide = guideStep !== null ? GUIDE_STEPS[guideStep] : null;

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
      <div
        className={`scope-shell${isExpanded ? ' is-expanded' : ''}`}
        data-reduced={reducedMotion}
        data-guide-active={currentGuide ? 'true' : undefined}
      >
        <div className="scope-ambient-bg" aria-hidden="true">
          <GhostFibers
            glowColor="#22c58b"
            lineColor="#79f2c2"
            secondaryColor="#116649"
            gradient="depth"
            speed={0.32}
            rollSpeed={0.08}
            layers={2}
            threads={58}
            brightness={0.68}
            glow={0.58}
            particles={0.38}
            sparkle={0.28}
            vignette={0.45}
            grain={0.04}
            mouseInteraction
            hoverEffect="focus"
            mouseStrength={0.45}
            pulseOnClick={false}
            intro={false}
            paused={reducedMotion || mapOpen}
          />
        </div>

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
          {mapOpen ? (
            <ClinicMapView
              clinics={allocation.clinics}
              meta={meta}
              surge={Number(scenarioData?.surge_multiplier ?? 1.0)}
              scenario={scenario}
              onClose={() => setMapOpen(false)}
            />
          ) : (
            <>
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
                    hoveredId={currentGuide ? currentGuide.highlightId : hoveredId}
                    onHover={setHoveredId}
                    onSelectStage={handleSelectStage}
                    onSelectSource={handleSelectSource}
                    onSelectFeature={handleSelectFeature}
                    onSelectNeural={handleSelectNeural}
                    reducedMotion={reducedMotion}
                  />
                </div>

                {currentGuide && (
                  <div className="guide-hud" role="dialog" aria-label="How to read these percentages">
                    <div className="guide-hud-head">
                      <span className="guide-step-counter">
                        {`${String(guideStep + 1).padStart(2, '0')} / ${String(GUIDE_STEPS.length).padStart(2, '0')}`}
                      </span>
                      <div className="guide-dots" role="tablist" aria-label="Walkthrough steps">
                        {GUIDE_STEPS.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            role="tab"
                            aria-selected={idx === guideStep}
                            aria-label={`Step ${idx + 1}: ${s.title}`}
                            className={`guide-dot${idx === guideStep ? ' is-active' : ''}`}
                            onClick={() => goToGuideStep(idx)}
                          />
                        ))}
                      </div>
                      <button type="button" className="guide-exit-btn" onClick={closeGuide}>
                        EXIT · ESC
                      </button>
                    </div>
                    <strong className="guide-title">{currentGuide.title}</strong>
                    <p className="guide-text">{currentGuide.text}</p>
                    <div className="guide-controls">
                      <button
                        type="button"
                        className="scope-btn"
                        disabled={guideStep === 0}
                        onClick={() => goToGuideStep(guideStep - 1)}
                      >
                        ← PREV
                      </button>
                      <span className="guide-kbd-hint">← → KEYS</span>
                      {guideStep < GUIDE_STEPS.length - 1 ? (
                        <button
                          type="button"
                          className="scope-btn is-active"
                          onClick={() => goToGuideStep(guideStep + 1)}
                        >
                          NEXT →
                        </button>
                      ) : (
                        <div className="guide-end-actions">
                          <button type="button" className="scope-btn" onClick={() => goToGuideStep(0)}>
                            REPLAY
                          </button>
                          <button type="button" className="scope-btn is-active" onClick={closeGuide}>
                            DONE
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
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
                  guideFocusTarget={currentGuide ? currentGuide.focusTarget : null}
                  onStartGuide={() => goToGuideStep(0)}
                  scenario={scenario}
                  onSelectScenario={setScenario}
                  payload={payload}
                  scenarioData={scenarioData}
                  allocation={allocation}
                  params={params}
                  onChangeParam={handleChangeParam}
                  onHover={setHoveredId}
                  onRequestBackend={emitBackend}
                  onClose={() => {
                    closeGuide();
                    setActiveStage(null);
                  }}
                  reducedMotion={reducedMotion}
                />
              )}

              {activeStage === 'gpu' && (
                <WireGlobeButton
                  onClick={() => {
                    closeGuide();
                    setMapOpen(true);
                  }}
                />
              )}
            </>
          )}
        </main>

        <nav className="scope-rail" aria-label="Pipeline stages">
          <div className="rail-stages">
            {STAGE_DEFS.map((stage, idx) => (
              <button
                key={stage.id}
                type="button"
                className={`rail-btn${!mapOpen && activeStage === stage.id ? ' is-active' : ''}`}
                aria-current={!mapOpen && activeStage === stage.id ? 'step' : undefined}
                onClick={() => {
                  setMapOpen(false);
                  handleSelectStage(stage.id);
                }}
              >
                <span className="rail-idx">{idx + 1}</span>
                <span>{stage.label}</span>
              </button>
            ))}
          </div>

          <div className="rail-actions">
            <button
              type="button"
              className={`rail-guide-btn${currentGuide ? ' is-active' : ''}`}
              onClick={() => (currentGuide ? closeGuide() : goToGuideStep(0))}
            >
              HOW TO READ
            </button>
            {isExpanded && (
              <button
                type="button"
                className="rail-overview-btn"
                onClick={() => {
                  closeGuide();
                  setActiveStage(null);
                }}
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
