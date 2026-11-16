/**
 * Offline Application & WebView2 Desktop Package Builder (scripts/build-bundle.js)
 *
 * Modes:
 *   Default (`node scripts/build-bundle.js`):
 *     - Builds standalone HTML (with demo fixtures) -> dist/Waveform_Analyzer.html
 *     - Builds single-file WinForms + WebView2 desktop EXE -> dist/desktop/Waveform_Analyzer.exe
 *   Production (`node scripts/build-bundle.js --no-fixtures` or `--prod`):
 *     - Builds standalone HTML WITHOUT demo fixtures -> dist/prod/Waveform_Analyzer.html
 *     - Builds single-file WinForms + WebView2 desktop EXE WITHOUT demo fixtures -> dist/desktop-prod/Waveform_Analyzer.exe
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildEmbeddedManualPayload, renderOscilloscopeGuideMarkdown } from '../docs/manual/compiler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const noFixtures = args.includes('--no-fixtures') || args.includes('--prod');

const distDir = path.join(rootDir, 'dist');
const htmlOutDir = noFixtures ? path.join(distDir, 'prod') : distDir;
const desktopOutDir = noFixtures ? path.join(distDir, 'desktop-prod') : path.join(distDir, 'desktop');

fs.mkdirSync(htmlOutDir, { recursive: true });
fs.mkdirSync(desktopOutDir, { recursive: true });

// Remove legacy root & dist-root EXEs / temp build artifacts from older architectures
for (const staleExe of [
  path.join(rootDir, 'Waveform_Analyzer.exe'),
  path.join(distDir, 'Waveform_Analyzer.exe')
]) {
  if (fs.existsSync(staleExe)) fs.unlinkSync(staleExe);
}
if (fs.existsSync(distDir)) {
  for (const entry of fs.readdirSync(distDir)) {
    if (/\.(exe|pdb)$/i.test(entry)) {
      const p = path.join(distDir, entry);
      if (fs.statSync(p).isFile()) fs.unlinkSync(p);
    }
  }
}

console.log(`=== Waveform Analyzer — Build (${noFixtures ? 'PRODUCTION / NO FIXTURES' : 'FULL / WITH DEMO FIXTURES'}) ===`);

// 1. Extract Plotly.js v3.3.1 (MIT license preserved)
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

// 2. Embed fixtures only when not building --no-fixtures production bundle
let embeddedFixtures = {};
if (!noFixtures) {
  const fixtureDefs = [
    { key: 'SAMPLE_CLEAN', file: 'SAMPLE_CLEAN.rec', kind: 'REC' },
    { key: 'SAMPLE_NOISY', file: 'SAMPLE_NOISY.rec', kind: 'REC' },
    { key: 'SAMPLE_FRAME1', file: 'SAMPLE_FRAME1.csv', kind: 'CSV' }
  ];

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
      `  [2/4] Embedded fixture ${def.file}: ${rawBuf.length.toLocaleString()} bytes -> ${gzBuf.length.toLocaleString()} bytes gzipped`
    );
  }
} else {
  console.log('  [2/4] Production mode (--no-fixtures): zero demo fixture data embedded');
}

// 3. Bundle modular ES sources & embedded bilingual manual into standalone offline HTML
const manualPayload = buildEmbeddedManualPayload();
fs.writeFileSync(path.join(rootDir, 'docs', 'OSCILLOSCOPE_TEST_GUIDE_TR.md'), renderOscilloscopeGuideMarkdown('tr'), 'utf8');
fs.writeFileSync(path.join(rootDir, 'docs', 'OSCILLOSCOPE_TEST_GUIDE_EN.md'), renderOscilloscopeGuideMarkdown('en'), 'utf8');

const moduleFiles = [
  'src/i18n/translations.js',
  'src/io/rec-parser.js',
  'src/io/csv-parser.js',
  'src/calibration/voltage.js',
  'src/time/nominal-axis.js',
  'src/analysis/local-variation.js',
  'src/model/profiles.js',
  'src/analysis/position.js',
  'src/analysis/events.js',
  'src/model/recording.js',
  'src/export/measurements.js',
  'src/export/annotations.js',
  'src/export/pdf-writer.js',
  'src/export/evidence-export.js',
  'src/ui/manual-viewer.js',
  'src/ui/viewer.js'
];

let bundledJs = `(function() {\n"use strict";\n`;
for (const relPath of moduleFiles) {
  const rawJs = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
  const stripped = rawJs
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '')
    .replace(/^\s*export\s+const\s+/gm, 'const ')
    .replace(/^\s*export\s+async\s+function\s+/gm, 'async function ')
    .replace(/^\s*export\s+function\s+/gm, 'function ');
  bundledJs += `\n// --- Module: ${relPath} ---\n${stripped}\n`;
}
bundledJs += `\nwindow.addEventListener('DOMContentLoaded', () => { initApp().catch(e => { console.error(e); const el = document.getElementById('err'); if (el) el.textContent = e.stack || e.message || String(e); }); });\n})();\n`;

const cssContent = fs.readFileSync(path.join(rootDir, 'src/ui/styles.css'), 'utf8');
let templateHtml = fs.readFileSync(path.join(rootDir, 'src/ui/template.html'), 'utf8');
if (noFixtures) {
  templateHtml = templateHtml.replace(
    /<select id="demo"[\s\S]*?<\/select>/,
    '<select id="demo" title="Örnek kayıt yok">\n          <option value="" data-i18n="demoWorkOpt">— Çalışma Dosyası —</option>\n        </select>'
  );
}

const finalHtml = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Waveform Analyzer | v2.1.0</title>
<style>
${cssContent}
</style>
<script>${plotlyScriptContent}</script>
<script>window.__WF_EMBEDDED_FIXTURES__ = ${JSON.stringify(embeddedFixtures)};</script>
<script>window.__WF_EMBEDDED_MANUAL__ = ${JSON.stringify(manualPayload).replace(/</g, '\\u003c')};</script>
</head>
<body>
${templateHtml}
<script>
${bundledJs}
</script>
</body>
</html>`;

const htmlOutPath = path.join(htmlOutDir, 'Waveform_Analyzer.html');
fs.writeFileSync(htmlOutPath, finalHtml, 'utf8');
console.log(`  [3/4] Built standalone offline HTML: ${htmlOutPath} (${(Buffer.byteLength(finalHtml) / 1024 / 1024).toFixed(2)} MB)`);

// 4. Compile self-contained single-file WinForms + WebView2 desktop EXE
//    Managed WebView2 assemblies load from RAM (AssemblyResolve); native WebView2Loader.dll verifies SHA-256 into LocalAppData.
const wvPkgDir = path.join(rootDir, 'vendor', 'webview2', 'pkg');
const wvCoreDll = path.join(wvPkgDir, 'lib', 'net462', 'Microsoft.Web.WebView2.Core.dll');
const wvWinFormsDll = path.join(wvPkgDir, 'lib', 'net462', 'Microsoft.Web.WebView2.WinForms.dll');
const wvNativeLoader = path.join(wvPkgDir, 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll');
const wvLicenseFile = path.join(wvPkgDir, 'LICENSE.txt');

if (!fs.existsSync(wvCoreDll) || !fs.existsSync(wvWinFormsDll) || !fs.existsSync(wvNativeLoader)) {
  throw new Error(
    `Missing Microsoft.Web.WebView2 SDK files in ${wvPkgDir}. ` +
    'Download Microsoft.Web.WebView2 (net462 + win-x64 native WebView2Loader.dll) into vendor/webview2/pkg.'
  );
}

// Clean any legacy side-by-side DLLs from output folder so single-file EXE purity is guaranteed
for (const oldDll of ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll']) {
  const stalePath = path.join(desktopOutDir, oldDll);
  if (fs.existsSync(stalePath)) fs.unlinkSync(stalePath);
}

const tempGzResources = [
  { outPath: path.join(desktopOutDir, 'app.html.gz'), resName: 'app.html.gz', buf: Buffer.from(finalHtml, 'utf8') },
  { outPath: path.join(desktopOutDir, 'webview2.core.dll.gz'), resName: 'webview2.core.dll.gz', buf: fs.readFileSync(wvCoreDll) },
  { outPath: path.join(desktopOutDir, 'webview2.winforms.dll.gz'), resName: 'webview2.winforms.dll.gz', buf: fs.readFileSync(wvWinFormsDll) },
  { outPath: path.join(desktopOutDir, 'webview2loader.dll.gz'), resName: 'webview2loader.dll.gz', buf: fs.readFileSync(wvNativeLoader) }
];

for (const item of tempGzResources) {
  fs.writeFileSync(item.outPath, zlib.gzipSync(item.buf, { level: 9 }));
}

const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const exeOutPath = path.join(desktopOutDir, 'Waveform_Analyzer.exe');
const launcherCsPath = path.join(rootDir, 'scripts', 'Launcher.cs');

if (!fs.existsSync(cscPath)) {
  throw new Error(`csc.exe not found at ${cscPath}`);
}

try {
  execFileSync(
    cscPath,
    [
      '/nologo',
      '/optimize+',
      '/platform:x64',
      '/target:winexe',
      `/out:${exeOutPath}`,
      ...tempGzResources.map(item => `/resource:${item.outPath},${item.resName}`),
      `/reference:${wvCoreDll}`,
      `/reference:${wvWinFormsDll}`,
      '/reference:System.dll',
      '/reference:System.Drawing.dll',
      '/reference:System.Windows.Forms.dll',
      '/reference:System.Web.Extensions.dll',
      launcherCsPath
    ],
    { stdio: 'inherit' }
  );
} finally {
  for (const item of tempGzResources) {
    if (fs.existsSync(item.outPath)) fs.unlinkSync(item.outPath);
  }
}

const wvLicenseText = fs.existsSync(wvLicenseFile) ? fs.readFileSync(wvLicenseFile, 'utf8') : '';
fs.writeFileSync(
  path.join(desktopOutDir, 'THIRD_PARTY_LICENSES.txt'),
  `Waveform Analyzer — Third-Party Licenses\r\n` +
  `==============================================\r\n\r\n` +
  `1. Plotly.js v3.3.1 (MIT License) — embedded inside application bundle\r\n\r\n` +
  `2. Microsoft.Web.WebView2 (1.0.3856.49)\r\n${wvLicenseText}\r\n`,
  'utf8'
);

const exeSizeMb = (fs.statSync(exeOutPath).size / 1024 / 1024).toFixed(2);
console.log(`  [4/4] Built single-file WinForms + WebView2 EXE: ${exeOutPath} (${exeSizeMb} MB, all dependencies embedded)`);
console.log('=== Build Complete ===');
