import { useMemo, useState } from 'react';
import ElectricBorder from '../vendor/ElectricBorder';
import CountUp from '../vendor/CountUp';
import DecryptedText from '../vendor/DecryptedText';
import OscilloscopeTrace from './OscilloscopeTrace';
import { CHANNELS, FEATURE_META } from './topology.mjs';

const SCENARIO_BUTTONS = [
  { id: 'baseline', label: 'BASE' },
  { id: 'inversion', label: 'INV' },
  { id: 'q4', label: 'Q4' },
  { id: 'storm', label: 'STORM' },
];

export const SCENARIO_DESCRIPTIONS = {
  baseline: {
    title: 'Baseline',
    text: 'Uses current search, calendar, and weather inputs with no injected demand shock.',
  },
  inversion: {
    title: 'Winter Inversion',
    text: 'Adds a 14-day ramp up to +35 medical search points and 0.70 weather pressure to simulate a respiratory surge.',
  },
  q4: {
    title: 'Q4 Deductible Rush',
    text: 'Adds a 14-day ramp up to +30 dental search points and activates the year-end benefit-expiration flag.',
  },
  storm: {
    title: 'Storm Disruption',
    text: 'Applies a 5-day weather shock and 0.60×→1.45× search wave to simulate storm cancellations followed by concentrated rescheduling.',
  },
};

export const SOURCE_DESCRIPTIONS = {
  trends:
    'Regional 90-day search interest for dental emergency and urgent-care medical terms. Rolling 7-day/30-day velocity, 3-day acceleration, and FFT residuals feed the neural network to flag abnormal demand momentum.',
  calendar:
    'Cyclical 7-day sine/cosine harmonics paired with a year-end Q4 deductible flag. Captures recurring weekday booking patterns and November–December benefit-expiration surges.',
  weather:
    'National Weather Service alert severity scaled from 0 to 1 with a 2-day lag. Models weather disruptions, winter inversions, and post-storm appointment rescheduling waves.',
  npi:
    'CMS NPI Registry dental and urgent-care practices grouped by address to estimate operatories and staffing pressure. Feeds the capacity bus directly into per-clinic GPU allocation for mounted camera charting.',
};

export const STAGE_DESCRIPTIONS = {
  sources:
    'Four public and regional input feeds—Google Trends, calendar harmonics, NWS weather alerts, and CMS NPI clinic registries—normalized daily into the forecasting and capacity pipeline.',
  features:
    'Ten causal daily features computed from trailing windows: dental/medical velocity and 3-day acceleration, 30-day FFT spectral baseline residuals, 7-day cyclical harmonics, Q4 deductible flag, and lagged weather shock.',
  neural:
    'A two-layer 32-unit GRU reads the trailing 14×10 standardized feature tensor into recurrent memory, then temporal attention weights which recent days drive the surge forecast.',
  surge:
    'Bounded 72-hour regional demand multiplier (0.75×–2.25×) produced by the Attention-GRU. Values above 1.0× indicate elevated expected appointment volume relative to modeled baseline.',
  gpu:
    'Combines the 72-hour surge multiplier with per-clinic estimated operatories (0.5 GPU/operatory) to compare elastic Pulse GPU planning against 1.85× static peak provisioning.',
  savings:
    'Converts planned versus static peak GPU counts into monthly and annual infrastructure economics at $1.15 per GPU-hour across a 730-hour month.',
};

export const PARAM_DESCRIPTIONS = {
  alpha: {
    label: 'α · Elasticity',
    formula: 'base × (1 + α · max(0, surge − 1))',
    text: 'Controls how aggressively planned GPU capacity scales per operatory when the 72-hour surge multiplier rises above 1.00×.',
  },
  gamma: {
    label: 'γ · Reserve Buffer',
    formula: '+ γ GPUs per facility',
    text: 'Flat reserve GPUs added to every clinic regardless of surge. On cohorts with many small clinics, γ × clinic count can push total dynamic GPUs above static peak.',
  },
  w1: {
    label: 'w1 · Surge Weight',
    formula: 'w1 × surge_multiplier',
    text: 'Weight placed on the regional 72-hour demand surge inside each clinic’s normalized 0–100 priority ranking.',
  },
  w2: {
    label: 'w2 · Facility Scale',
    formula: 'w2 × ln(1 + operatories)',
    text: 'Weight placed on log-scaled operatory count, prioritizing larger multi-chair practices for mounted camera inference.',
  },
  w3: {
    label: 'w3 · Staffing Pressure',
    formula: 'w3 × shortage_index',
    text: 'Weight placed on the clinic’s staffing-shortage proxy (0–1), elevating understaffed practices that benefit most from automated charting.',
  },
};

export const FEATURE_DESCRIPTIONS = {
  'feat-0': {
    code: 'D·VEL',
    name: 'Dental velocity',
    formula: 'MA7(dental) / MA30(dental)',
    text: '7-day over 30-day dental search moving-average ratio measuring short-term dental demand momentum relative to the trailing monthly baseline.',
  },
  'feat-1': {
    code: 'M·VEL',
    name: 'Medical velocity',
    formula: 'MA7(medical) / MA30(medical)',
    text: '7-day over 30-day urgent-care medical search moving-average ratio tracking emerging respiratory or acute walk-in demand.',
  },
  'feat-2': {
    code: 'D·ACC',
    name: 'Dental acceleration',
    formula: 'D·VEL(t) − D·VEL(t−3)',
    text: '3-day rate of change in dental velocity; positive values signal an accelerating booking ramp before appointments saturate.',
  },
  'feat-3': {
    code: 'M·ACC',
    name: 'Medical acceleration',
    formula: 'M·VEL(t) − M·VEL(t−3)',
    text: '3-day rate of change in medical velocity; captures sudden inflection points in urgent-care search demand.',
  },
  'feat-4': {
    code: 'FFT·Δ',
    name: 'Spectral residual',
    formula: 'raw_interest − top3_FFT_baseline',
    text: 'Combined search interest minus the trailing 30-day top-3 Fourier harmonic baseline, isolating unusual non-cyclic demand spikes.',
  },
  'feat-5': {
    code: 'WK·PWR',
    name: 'Weekly harmonic power',
    formula: 'P(1/7d) / ΣP',
    text: 'Share of detrended 30-day spectral power concentrated near the 7-day cycle, measuring how strongly demand follows a normal weekly rhythm.',
  },
  'feat-6': {
    code: 'SIN·7D',
    name: 'Weekday sine',
    formula: 'sin(2π · day_of_week / 7)',
    text: 'Cyclical sine projection of the weekday index so the network reads weekly booking cadence continuously without a Sunday-to-Monday jump.',
  },
  'feat-7': {
    code: 'COS·7D',
    name: 'Weekday cosine',
    formula: 'cos(2π · day_of_week / 7)',
    text: 'Cyclical cosine projection paired with SIN·7D to encode each day of the week uniquely in 2D phase space.',
  },
  'feat-8': {
    code: 'Q4·RSH',
    name: 'Year-end benefit rush',
    formula: '1.0 if month ∈ {11, 12} else 0.0',
    text: 'Calendar gate active in November and December (and the Q4 scenario) capturing annual dental insurance deductible expiration surges.',
  },
  'feat-9': {
    code: 'WX·SHK',
    name: 'Weather pressure',
    formula: 'clip(shock(t) + 0.65·shock(t−2), 0, 1)',
    text: 'NWS weather alert severity combined with a 0.65× two-day lag to model storm cancellations followed by concentrated rescheduling waves.',
  },
};

export default function StageDrawer({
  activeStage,
  activeSourceTab,
  onSelectSource,
  activeFeatureId = null,
  onSelectFeature,
  activeNeuralTarget = null,
  onSelectNeural,
  guideFocusTarget = null,
  onStartGuide,
  scenario,
  onSelectScenario,
  payload,
  scenarioData,
  allocation,
  params,
  onChangeParam,
  onHover,
  onRequestBackend,
  onClose,
  reducedMotion = false,
}) {
  const [clinicQuery, setClinicQuery] = useState('');
  const [expandedClinicId, setExpandedClinicId] = useState(null);
  const [activeParamKey, setActiveParamKey] = useState(null);
  const [dentalCsv, setDentalCsv] = useState('');
  const [medicalCsv, setMedicalCsv] = useState('');

  const meta = payload?.meta || {};
  const signals = scenarioData?.signals || {};
  const clinics = allocation?.clinics || [];
  const metrics = allocation?.metrics || {};
  const forecast = allocation?.forecast || [];

  const cityBars = useMemo(() => {
    const counts = new Map();
    for (const c of payload?.clinics || []) {
      const city = c.city || 'Other';
      counts.set(city, (counts.get(city) || 0) + (Number(c.estimated_operatories) || 0));
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [payload?.clinics]);

  const maxCityOps = Math.max(1, ...cityBars.map(([, v]) => v));

  const filteredClinics = useMemo(() => {
    const q = clinicQuery.trim().toLowerCase();
    if (!q) return clinics;
    return clinics.filter(c =>
      `${c.name} ${c.city} ${c.zip} ${c.specialty}`.toLowerCase().includes(q)
    );
  }, [clinics, clinicQuery]);

  const exportCsv = () => {
    const cols = ['name', 'city', 'zip', 'specialty', 'priority_score', 'estimated_operatories', 'static_gpus', 'dynamic_gpus', 'action_brief'];
    const esc = val => `"${String(val ?? '').replaceAll('"', '""')}"`;
    const csv = [
      cols.join(','),
      ...filteredClinics.map(row => cols.map(c => esc(row[c])).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daentra-pulse-${meta.metro || 'SF'}-${scenario}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const readCsvFile = (event, setter) => {
    const file = event.target.files?.[0];
    if (!file) return;
    file.text().then(text => setter(text));
  };

  const submitCsvImport = () => {
    if (!dentalCsv || !medicalCsv) return;
    onRequestBackend({ csvImport: { metro: meta.metro || 'SF', dental: dentalCsv, medical: medicalCsv } });
  };

  if (!activeStage) return null;

  const surge = Number(scenarioData?.surge_multiplier ?? 1.0);
  const savings = Number(metrics.monthly_cost_savings_usd ?? 0);
  const headroom = Number(metrics.sla_headroom_pct ?? 0);
  const maxAttention = Math.max(...(scenarioData?.attention_weights || [1]), 0.001);
  const peakAttentionIdx = (scenarioData?.attention_weights || []).indexOf(maxAttention);
  const peakAttentionDate = scenarioData?.dates?.[peakAttentionIdx] || (peakAttentionIdx >= 0 ? `T-${13 - peakAttentionIdx}` : '--');
  const hiddenActs = scenarioData?.hidden_activations || [];
  const hiddenGroups = scenarioData?.hidden_groups || [];
  const maxHidden = Math.max(...hiddenActs.map(v => Math.abs(v)), 0.01);
  const focusedFeature = activeFeatureId ? FEATURE_DESCRIPTIONS[activeFeatureId] : null;
  const focusedFeatureMeta = activeFeatureId ? FEATURE_META.find(f => f.id === activeFeatureId) : null;
  const focusedFeatureVal = focusedFeatureMeta ? Number(scenarioData?.latest_features?.[focusedFeatureMeta.index] ?? 0) : 0;
  const focusedFeatureImp = focusedFeatureMeta ? Number(scenarioData?.input_importance?.[focusedFeatureMeta.index] ?? 0) * 100 : 0;
  const guideState = target => (guideFocusTarget ? (guideFocusTarget === target ? 'focus' : 'dim') : undefined);
  const guideDim = guideFocusTarget ? 'dim' : undefined;

  return (
    <aside
      className="stage-drawer"
      aria-label={`${activeStage} inspector`}
      data-guide-focus={guideFocusTarget || undefined}
    >
      <div className="drawer-head">
        <div className="drawer-title-group">
          <span className="drawer-channel-tag">
            <DecryptedText
              text={
                activeStage === 'sources'
                  ? `SRC // ${activeSourceTab.toUpperCase()}`
                  : activeStage === 'features'
                  ? 'DSP // FFT & TENSOR'
                  : activeStage === 'neural'
                  ? 'GRU // 32H + ATTN'
                  : activeStage === 'surge'
                  ? 'OUT // 72H SURGE'
                  : activeStage === 'savings'
                  ? 'OUT // SAVINGS $'
                  : 'OUT // GPU ALLOCATION'
              }
              animateOn="view"
              speed={28}
              sequential={true}
            />
          </span>
        </div>
        <button type="button" className="drawer-close" onClick={onClose} aria-label="Return to full pipeline">
          ESC
        </button>
      </div>

      {activeStage === 'sources' && (
        <div className="drawer-body">
          <p className="stage-sub-explainer" data-guide-state={guideDim}>{STAGE_DESCRIPTIONS.sources}</p>
          <div className="sub-tabs" role="tablist" aria-label="Data source channels" data-guide-state={guideDim}>
            {[
              { id: 'trends', label: 'TRENDS', color: CHANNELS.dental },
              { id: 'calendar', label: 'CYCLE', color: CHANNELS.calendar },
              { id: 'weather', label: 'WEATHER', color: CHANNELS.weather },
              { id: 'npi', label: 'NPI CAM', color: CHANNELS.npi },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeSourceTab === tab.id}
                className={`sub-tab${activeSourceTab === tab.id ? ' is-active' : ''}`}
                style={{ '--tab-color': tab.color }}
                onPointerEnter={() => onHover(`src-${tab.id}`)}
                onPointerLeave={() => onHover(null)}
                onClick={() => onSelectSource(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {SOURCE_DESCRIPTIONS[activeSourceTab] && (
            <p className="source-explainer" data-guide-state={guideDim}>{SOURCE_DESCRIPTIONS[activeSourceTab]}</p>
          )}

          {activeSourceTab === 'npi' && (
            <div className="drawer-section">
              <div className="telemetry-strip">
                <div><span>CLINICS</span><strong>{payload?.clinics?.length ?? 0}</strong></div>
                <div><span>OPERATORIES</span><strong>{Math.round(metrics.total_operatories ?? 0)}</strong></div>
                <div><span>SOURCE</span><strong>{meta.offline ? 'SIM' : meta.clinic_source}</strong></div>
              </div>

              <div className="bar-list" aria-label="Operatories by city">
                {cityBars.map(([city, ops]) => (
                  <div key={city} className="bar-row">
                    <span className="bar-label">{city}</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${(ops / maxCityOps) * 100}%`, background: CHANNELS.npi }} />
                    </div>
                    <span className="bar-val">{Math.round(ops)}</span>
                  </div>
                ))}
              </div>

              <div className="action-row">
                <button
                  type="button"
                  className={`scope-btn${meta.offline ? ' is-active' : ''}`}
                  onClick={() => onRequestBackend({ offline: !meta.offline })}
                >
                  {meta.offline ? 'MODE: SYNTHETIC' : 'MODE: SNAPSHOT'}
                </button>
                <button
                  type="button"
                  className="scope-btn"
                  disabled={meta.offline}
                  onClick={() => onRequestBackend({ refresh: true })}
                >
                  REFRESH
                </button>
              </div>
            </div>
          )}

          {activeSourceTab === 'trends' && (
            <div className="drawer-section">
              <div data-guide-state={guideState('trends-trace')}>
                <OscilloscopeTrace
                  ariaLabel="Dental and medical search interest"
                  xLabels={signals.dates || []}
                  minOverride={0}
                  maxOverride={100}
                  series={[
                    { id: 'dental', label: 'CH1 DENTAL', values: signals.dental_interest || [], color: CHANNELS.dental },
                    { id: 'medical', label: 'CH2 MEDICAL', values: signals.medical_interest || [], color: CHANNELS.medical },
                  ]}
                />
              </div>
              <div className="telemetry-strip" data-guide-state={guideDim}>
                <div><span>FEED</span><strong>{meta.trends_source}</strong></div>
                <div><span>WINDOW</span><strong>{`${signals.dates?.length || 0}D`}</strong></div>
              </div>
              <details className="csv-disclosure" data-guide-state={guideDim}>
                <summary>GOOGLE TRENDS CSV IMPORT</summary>
                <div className="csv-body">
                  <div className="csv-links">
                    {meta.trends_links?.dental && (
                      <a href={meta.trends_links.dental} target="_blank" rel="noreferrer">DENTAL QUERY</a>
                    )}
                    {meta.trends_links?.medical && (
                      <a href={meta.trends_links.medical} target="_blank" rel="noreferrer">MEDICAL QUERY</a>
                    )}
                  </div>
                  <div className="csv-pickers">
                    <label>
                      <span>DENTAL CSV</span>
                      <input type="file" accept=".csv" disabled={meta.offline} onChange={e => readCsvFile(e, setDentalCsv)} />
                    </label>
                    <label>
                      <span>MEDICAL CSV</span>
                      <input type="file" accept=".csv" disabled={meta.offline} onChange={e => readCsvFile(e, setMedicalCsv)} />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="scope-btn"
                    disabled={meta.offline || !dentalCsv || !medicalCsv}
                    onClick={submitCsvImport}
                  >
                    LOAD EXPORTS
                  </button>
                  {meta.import_feedback?.message && (
                    <span className={`import-msg${meta.import_feedback.ok ? ' is-ok' : ' is-err'}`}>
                      {meta.import_feedback.message}
                    </span>
                  )}
                </div>
              </details>
            </div>
          )}

          {activeSourceTab === 'weather' && (
            <div className="drawer-section">
              <div className="drawer-section" data-guide-state={guideState('weather-trace')}>
                <OscilloscopeTrace
                  ariaLabel="Weather shock index waveform"
                  xLabels={signals.dates || []}
                  minOverride={0}
                  maxOverride={1}
                  series={[
                    {
                      id: 'wx',
                      label: 'CH3 WX SHOCK',
                      values: signals.weather_shock_index || [],
                      color: CHANNELS.weather,
                      fillArea: true,
                      digits: 2,
                    },
                  ]}
                />
                <div className="telemetry-strip">
                  <div><span>NWS FEED</span><strong>{meta.weather_source}</strong></div>
                  <div><span>LATEST</span><strong>{Number(signals.weather_shock_index?.at(-1) ?? 0).toFixed(2)}</strong></div>
                </div>
              </div>
              <div className="action-row" data-guide-state={guideDim}>
                {SCENARIO_BUTTONS.map(sc => (
                  <button
                    key={sc.id}
                    type="button"
                    className={`scope-btn${scenario === sc.id ? ' is-active' : ''}`}
                    onClick={() => onSelectScenario(sc.id)}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
              {SCENARIO_DESCRIPTIONS[scenario] && (
                <div className="scenario-detail" data-guide-state={guideDim}>
                  <strong>{SCENARIO_DESCRIPTIONS[scenario].title}</strong>
                  <p className="source-explainer">{SCENARIO_DESCRIPTIONS[scenario].text}</p>
                </div>
              )}
            </div>
          )}

          {activeSourceTab === 'calendar' && (
            <div className="drawer-section">
              <OscilloscopeTrace
                ariaLabel="7-day harmonic calendar encoding"
                xLabels={(signals.dates || []).slice(-28)}
                zeroLine={true}
                minOverride={-1.05}
                maxOverride={1.05}
                series={[
                  { id: 'sin', label: 'SIN·7D', values: (signals.dow_sin || []).slice(-28), color: CHANNELS.calendar, digits: 2 },
                  { id: 'cos', label: 'COS·7D', values: (signals.dow_cos || []).slice(-28), color: CHANNELS.medical, dashed: true, digits: 2 },
                ]}
              />
              <div className="telemetry-strip">
                <div><span>Q4 RUSH GATE</span><strong>{Number(signals.is_q4_deductible_rush?.at(-1) ?? 0) >= 0.5 ? 'ACTIVE' : 'OFF'}</strong></div>
                <div><span>HARMONIC</span><strong>7D CYCLE</strong></div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeStage === 'features' && (
        <div className="drawer-body">
          {focusedFeature ? (
            <div className="focus-explainer" data-guide-state={guideState('feature-focus')}>
              <div className="focus-explainer-top">
                <div className="focus-title-row">
                  <strong style={{ color: CHANNELS[focusedFeatureMeta?.channel || 'dental'] }}>{focusedFeature.code}</strong>
                  <span>{focusedFeature.name}</span>
                  <code>{focusedFeature.formula}</code>
                </div>
                {onSelectFeature && (
                  <button type="button" className="focus-reset-btn" onClick={() => onSelectFeature(null)}>
                    ALL 10
                  </button>
                )}
              </div>
              <p className="source-explainer">{focusedFeature.text}</p>
              <div className="telemetry-strip">
                <div><span>LATEST VALUE</span><strong>{focusedFeatureVal.toFixed(3)}</strong></div>
                <div><span>SENSITIVITY</span><strong>{`${focusedFeatureImp.toFixed(1)}%`}</strong></div>
                <div><span>CHANNEL</span><strong>{(focusedFeatureMeta?.channel || 'dental').toUpperCase()}</strong></div>
              </div>
            </div>
          ) : (
            <p className="source-explainer" data-guide-state={guideDim}>{STAGE_DESCRIPTIONS.features}</p>
          )}

          <div data-guide-state={guideDim}>
            <OscilloscopeTrace
              ariaLabel="FFT signal decomposition"
              xLabels={signals.dates || []}
              series={[
                { id: 'raw', label: 'RAW', values: signals.raw_interest || [], color: CHANNELS.dental },
                { id: 'base', label: 'FFT BASE', values: signals.fft_expected_baseline || [], color: CHANNELS.medical, dashed: true },
                { id: 'res', label: 'RESIDUAL', values: signals.fft_residual || [], color: CHANNELS.surge, fillArea: true, width: 1.4 },
              ]}
            />
          </div>

          <div className="tensor-block" data-guide-state={guideDim}>
            <div className="tensor-head">
              <span>14D × 10 STANDARDIZED TENSOR</span>
              <span>CLICK FEATURE TO INSPECT</span>
            </div>
            <div className="tensor-col-labels">
              {FEATURE_META.map(f => (
                <button
                  key={f.id}
                  type="button"
                  className={`tensor-col-btn${activeFeatureId === f.id ? ' is-active' : ''}`}
                  style={{ color: CHANNELS[f.channel] }}
                  onPointerEnter={() => onHover(f.id)}
                  onPointerLeave={() => onHover(null)}
                  onClick={() => onSelectFeature && onSelectFeature(activeFeatureId === f.id ? null : f.id)}
                >
                  {f.code.split('·')[0]}
                </button>
              ))}
            </div>
            <div className="tensor-grid" role="grid" aria-label="14 by 10 feature tensor">
              {(scenarioData?.tensor_scaled || []).map((row, rIdx) => (
                <div key={`tr-${rIdx}`} className="tensor-row">
                  {row.map((val, cIdx) => {
                    const mag = Math.min(1, Math.abs(val) / 2.6);
                    const color = val >= 0 ? CHANNELS.dental : CHANNELS.medical;
                    return (
                      <span
                        key={`tc-${rIdx}-${cIdx}`}
                        className="tensor-cell"
                        style={{ backgroundColor: color, opacity: 0.14 + mag * 0.84 }}
                        onPointerEnter={() => onHover(`feat-${cIdx}`)}
                        onPointerLeave={() => onHover(null)}
                        title={`${FEATURE_META[cIdx]?.code}: ${Number(val).toFixed(2)}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeStage === 'neural' && (
        <div className="drawer-body">
          <p className="source-explainer">{STAGE_DESCRIPTIONS.neural}</p>
          {activeNeuralTarget && (
            <div className="focus-explainer-top">
              <div className="focus-title-row">
                <strong style={{ color: CHANNELS.medical }}>
                  {activeNeuralTarget === 'attn' ? 'ATTN·14D' : activeNeuralTarget.toUpperCase()}
                </strong>
                <span>
                  {activeNeuralTarget === 'attn'
                    ? `Peak attention ${(maxAttention * 100).toFixed(1)}% on ${peakAttentionDate}`
                    : `Cluster mean activation ${Number(
                        hiddenGroups[Number(activeNeuralTarget.split('-')[1] || 0)] ?? 0
                      ).toFixed(3)}`}
                </span>
              </div>
              {onSelectNeural && (
                <button type="button" className="focus-reset-btn" onClick={() => onSelectNeural(null)}>
                  ALL
                </button>
              )}
            </div>
          )}
          <div className="tensor-block">
            <div className="tensor-head">
              <span>32 GRU HIDDEN UNITS → 8 CLUSTERS</span>
              <span>BIPOLAR ACTIVATION</span>
            </div>
            <div className="gru-bars">
              {hiddenActs.map((val, idx) => {
                const groupIdx = Math.floor(idx / 4);
                const pct = Math.min(100, (Math.abs(val) / maxHidden) * 100);
                return (
                  <div
                    key={`hu-${idx}`}
                    className="gru-bar-col"
                    onPointerEnter={() => onHover(`gru-${groupIdx}`)}
                    onPointerLeave={() => onHover(null)}
                    title={`H${groupIdx + 1}.${(idx % 4) + 1}: ${Number(val).toFixed(3)}`}
                  >
                    <div
                      className="gru-bar-fill"
                      style={{
                        height: `${Math.max(8, pct)}%`,
                        background: val >= 0 ? CHANNELS.dental : CHANNELS.medical,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="tensor-block" onPointerEnter={() => onHover('attn')} onPointerLeave={() => onHover(null)}>
            <div className="tensor-head">
              <span>14-DAY TEMPORAL ATTENTION</span>
              <span>{`PEAK ${(maxAttention * 100).toFixed(1)}%`}</span>
            </div>
            <div className="attn-bars">
              {(scenarioData?.attention_weights || []).map((w, idx) => {
                const isPeak = w === maxAttention;
                const dateStr = scenarioData?.dates?.[idx] || `T-${13 - idx}`;
                return (
                  <div key={`ab-${idx}`} className="attn-col" title={`${dateStr}: ${(w * 100).toFixed(1)}%`}>
                    <div
                      className="attn-fill"
                      style={{
                        height: `${Math.max(8, (w / maxAttention) * 100)}%`,
                        background: isPeak ? CHANNELS.weather : CHANNELS.medical,
                      }}
                    />
                    <span className="attn-day">{dateStr.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {activeStage === 'surge' && (
        <div className="drawer-body">
          <div data-guide-state={guideState('surge-readout')}>
            <ElectricBorder
              color={surge >= 1.4 ? CHANNELS.surge : CHANNELS.dental}
              speed={0.85}
              chaos={0.3}
              thickness={1.2}
              glow={0.55}
              borderRadius={10}
              active={!reducedMotion}
              className="surge-electric-frame"
            >
              <div className="surge-hero-readout">
                <div>
                  <span className="surge-tag">72H DEMAND MULTIPLIER</span>
                  <div className="surge-value" style={{ color: surge >= 1.4 ? CHANNELS.surge : CHANNELS.dental }}>
                    <CountUp to={surge} decimals={2} duration={0.5} suffix="×" trigger="load" />
                  </div>
                </div>
                <span className="surge-state-pill">
                  <DecryptedText
                    text={surge >= 1.45 ? 'HIGH SURGE' : surge >= 1.2 ? 'ELEVATED' : 'NOMINAL'}
                    animateOn="view"
                    speed={32}
                  />
                </span>
              </div>
            </ElectricBorder>
          </div>

          <p className="source-explainer" data-guide-state={guideDim}>{STAGE_DESCRIPTIONS.surge}</p>

          <div className="drawer-section" data-guide-state={guideState('scenario-compare')}>
            <div className="scenario-compare">
              {SCENARIO_BUTTONS.map(sc => {
                const scVal = Number(payload?.scenarios?.[sc.id]?.surge_multiplier ?? 1.0);
                const widthPct = Math.min(100, Math.max(10, ((scVal - 0.75) / 1.5) * 100));
                const active = scenario === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    className={`scenario-compare-row${active ? ' is-active' : ''}`}
                    onClick={() => onSelectScenario(sc.id)}
                  >
                    <span className="sc-code">{sc.label}</span>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${widthPct}%`,
                          background: scVal >= 1.4 ? CHANNELS.surge : CHANNELS.dental,
                        }}
                      />
                    </div>
                    <span className="sc-val">{`${scVal.toFixed(2)}×`}</span>
                  </button>
                );
              })}
            </div>

            {SCENARIO_DESCRIPTIONS[scenario] && (
              <div className="scenario-detail">
                <strong>{SCENARIO_DESCRIPTIONS[scenario].title}</strong>
                <p className="source-explainer">{SCENARIO_DESCRIPTIONS[scenario].text}</p>
              </div>
            )}
          </div>

          {!guideFocusTarget && onStartGuide && (
            <button type="button" className="guide-launch-btn" onClick={onStartGuide}>
              HOW TO READ THESE PERCENTAGES
            </button>
          )}

          <div data-guide-state={guideDim}>
            <OscilloscopeTrace
              ariaLabel="14-day surge relaxation curve"
              xLabels={forecast.map(f => f.date)}
              minOverride={0.75}
              maxOverride={2.25}
              series={[
                {
                  id: 'proj',
                  label: '14D RELAXATION',
                  values: forecast.map(f => f.projected_surge),
                  color: surge >= 1.4 ? CHANNELS.surge : CHANNELS.dental,
                  fillArea: true,
                  digits: 2,
                  unit: '×',
                },
              ]}
            />
          </div>
        </div>
      )}

      {activeStage === 'gpu' && (
        <div className="drawer-body drawer-body--gpu">
          <p className="source-explainer" data-guide-state={guideDim}>{STAGE_DESCRIPTIONS.gpu}</p>
          <div className="drawer-section" data-guide-state={guideState('gpu-telemetry')}>
            <div className="telemetry-strip telemetry-strip--4">
              <div>
                <span>DYNAMIC</span>
                <strong style={{ color: CHANNELS.npi }}>
                  <CountUp to={Number(metrics.dynamic_gpus_allocated ?? 0)} decimals={0} duration={0.4} separator="," trigger="load" />
                </strong>
              </div>
              <div>
                <span>STATIC PEAK</span>
                <strong>
                  <CountUp to={Number(metrics.static_gpus_required ?? 0)} decimals={0} duration={0.4} separator="," trigger="load" />
                </strong>
              </div>
              <div>
                <span>{savings < 0 ? 'EXTRA/MO' : 'SAVED/MO'}</span>
                <strong style={{ color: savings < 0 ? CHANNELS.weather : CHANNELS.dental }}>
                  <CountUp to={Math.abs(savings)} decimals={0} duration={0.4} prefix="$" separator="," trigger="load" />
                </strong>
              </div>
              <div>
                <span>HEADROOM</span>
                <strong style={{ color: headroom < 0 ? CHANNELS.surge : CHANNELS.medical }}>
                  {`${headroom.toFixed(1)}%`}
                </strong>
              </div>
            </div>

            <div className="param-grid" aria-label="Allocation parameters">
              {[
                { key: 'alpha', label: 'α ELASTIC', min: 0.25, max: 2.5, step: 0.05 },
                { key: 'gamma', label: 'γ BUFFER', min: 0, max: 5, step: 0.1 },
                { key: 'w1', label: 'w1 SURGE', min: 0, max: 2.5, step: 0.05 },
                { key: 'w2', label: 'w2 SCALE', min: 0, max: 2.5, step: 0.05 },
                { key: 'w3', label: 'w3 SHORT', min: 0, max: 2.5, step: 0.05 },
              ].map(p => (
                <label
                  key={p.key}
                  className={`param-slider${activeParamKey === p.key ? ' is-active' : ''}`}
                  onClick={() => setActiveParamKey(p.key)}
                >
                  <div className="param-top">
                    <span>{p.label}</span>
                    <strong>{Number(params[p.key]).toFixed(2)}</strong>
                  </div>
                  <input
                    type="range"
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={params[p.key]}
                    onFocus={() => setActiveParamKey(p.key)}
                    onPointerDown={() => setActiveParamKey(p.key)}
                    onChange={e => onChangeParam(p.key, Number(e.target.value))}
                  />
                </label>
              ))}
            </div>
            {activeParamKey && PARAM_DESCRIPTIONS[activeParamKey] && (
              <div className="param-explainer">
                <div className="focus-explainer-top">
                  <div className="focus-title-row">
                    <strong style={{ color: CHANNELS.dental }}>{PARAM_DESCRIPTIONS[activeParamKey].label}</strong>
                    <code>{PARAM_DESCRIPTIONS[activeParamKey].formula}</code>
                  </div>
                  <button
                    type="button"
                    className="focus-reset-btn"
                    onClick={() => setActiveParamKey(null)}
                    aria-label="Close parameter explanation"
                  >
                    ×
                  </button>
                </div>
                <p className="source-explainer">{PARAM_DESCRIPTIONS[activeParamKey].text}</p>
              </div>
            )}
          </div>

          <div className="drawer-section" data-guide-state={guideDim}>
            <OscilloscopeTrace
              ariaLabel="14-day static versus dynamic GPU allocation"
              xLabels={forecast.map(f => f.date)}
              height={122}
              minOverride={0}
              series={[
                { id: 'static', label: 'STATIC', values: forecast.map(f => f.static_gpus), color: '#6b857e', dashed: true, digits: 0 },
                { id: 'dynamic', label: 'PULSE', values: forecast.map(f => f.dynamic_gpus), color: CHANNELS.dental, fillArea: true, digits: 0 },
              ]}
            />

            <div className="clinic-tools">
              <input
                type="search"
                placeholder="Filter clinic / city / ZIP"
                value={clinicQuery}
                onChange={e => setClinicQuery(e.target.value)}
                aria-label="Filter clinics"
              />
              <button type="button" className="scope-btn" onClick={exportCsv} disabled={!filteredClinics.length}>
                EXPORT CSV
              </button>
            </div>

            <div className="clinic-list" role="list" aria-label="Ranked clinic allocations">
              {filteredClinics.slice(0, 35).map((c, idx) => {
                const isOpen = expandedClinicId === c.id;
                return (
                  <div key={c.id || idx} className="clinic-row-wrap" role="listitem">
                    <button
                      type="button"
                      className={`clinic-row${isOpen ? ' is-open' : ''}`}
                      onClick={() => setExpandedClinicId(isOpen ? null : c.id)}
                    >
                      <span className="cr-rank">{String(idx + 1).padStart(2, '0')}</span>
                      <span className="cr-name">{c.name}</span>
                      <span className="cr-city">{c.city}</span>
                      <span className="cr-score">{Number(c.priority_score).toFixed(1)}</span>
                      <span className="cr-gpu">{`${c.dynamic_gpus} GPU`}</span>
                    </button>
                    {isOpen && <div className="clinic-brief">{c.action_brief}</div>}
                  </div>
                );
              })}
              {!filteredClinics.length && <div className="clinic-empty">No matching clinics.</div>}
            </div>
          </div>
        </div>
      )}

      {activeStage === 'savings' && (
        <div className="drawer-body">
          <p className="source-explainer">{STAGE_DESCRIPTIONS.savings}</p>

          <div className="telemetry-strip telemetry-strip--4">
            <div>
              <span>PULSE /MO</span>
              <strong style={{ color: CHANNELS.npi }}>
                <CountUp
                  to={Number(metrics.dynamic_monthly_cost_usd ?? 0)}
                  decimals={0}
                  duration={0.4}
                  prefix="$"
                  separator=","
                  trigger="load"
                />
              </strong>
            </div>
            <div>
              <span>STATIC /MO</span>
              <strong>
                <CountUp
                  to={Number(metrics.static_monthly_cost_usd ?? 0)}
                  decimals={0}
                  duration={0.4}
                  prefix="$"
                  separator=","
                  trigger="load"
                />
              </strong>
            </div>
            <div>
              <span>{savings < 0 ? 'OVER STATIC' : 'NET SAVINGS'}</span>
              <strong style={{ color: savings < 0 ? CHANNELS.weather : CHANNELS.savings }}>
                <CountUp
                  to={Math.abs(savings)}
                  decimals={0}
                  duration={0.4}
                  prefix={savings < 0 ? '-$' : '+$'}
                  separator=","
                  trigger="load"
                />
              </strong>
            </div>
            <div>
              <span>12-MO DELTA</span>
              <strong style={{ color: savings < 0 ? CHANNELS.weather : CHANNELS.savings }}>
                <CountUp
                  to={Math.abs(Number(metrics.annual_savings_usd ?? savings * 12))}
                  decimals={0}
                  duration={0.4}
                  prefix={savings < 0 ? '-$' : '+$'}
                  separator=","
                  trigger="load"
                />
              </strong>
            </div>
          </div>

          <OscilloscopeTrace
            ariaLabel="14-day static versus dynamic daily GPU spend"
            xLabels={forecast.map(f => f.date)}
            height={132}
            minOverride={0}
            series={[
              {
                id: 'static-usd',
                label: 'STATIC $/DAY',
                values: forecast.map(f => f.static_daily_usd),
                color: '#6b857e',
                dashed: true,
                digits: 0,
              },
              {
                id: 'dynamic-usd',
                label: 'PULSE $/DAY',
                values: forecast.map(f => f.dynamic_daily_usd),
                color: CHANNELS.savings,
                fillArea: true,
                digits: 0,
              },
            ]}
          />

          <div className="econ-grid" aria-label="Unit economics">
            <div>
              <span>PULSE BURN /HR</span>
              <strong>{`$${Number(metrics.dynamic_hourly_cost_usd ?? 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}/hr`}</strong>
            </div>
            <div>
              <span>STATIC BURN /HR</span>
              <strong>{`$${Number(metrics.static_hourly_cost_usd ?? 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}/hr`}</strong>
            </div>
            <div>
              <span>AVG / CLINIC /MO</span>
              <strong>{`$${Number(metrics.cost_per_clinic_monthly_usd ?? 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`}</strong>
            </div>
            <div>
              <span>AVG / OPERATORY /MO</span>
              <strong>{`$${Number(metrics.cost_per_operatory_monthly_usd ?? 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`}</strong>
            </div>
          </div>

          <div className="param-grid param-grid--2" aria-label="Capacity spend controls">
            {[
              { key: 'alpha', label: 'α ELASTIC', min: 0.25, max: 2.5, step: 0.05 },
              { key: 'gamma', label: 'γ BUFFER', min: 0, max: 5, step: 0.1 },
            ].map(p => (
              <label
                key={`sav-${p.key}`}
                className={`param-slider${activeParamKey === p.key ? ' is-active' : ''}`}
                onClick={() => setActiveParamKey(p.key)}
              >
                <div className="param-top">
                  <span>{p.label}</span>
                  <strong>{Number(params[p.key]).toFixed(2)}</strong>
                </div>
                <input
                  type="range"
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={params[p.key]}
                  onFocus={() => setActiveParamKey(p.key)}
                  onPointerDown={() => setActiveParamKey(p.key)}
                  onChange={e => onChangeParam(p.key, Number(e.target.value))}
                />
              </label>
            ))}
          </div>
          {activeParamKey && PARAM_DESCRIPTIONS[activeParamKey] && (
            <div className="param-explainer">
              <div className="focus-explainer-top">
                <div className="focus-title-row">
                  <strong style={{ color: CHANNELS.savings }}>{PARAM_DESCRIPTIONS[activeParamKey].label}</strong>
                  <code>{PARAM_DESCRIPTIONS[activeParamKey].formula}</code>
                </div>
                <button
                  type="button"
                  className="focus-reset-btn"
                  onClick={() => setActiveParamKey(null)}
                  aria-label="Close parameter explanation"
                >
                  ×
                </button>
              </div>
              <p className="source-explainer">{PARAM_DESCRIPTIONS[activeParamKey].text}</p>
            </div>
          )}

          <div className="clinic-list" role="list" aria-label="Per-clinic monthly spend">
            {clinics.slice(0, 25).map((c, idx) => {
              const delta = Number(c.monthly_savings_usd ?? 0);
              return (
                <div key={`econ-${c.id || idx}`} className="clinic-row-wrap" role="listitem">
                  <div className="clinic-row clinic-row--econ">
                    <span className="cr-rank">{String(idx + 1).padStart(2, '0')}</span>
                    <span className="cr-name">{c.name}</span>
                    <span className="cr-city">{`$${Math.round(c.dynamic_monthly_usd || 0).toLocaleString('en-US')}/mo`}</span>
                    <span className="cr-score">{`$${Math.round(c.static_monthly_usd || 0).toLocaleString('en-US')}`}</span>
                    <span
                      className="cr-gpu"
                      style={{ color: delta < 0 ? CHANNELS.weather : CHANNELS.savings }}
                    >
                      {`${delta < 0 ? '-$' : '+$'}${Math.abs(Math.round(delta)).toLocaleString('en-US')}`}
                    </span>
                  </div>
                </div>
              );
            })}
            {!clinics.length && <div className="clinic-empty">No clinics in selection.</div>}
          </div>
        </div>
      )}
    </aside>
  );
}
