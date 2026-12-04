import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import OscilloscopeApp from '../.test/scope/OscilloscopeApp.mjs';
import StageDrawer, {
  FEATURE_DESCRIPTIONS,
  PARAM_DESCRIPTIONS,
  SCENARIO_DESCRIPTIONS,
  SOURCE_DESCRIPTIONS,
  STAGE_DESCRIPTIONS,
} from '../.test/scope/StageDrawer.mjs';
import { allocateClient, filterClinicsBySpecialty } from '../src/scope/allocateClient.mjs';
import { EDGES, getHighlightedSet, NODE_MAP, NODES } from '../src/scope/topology.mjs';
import { GUIDE_STEPS } from '../src/scope/guideSteps.mjs';

function makePayload(overrides = {}) {
  const dates = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 10).padStart(2, '0')}`);
  const scenario = {
    surge_multiplier: 1.42,
    attention_weights: Array.from({ length: 14 }, () => 1 / 14),
    input_importance: Array.from({ length: 10 }, (_, i) => (i + 1) / 55),
    hidden_activations: Array.from({ length: 32 }, (_, i) => (i % 2 ? 0.25 : -0.18)),
    hidden_groups: Array.from({ length: 8 }, (_, i) => (i % 2 ? 0.2 : -0.15)),
    dates,
    latest_features: Array.from({ length: 10 }, (_, i) => i * 0.12),
    tensor_scaled: Array.from({ length: 14 }, () => Array.from({ length: 10 }, () => 0.35)),
    signals: {
      dates,
      dental_interest: dates.map((_, i) => 50 + i),
      medical_interest: dates.map((_, i) => 48 + i * 0.5),
      raw_interest: dates.map((_, i) => 49 + i * 0.75),
      fft_expected_baseline: dates.map(() => 48),
      fft_residual: dates.map((_, i) => i * 0.75),
      weather_shock_index: dates.map((_, i) => (i > 10 ? 0.4 : 0.0)),
      dow_sin: dates.map((_, i) => Math.sin((2 * Math.PI * i) / 7)),
      dow_cos: dates.map((_, i) => Math.cos((2 * Math.PI * i) / 7)),
      is_q4_deductible_rush: dates.map(() => 1.0),
    },
    fft_spectrum: [{ period_days: 7.0, power: 12.5 }],
  };
  return {
    meta: {
      metro: 'SF',
      metro_name: 'San Francisco Bay Area, CA',
      metros: { SF: 'San Francisco Bay Area, CA', SLC: 'Salt Lake City & Provo, UT' },
      center: { lat: 37.7749, lon: -122.4194, zoom: 10.5 },
      offline: false,
      clinic_source: 'npi_registry',
      trends_source: 'google_trends_csv',
      weather_source: 'nws_cached',
      constants: { gpu_per_operatory: 0.5, rate: 1.15, static_multiplier: 1.85, hours: 730 },
      ...overrides.meta,
    },
    clinics: overrides.clinics ?? [
      { id: 'c1', name: 'Bay Dental & Co', city: 'San Francisco', zip: '94102', specialty: 'Dental', estimated_operatories: 8, shortage_index: 0.65, lat: 37.78, lon: -122.41 },
      { id: 'c2', name: '<script>Urgent</script>', city: 'Oakland', zip: '94607', specialty: 'Urgent Care / Medical', estimated_operatories: 12, shortage_index: 0.85, lat: 37.80, lon: -122.27 },
    ],
    scenarios: { baseline: scenario, inversion: scenario, q4: scenario, storm: scenario },
  };
}

test('hovering a source or feature isolates its causal threads and dims unrelated nodes', () => {
  assert.equal(getHighlightedSet(null), null);

  const npiSet = getHighlightedSet('src-npi');
  assert.ok(npiSet.nodes.has('src-npi'));
  assert.ok(npiSet.nodes.has('gpu'));
  assert.ok(npiSet.edges.has('e:src-npi->gpu'));
  assert.equal(npiSet.nodes.has('feat-0'), false);
  assert.equal(npiSet.nodes.has('attn'), false);

  const weatherSet = getHighlightedSet('src-weather');
  assert.ok(weatherSet.nodes.has('src-weather'));
  assert.ok(weatherSet.nodes.has('feat-9'));
  assert.ok(weatherSet.nodes.has('attn'));
  assert.ok(weatherSet.nodes.has('surge'));
  assert.ok(weatherSet.nodes.has('gpu'));
  assert.equal(weatherSet.nodes.has('src-trends'), false);
  assert.equal(weatherSet.nodes.has('feat-0'), false);
  assert.ok(weatherSet.edges.size < EDGES.length);
  assert.ok(weatherSet.nodes.size < NODES.length);

  const edgeSet = getHighlightedSet('e:src-weather->feat-9');
  assert.ok(edgeSet.edges.has('e:src-weather->feat-9'));
  assert.ok(edgeSet.nodes.has('surge'));
  assert.equal(edgeSet.nodes.has('feat-0'), false);
});

test('client allocator matches Python tutorial allocation fixtures across boundary cases', async () => {
  const cases = JSON.parse(await readFile('../../tests/fixtures/tutorial_allocations.json', 'utf8'));
  const constants = { gpu_per_operatory: 0.5, rate: 1.15, static_multiplier: 1.85, hours: 730 };
  for (const sample of cases) {
    const { example, expected } = sample;
    const single = [{ estimated_operatories: example.operatories, shortage_index: example.shortage }];
    const withRef = [
      ...single,
      { estimated_operatories: example.max_operatories, shortage_index: 0.0 },
    ];
    const ranked = allocateClient(withRef, example.surge, example, constants).clinics;
    const row = ranked.find(
      c => c.shortage_index === example.shortage && c.estimated_operatories === example.operatories
    );
    const singleAlloc = allocateClient(single, example.surge, example, constants);
    assert.ok(Math.abs(row.priority_score - expected.score) < 1e-8, `${sample.name}: score`);
    assert.equal(singleAlloc.metrics.dynamic_gpus_allocated, expected.dynamic, `${sample.name}: dynamic`);
    assert.equal(singleAlloc.metrics.static_gpus_required, expected.static, `${sample.name}: static`);
    assert.ok(Math.abs(singleAlloc.metrics.monthly_cost_savings_usd - expected.savings) < 1e-6, `${sample.name}: savings`);
    assert.ok(Math.abs(singleAlloc.metrics.sla_headroom_pct - expected.headroom) < 1e-6, `${sample.name}: headroom`);
  }
});

test('specialty filter handles both canonical and legacy taxonomy labels', () => {
  const rows = [
    { name: 'A', specialty: 'Dental' },
    { name: 'B', specialty: 'General Dentistry' },
    { name: 'C', specialty: 'Urgent Care / Medical' },
    { name: 'D', specialty: 'primary care' },
  ];
  assert.equal(filterClinicsBySpecialty(rows, 'All').length, 4);
  assert.equal(filterClinicsBySpecialty(rows, 'Dental').length, 2);
  assert.equal(filterClinicsBySpecialty(rows, 'Urgent Care / Medical').length, 2);
});

test('oscilloscope main overview renders minimal text, escapes data, and has no NaN/Infinity', () => {
  const payload = makePayload();
  const html = renderToStaticMarkup(React.createElement(OscilloscopeApp, { payload }));
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /DAENTRA/);
  assert.match(html, /TRENDS/);
  assert.match(html, /NPI CAM/);
  assert.match(html, /72H/);
  assert.match(html, /GPU PLAN/);
  const plainText = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const wordCount = plainText.split(' ').filter(Boolean).length;
  assert.ok(wordCount < 110, `Expected minimal text on overview, got ${wordCount} words`);

  const emptyHtml = renderToStaticMarkup(React.createElement(OscilloscopeApp, { payload: makePayload({ clinics: [] }) }));
  assert.doesNotMatch(emptyHtml, /NaN|Infinity|undefined/);
});

test('source drawer displays a text explanation for each data source', () => {
  const payload = makePayload();
  const scenarioData = payload.scenarios.baseline;
  const allocation = allocateClient(payload.clinics, scenarioData.surge_multiplier, {}, payload.meta.constants);
  for (const tab of ['trends', 'calendar', 'weather', 'npi']) {
    const html = renderToStaticMarkup(
      React.createElement(StageDrawer, {
        activeStage: 'sources',
        activeSourceTab: tab,
        onSelectSource: () => {},
        scenario: 'baseline',
        onSelectScenario: () => {},
        payload,
        scenarioData,
        allocation,
        params: { w1: 1, w2: 1, w3: 1, alpha: 1, gamma: 1 },
        onChangeParam: () => {},
        onHover: () => {},
        onRequestBackend: () => {},
        onClose: () => {},
      })
    );
    assert.ok(html.includes(SOURCE_DESCRIPTIONS[tab]), `Expected description for ${tab}`);
  }
});

test('board headers are clickable and drawer explains every stage and all 10 features', () => {
  const payload = makePayload();
  const overviewHtml = renderToStaticMarkup(React.createElement(OscilloscopeApp, { payload }));
  assert.doesNotMatch(overviewHtml, /aria-label="Scenario"/);
  for (const label of ['INPUTS', 'FEATURES · 10', 'GRU · ATTENTION', '72H SURGE', 'GPU BUS']) {
    assert.match(overviewHtml, new RegExp(`aria-label="Explain ${label} stage"`));
  }

  const scenarioData = payload.scenarios.baseline;
  const allocation = allocateClient(payload.clinics, scenarioData.surge_multiplier, {}, payload.meta.constants);
  for (const stage of ['sources', 'features', 'neural', 'surge', 'gpu']) {
    const html = renderToStaticMarkup(
      React.createElement(StageDrawer, {
        activeStage: stage,
        activeSourceTab: 'trends',
        onSelectSource: () => {},
        scenario: 'baseline',
        onSelectScenario: () => {},
        payload,
        scenarioData,
        allocation,
        params: { w1: 1, w2: 1, w3: 1, alpha: 1, gamma: 1 },
        onChangeParam: () => {},
        onHover: () => {},
        onRequestBackend: () => {},
        onClose: () => {},
      })
    );
    assert.ok(html.includes(STAGE_DESCRIPTIONS[stage]), `Expected stage description for ${stage}`);
  }

  for (let i = 0; i < 10; i += 1) {
    const fid = `feat-${i}`;
    const html = renderToStaticMarkup(
      React.createElement(StageDrawer, {
        activeStage: 'features',
        activeSourceTab: 'trends',
        onSelectSource: () => {},
        activeFeatureId: fid,
        onSelectFeature: () => {},
        scenario: 'baseline',
        onSelectScenario: () => {},
        payload,
        scenarioData,
        allocation,
        params: { w1: 1, w2: 1, w3: 1, alpha: 1, gamma: 1 },
        onChangeParam: () => {},
        onHover: () => {},
        onRequestBackend: () => {},
        onClose: () => {},
      })
    );
    assert.ok(html.includes(FEATURE_DESCRIPTIONS[fid].text), `Expected feature description for ${fid}`);
  }

  for (const sc of ['baseline', 'inversion', 'q4', 'storm']) {
    const html = renderToStaticMarkup(
      React.createElement(StageDrawer, {
        activeStage: 'surge',
        activeSourceTab: 'trends',
        onSelectSource: () => {},
        scenario: sc,
        onSelectScenario: () => {},
        payload,
        scenarioData,
        allocation,
        params: { w1: 1, w2: 1, w3: 1, alpha: 1, gamma: 1 },
        onChangeParam: () => {},
        onHover: () => {},
        onRequestBackend: () => {},
        onClose: () => {},
      })
    );
    assert.ok(html.includes(SCENARIO_DESCRIPTIONS[sc].text), `Expected scenario description for ${sc}`);
  }
});

test('guided how-to-read walkthrough renders every stage cleanly with spotlight focus', () => {
  const payload = makePayload();
  const overviewHtml = renderToStaticMarkup(React.createElement(OscilloscopeApp, { payload }));
  assert.match(overviewHtml, /HOW TO READ/);

  const scenarioData = payload.scenarios.baseline;
  const allocation = allocateClient(payload.clinics, scenarioData.surge_multiplier, {}, payload.meta.constants);
  const surgeDrawerHtml = renderToStaticMarkup(
    React.createElement(StageDrawer, {
      activeStage: 'surge',
      activeSourceTab: 'trends',
      onSelectSource: () => {},
      onStartGuide: () => {},
      scenario: 'baseline',
      onSelectScenario: () => {},
      payload,
      scenarioData,
      allocation,
      params: { w1: 1, w2: 1, w3: 1, alpha: 1, gamma: 1 },
      onChangeParam: () => {},
      onHover: () => {},
      onRequestBackend: () => {},
      onClose: () => {},
    })
  );
  assert.match(surgeDrawerHtml, /HOW TO READ THESE PERCENTAGES/);

  assert.equal(GUIDE_STEPS.length, 6);
  for (const [idx, step] of GUIDE_STEPS.entries()) {
    assert.ok(NODE_MAP[step.highlightId], `Valid highlight node ${step.highlightId}`);
    const html = renderToStaticMarkup(
      React.createElement(OscilloscopeApp, { payload, initialGuideStep: idx })
    );
    assert.match(html, /data-guide-active="true"/);
    assert.match(html, new RegExp(`data-guide-focus="${step.focusTarget}"`));
    assert.match(html, /data-guide-state="focus"/);
    assert.match(html, /data-guide-state="dim"/);
    assert.ok(html.includes(step.title), `Title missing for step ${idx}`);
    assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  }
});

test('savings 6th stage connects only to gpu bus, explains dollars, and all 5 gpu sliders have descriptions', () => {
  const savingsEdges = EDGES.filter(e => e.from === 'savings' || e.to === 'savings');
  assert.equal(savingsEdges.length, 1);
  assert.equal(savingsEdges[0].from, 'gpu');
  assert.equal(savingsEdges[0].to, 'savings');

  assert.deepEqual(Object.keys(PARAM_DESCRIPTIONS).sort(), ['alpha', 'gamma', 'w1', 'w2', 'w3']);

  const payload = makePayload();
  const scenarioData = payload.scenarios.baseline;
  const allocation = allocateClient(payload.clinics, scenarioData.surge_multiplier, {}, payload.meta.constants);
  const savingsHtml = renderToStaticMarkup(
    React.createElement(StageDrawer, {
      activeStage: 'savings',
      activeSourceTab: 'trends',
      onSelectSource: () => {},
      scenario: 'baseline',
      onSelectScenario: () => {},
      payload,
      scenarioData,
      allocation,
      params: { w1: 1, w2: 1, w3: 1, alpha: 1, gamma: 1 },
      onChangeParam: () => {},
      onHover: () => {},
      onRequestBackend: () => {},
      onClose: () => {},
    })
  );
  assert.ok(savingsHtml.includes(STAGE_DESCRIPTIONS.savings));
  assert.match(savingsHtml, /PULSE \/MO/);
  assert.match(savingsHtml, /STATIC \/MO/);
  assert.match(savingsHtml, /12-MO DELTA/);
  assert.doesNotMatch(savingsHtml, /NaN|Infinity|undefined/);
});

test('crystalized 3D globe renders only on gpu tab and opens deck.gl clinic map view', () => {
  const payload = makePayload();
  const overviewHtml = renderToStaticMarkup(React.createElement(OscilloscopeApp, { payload }));
  assert.doesNotMatch(overviewHtml, /wire-globe-btn/);
  assert.match(overviewHtml, /ghost-fibers-container/);
  assert.match(overviewHtml, /SAVINGS · \$/);
  assert.match(overviewHtml, /SAVINGS \/ MO/);
  assert.match(overviewHtml, /class="seg-btn is-active">MED</);

  const savingsHtml = renderToStaticMarkup(
    React.createElement(OscilloscopeApp, { payload, initialStage: 'savings' })
  );
  assert.doesNotMatch(savingsHtml, /wire-globe-btn/);

  const gpuHtml = renderToStaticMarkup(
    React.createElement(OscilloscopeApp, { payload, initialStage: 'gpu' })
  );
  assert.match(gpuHtml, /wire-globe-btn/);
  assert.match(gpuHtml, /crystalized-ball/);
  assert.match(gpuHtml, /wire-globe-latlon/);

  const mapHtml = renderToStaticMarkup(
    React.createElement(OscilloscopeApp, { payload, initialMapOpen: true })
  );
  assert.match(mapHtml, /scope-map-view/);
  assert.match(mapHtml, /map-deck-canvas/);
  assert.match(mapHtml, /1 FACILITIES/);
  assert.match(mapHtml, /&lt;script&gt;Urgent&lt;\/script&gt;/);
  assert.doesNotMatch(mapHtml, /<script>/);
  assert.doesNotMatch(mapHtml, /NaN|Infinity|undefined/);
});
