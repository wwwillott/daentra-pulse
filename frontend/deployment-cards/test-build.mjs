import { build } from 'esbuild';
await build({ entryPoints: ['src/App.jsx'], outfile: '.test/App.mjs', bundle: true,
  platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', loader: { '.css': 'empty' } });
await build({ entryPoints: ['src/tutorial/Tutorial.jsx', 'src/tutorial/Scenes.jsx', 'src/tutorial/FlowVisual.jsx'], outdir: '.test', outExtension: {'.js':'.mjs'}, bundle: true,
  platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', loader: { '.css': 'empty' } });
await build({ entryPoints: ['src/PulseCursor.jsx', 'src/vendor/TargetCursor.jsx'], outdir: '.test', outbase: 'src', outExtension: {'.js':'.mjs'}, bundle: true,
  platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', loader: { '.css': 'empty' } });
