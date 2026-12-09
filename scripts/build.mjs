import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(resolve(root, 'client/public'), dist, { recursive: true });
const common = {
  bundle: true, minify: true, format: 'esm', target: 'es2020', jsx: 'automatic', absWorkingDir: root,
  define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'info', preserveSymlinks: false,
};
await esbuild.build({ ...common, entryPoints: { app: 'client/src/main.tsx' }, outdir: dist });
await esbuild.build({ ...common, entryPoints: { admin: 'admin/src/main.tsx' }, outdir: dist });
await esbuild.build({ ...common, entryPoints: { app: 'client/src/styles/app.css' }, outdir: dist, external: ['/fonts/*'] });
await esbuild.build({ ...common, entryPoints: { admin: 'admin/src/admin.css' }, outdir: dist, external: ['/fonts/*'] });
await writeFile(resolve(dist, 'admin.html'), `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>CAST OUTFIT — админка</title><link rel="stylesheet" href="/admin.css"></head>
<body><div id="root"></div><script type="module" src="/admin.js"></script></body></html>`);
