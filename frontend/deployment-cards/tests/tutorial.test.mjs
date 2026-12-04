import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SCENES } from '../.test/Scenes.mjs';
import Tutorial from '../.test/Tutorial.mjs';
import { calculateAllocation } from '../src/tutorial/math.mjs';
import { flowFrame, stepPosition } from '../src/tutorial/flow.mjs';
import FlowVisual, { flowDescription } from '../.test/FlowVisual.mjs';

const data = JSON.parse(await readFile('../../tests/fixtures/tutorial_snapshot.json','utf8'));
const lessons = JSON.parse(await readFile('../../tutorial/lessons.json','utf8'));

test('all six editable chapters render their diagrams at start and finish', () => {
  assert.equal(lessons.length,6);
  for(const lesson of lessons) {
    const Scene=SCENES[lesson.scene || lesson.id];
    assert.ok(Scene,lesson.id);
    for(const progress of [0,.5,1]) {
      const html=renderToStaticMarkup(React.createElement(Scene,{data,progress,reduced:true}));
      assert.doesNotMatch(html,/NaN|Infinity|undefined/);
      assert.ok(html.length>100);
    }
  }
});

test('tutorial opens as one visual story with technical content collapsed', () => {
  const html=renderToStaticMarkup(React.createElement(Tutorial,{data,lessons}));
  assert.match(html,/Journey progress/);
  assert.match(html,/aria-current="step"/);
  assert.match(html,/Story timeline/);
  assert.match(html,/Play the story/);
  assert.match(html,/Explore this step/);
  assert.doesNotMatch(html,/Playback speed|Next chapter|chapter-nav|<pre|<table/);
  assert.ok(!html.includes(lessons[0].summary));
  const words=html.replace(/<[^>]*>/g,' ').split(/\s+/).filter(Boolean);
  assert.ok(words.length<90,`Default view contains ${words.length} words`);
  const empty=renderToStaticMarkup(React.createElement(Tutorial,{}));
  assert.match(empty,/Tutorial content is unavailable/);
});

test('one timeline advances through all steps and stops on the final frame', () => {
  for(let i=0;i<6;i++) {
    assert.equal(flowFrame(stepPosition(i,6),6).index,i);
    const frame=flowFrame((i+.5)/6,6);
    assert.equal(frame.index,i);
    assert.ok(Math.abs(frame.progress-.5)<1e-10);
  }
  assert.deepEqual(flowFrame(1,6),{index:5,progress:1});
  assert.deepEqual(flowFrame(-1,6),{index:0,progress:0});
  assert.deepEqual(flowFrame(NaN,6),{index:0,progress:0});
  for(const count of [1,5,7,22,30]) for(let i=0;i<count;i++) assert.equal(flowFrame(stepPosition(i,count),count).index,i);
});

test('visual journey renders all stages and crossfades with finite actual data', () => {
  for(const [i,lesson] of lessons.entries()) {
    for(const progress of [0,.03,.5,1]) {
      const html=renderToStaticMarkup(React.createElement(FlowVisual,{data,lesson,previous:lessons[i-1],progress,reduced:false,playing:true}));
      assert.doesNotMatch(html,/NaN|Infinity|undefined/);
      assert.match(html,/role="img"/);
      assert.ok(html.includes(lesson.visual_caption));
    }
  }
});

test('paused marker or scrub shows only the selected visual and announces actual results', () => {
  const lesson=lessons[5];
  const html=renderToStaticMarkup(React.createElement(FlowVisual,{data,lesson,previous:lessons[4],progress:0,reduced:false,playing:false}));
  assert.doesNotMatch(html,/72-hour demand/);
  assert.match(html,/planned GPUs/);
  const a=calculateAllocation(data.example,data.constants);
  const description=flowDescription(data,lesson);
  assert.ok(description.includes(`${a.dynamic} planned GPUs`));
  assert.ok(description.includes('estimated operatories'));
});

test('interactive capacity formula matches Python for six boundary scenarios', async () => {
  const cases=JSON.parse(await readFile('../../tests/fixtures/tutorial_allocations.json','utf8'));
  for(const sample of cases) {
    const actual=calculateAllocation(sample.example,data.constants);
    for(const [key,value] of Object.entries(sample.expected)) {
      assert.ok(Math.abs(actual[key]-value)<1e-8,`${sample.name}: ${key} = ${actual[key]} vs ${value}`);
    }
  }
});

test('source names and editable content cannot inject HTML', () => {
  const changed={...data,context:{...data.context,metro:'<script>alert(1)</script>'}};
  const html=renderToStaticMarkup(React.createElement(Tutorial,{data:changed,lessons}));
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<script>/);
});

test('worked allocation explains zero weights, clipping, and numerical precision', () => {
  const Scene=SCENES.allocation;
  const zero={...data,example:{...data.example,w1:0,w2:0,w3:0}};
  const zeroHtml=renderToStaticMarkup(React.createElement(Scene,{data:zero,progress:1,reduced:true}));
  assert.match(zeroHtml,/no division is performed/);
  assert.doesNotMatch(zeroHtml,/0 \/ 0/);
  const boundary={...data,example:{...data.example,operatories:8,surge:1.25002,alpha:1,gamma:1}};
  assert.equal(calculateAllocation(boundary.example,data.constants).dynamic,7);
  const html=renderToStaticMarkup(React.createElement(Scene,{data:boundary,progress:1,reduced:true}));
  assert.match(html,/full precision/);
  assert.match(html,/1\.25002/);
  assert.match(html,/Priority = clip/);
});
