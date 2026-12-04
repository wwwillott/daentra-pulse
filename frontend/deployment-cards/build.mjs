import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
const output = await build({
  entryPoints: ['src/main.jsx'],
  outdir: 'dist',
  entryNames: 'app-[hash]',
  assetNames: 'fonts/[name]-[hash]',
  bundle: true,
  minify: true,
  metafile: true,
  target: ['es2022'],
  jsx: 'automatic',
  loader: { '.woff2': 'file' },
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'eof',
});
const js = Object.keys(output.metafile.outputs).find(path => path.endsWith('.js'));
const css = Object.keys(output.metafile.outputs).find(path => path.endsWith('.css'));
await copyFile('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', 'dist/maplibre-gl-worker.js');
await writeFile(
  'dist/index.html',
  `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Daentra Pulse</title><link rel="stylesheet" href="./${basename(css)}"></head><body><div id="root"></div><noscript>Enable JavaScript to inspect the Daentra Pulse neural oscilloscope.</noscript><script src="./${basename(js)}"></script></body></html>`
);
const notices = await Promise.all(
  [
    'REACT_BITS_LICENSE.md',
    'node_modules/react/LICENSE',
    'node_modules/react-dom/LICENSE',
    'node_modules/scheduler/LICENSE',
    'node_modules/motion/LICENSE.md',
    'node_modules/ogl/package.json',
    'node_modules/maplibre-gl/LICENSE.txt',
    'node_modules/@deck.gl/core/LICENSE',
  ].map(async path => `${path}\n\n${await readFile(path, 'utf8')}`)
);
await writeFile('dist/THIRD_PARTY_NOTICES.txt', notices.join('\n\n-----\n\n'));
console.log(`Built local React component: ${resolve(js)}`);
