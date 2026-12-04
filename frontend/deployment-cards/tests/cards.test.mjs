import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import App, { normalizeClinics, priorityTier } from '../.test/App.mjs';
import { connectStreamlit } from '../src/bridge.mjs';

test('clinic content is escaped and briefs use accessible native disclosure', () => {
  const html = renderToStaticMarkup(React.createElement(App, { clinics: [{
    id: 'sf1', name: '<script>Clinic & Co</script>', city: 'San Francisco',
    specialty: 'Dental', priority_score: 82, estimated_operatories: 12, dynamic_gpus: 8,
    action_brief: 'Plan <12> operatories & verify capacity.',
  }] }));
  assert.match(html, /&lt;script&gt;Clinic &amp; Co&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<details/);
  assert.match(html, /<summary/);
  assert.match(html, /Priority score/);
  assert.match(html, /Rank /);
  assert.match(html, /Plan &lt;12&gt; operatories &amp; verify capacity/);
});

test('empty and malformed payloads stay bounded', () => {
  assert.deepEqual(normalizeClinics(null), []);
  const clinics = normalizeClinics([null, { priority_score: Infinity, dynamic_gpus: -2 },
    { priority_score: 200 }, { name: 'fourth' }]);
  assert.equal(clinics.length, 3);
  assert.equal(clinics[1].priority, 0);
  assert.equal(clinics[1].gpus, 0);
  assert.equal(clinics[2].priority, 100);
  assert.match(renderToStaticMarkup(React.createElement(App)), /No clinics match/);
  assert.deepEqual([44.99, 45, 74.99, 75].map(priorityTier), ['Monitor', 'Review', 'Review', 'High']);
});

test('Streamlit bridge accepts parent renders and resizes without widget reruns', () => {
  const sent = [], renders = [], listeners = new Map();
  const parent = { postMessage: (data, origin) => sent.push({ data, origin }) };
  const win = { parent, addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); } };
  let height = 90.2;
  const bridge = connectStreamlit(win, args => renders.push(args), () => height);
  assert.equal(sent[0].data.type, 'streamlit:componentReady');
  assert.equal(sent[0].data.apiVersion, 1);
  const event = { source: {}, origin: 'http://localhost:8501', data: { type: 'streamlit:render', args: { clinics: [] } } };
  listeners.get('message')(event);
  assert.equal(renders.length, 0);
  listeners.get('message')({ ...event, source: parent });
  assert.deepEqual(renders, [{ clinics: [] }]);
  bridge.resize(); bridge.resize();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].data.height, 91);
  assert.equal(sent[1].origin, event.origin);
  height = 225; bridge.resize();
  assert.equal(sent[2].data.height, 225);
  height = NaN; bridge.resize();
  assert.equal(sent.length, 3);
  assert.ok(sent.every(({ data }) => data.type !== 'streamlit:setComponentValue'));
  bridge.dispose();
  assert.equal(listeners.size, 0);
});

test('production entry loads only local bundles and includes attribution', async () => {
  const html = await readFile('dist/index.html', 'utf8');
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
  assert.equal(assets.length, 2);
  for (const asset of assets) {
    assert.ok(asset.startsWith('./app-'));
    await access(`dist/${asset}`);
  }
  const license = await readFile('dist/THIRD_PARTY_NOTICES.txt', 'utf8');
  assert.match(license, /Commons Clause/);
  assert.match(license, /David/);
});
