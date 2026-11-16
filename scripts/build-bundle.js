/**
 * Offline Application & Single-File EXE Builder (scripts/build-bundle.js)
 *
 * 1. Extracts Plotly.js v3.3.1 (preserving full MIT license header) from third_party/plotly/plotly-3.3.1.min.js
 * 2. Gzip-compresses the original binary fixtures (SAMPLE_CLEAN.rec, SAMPLE_NOISY.rec, SAMPLE_FRAME1.csv) with zero byte alteration
 * 3. Bundles all modular ES sources (src/*) + CSS + HTML template into dist/Waveform_Analyzer.html
 * 4. Compiles scripts/Launcher.cs with embedded app.html.gz into Waveform_Analyzer.exe via Windows csc.exe
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

console.log('=== Waveform Analyzer — Build & Package ===');

// 1. Extract Plotly.js v3.3.1 from prototype
const protoPath = path.join(rootDir, 'prototype', 'Waveform_Viewer_v06.html');
const protoHtml = fs.readFileSync(protoPath, 'utf8');
const scriptStartMarker = '</style><script>/**';
const scriptEndMarker = 'window.Plotly = Plotly;\nreturn Plotly;\n}));</script>';

const startIdx = protoHtml.indexOf(scriptStartMarker);
const endIdx = protoHtml.indexOf(scriptEndMarker);
if (startIdx === -1 || endIdx === -1) {
  throw new Error('Could not locate Plotly.js v3.3.1 block in prototype HTML.');
}

const plotlyScriptContent = protoHtml.slice(
  startIdx + '</style><script>'.length,
  endIdx + 'window.Plotly = Plotly;\nreturn Plotly;\n}));'.length
);
console.log(`  [1/4] Extracted Plotly.js v3.3.1 (${(plotlyScriptContent.length / 1024 / 1024).toFixed(2)} MB, MIT license preserved)`);

// 2. Gzip-compress original fixtures into base64
const fixtureDefs = [
  { key: 'SAMPLE_CLEAN', file: 'SAMPLE_CLEAN.rec', kind: 'REC' },
  { key: 'SAMPLE_NOISY', file: 'SAMPLE_NOISY.rec', kind: 'REC' },
  { key: 'SAMPLE_FRAME1', file: 'SAMPLE_FRAME1.csv', kind: 'CSV' }
];

const embeddedFixtures = {};
for (const def of fixtureDefs) {
  const fullPath = path.join(rootDir, 'fixtures', def.file);
  const rawBuf = fs.readFileSync(fullPath);
  const gzBuf = zlib.gzipSync(rawBuf, { level: 9 });
  embeddedFixtures[def.key] = {
    name: def.file,
    kind: def.kind,
    originalByteLength: rawBuf.length,
    gzipBase64: gzBuf.toString('base64')
  };
  console.log(
    `  [2/4] Compressed fixture ${def.file}: ${rawBuf.length.toLocaleString()} bytes -> ${gzBuf.length.toLocaleString()} bytes gzipped`
  );
}

// 3. Bundle modular JS files in dependency order
const moduleFiles = [
  'src/io/rec-parser.js',
  'src/io/csv-parser.js',
  'src/calibration/voltage.js',
  'src/time/nominal-axis.js',
  'src/analysis/local-variation.js',
  'src/analysis/events.js',
  'src/model/recording.js',
  'src/export/measurements.js',
  'src/export/annotations.js',
  'src/ui/viewer.js'
];

let bundledJs = `(function() {\n"use strict";\n`;
for (const relPath of moduleFiles) {
  const rawJs = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
  // Strip ES module import/export keywords so all modules share the IIFE scope cleanly
  const stripped = rawJs
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+const\s+/gm, 'const ')
    .replace(/^\s*export\s+async\s+function\s+/gm, 'async function ')
    .replace(/^\s*export\s+function\s+/gm, 'function ');
  bundledJs += `\n// --- Module: ${relPath} ---\n${stripped}\n`;
}
bundledJs += `\nwindow.addEventListener('DOMContentLoaded', () => { initApp().catch(e => { console.error(e); const el = document.getElementById('err'); if (el) el.textContent = e.stack || e.message || String(e); }); });\n})();\n`;

const cssContent = fs.readFileSync(path.join(rootDir, 'src/ui/styles.css'), 'utf8');
const templateHtml = fs.readFileSync(path.join(rootDir, 'src/ui/template.html'), 'utf8');

const finalHtml = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Waveform &amp; Fault Candidate Analyzer | v1.0</title>
<style>
${cssContent}
</style>
<script>${plotlyScriptContent}</script>
<script>window.__WF_EMBEDDED_FIXTURES__ = ${JSON.stringify(embeddedFixtures)};</script>
</head>
<body>
${templateHtml}
<script>
${bundledJs}
</script>
</body>
</html>`;

const htmlOutPath = path.join(distDir, 'Waveform_Analyzer.html');
fs.writeFileSync(htmlOutPath, finalHtml, 'utf8');
console.log(`  [3/4] Built standalone offline HTML: ${htmlOutPath} (${(Buffer.byteLength(finalHtml) / 1024 / 1024).toFixed(2)} MB)`);

// 4. Compress HTML and compile single-file Windows EXE with csc.exe
const gzHtmlPath = path.join(distDir, 'app.html.gz');
const gzHtmlBuf = zlib.gzipSync(Buffer.from(finalHtml, 'utf8'), { level: 9 });
fs.writeFileSync(gzHtmlPath, gzHtmlBuf);

const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const exeDistPath = path.join(distDir, 'Waveform_Analyzer.exe');
const exeRootPath = path.join(rootDir, 'Waveform_Analyzer.exe');
const launcherCsPath = path.join(rootDir, 'scripts', 'Launcher.cs');

if (fs.existsSync(cscPath)) {
  execFileSync(
    cscPath,
    [
      '/nologo',
      '/optimize+',
      '/target:winexe',
      `/out:${exeDistPath}`,
      `/resource:${gzHtmlPath},app.html.gz`,
      '/reference:System.dll',
      '/reference:System.Windows.Forms.dll',
      launcherCsPath
    ],
    { stdio: 'inherit' }
  );
  // Remove temporary .gz resource file after embedding into .exe
  fs.unlinkSync(gzHtmlPath);
  fs.copyFileSync(exeDistPath, exeRootPath);
  const exeSizeMb = (fs.statSync(exeRootPath).size / 1024 / 1024).toFixed(2);
  console.log(`  [4/4] Compiled standalone single-file EXE: ${exeRootPath} (${exeSizeMb} MB)`);
} else {
  console.warn('  [4/4] Warning: csc.exe not found at expected path.');
}

console.log('=== Build Complete ===');
