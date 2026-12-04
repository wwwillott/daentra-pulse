import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PulseCursor from '../.test/PulseCursor.mjs';
import TargetCursor from '../.test/vendor/TargetCursor.mjs';

test('cursor components render safely before pointer capability and DOM are available', () => {
  assert.equal(renderToStaticMarkup(React.createElement(PulseCursor)), '');
  assert.equal(renderToStaticMarkup(React.createElement(TargetCursor)), '');
});
