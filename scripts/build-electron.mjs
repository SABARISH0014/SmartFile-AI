import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';

const outDir = path.resolve('dist-electron');
fs.mkdirSync(outDir, { recursive: true });

// Bundle Electron main process (ESM)
await build({
  entryPoints: ['electron/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile: path.join(outDir, 'main.mjs'),
  external: [
    'electron',
    'electron-updater',
    'node:sqlite',
    'chokidar',
    'mammoth',
    'pdf-parse',
    'mime-types',
    '@google/genai',
  ],
  sourcemap: true,
});

// Bundle Electron preload script (CommonJS required by sandboxed preload)
await build({
  entryPoints: ['electron/preload.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(outDir, 'preload.cjs'),
  external: ['electron'],
  sourcemap: true,
});

console.log('Electron main and preload bundles built in dist-electron/');
