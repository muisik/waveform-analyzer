# Waveform Analyzer

Zero-dependency, 100% offline dual-channel oscilloscope waveform viewer, adaptive stability analyzer, and technical PDF report generator for Windows desktop (`.exe`) and standalone HTML.

## Key Features

- **100% Offline Single-File Distribution:**
  - Single-file Windows x64 WinForms + WebView2 desktop executable (`Waveform_Analyzer.exe`, ~1.9 MB) serving embedded HTML purely from RAM via `WebResourceRequested` with **zero local HTTP/TCP server** and **zero external network requests**.
  - Standalone offline HTML bundle (`Waveform_Analyzer.html`) with bundled MIT Plotly.js v3.3.1.
  - Fixture-free production builds (`--no-fixtures`) embed zero sample data.
- **Exact Oscilloscope Intake & Raw Preservation:**
  - Parses UNI-T `.REC` binary multi-frame recordings (preserving raw uint8 ADC codes, uint64 timestamps, per-frame scale/offset, and `validFrameCount` truncation) and `.CSV` physical-unit files.
  - Never modifies source files, never fabricates ADC codes for CSVs, and never interpolates across frame boundaries.
- **Adaptive Multi-Scale Analysis & Universal Channel Roles:**
  - Supports **Auto Suggest**, **DC / Noise Monitor** (`Sabit / Gürültü Kanalı`), **Position / Motion Output** (`Konum / Hareket Çıkışı`), and **Generic Signal** (`Genel Sinyal`).
  - Independent per-channel CH1/CH2 auto baselines, strictly monotonic explicit `CH1 Tol / CH2 Tol (mV)` thresholds, intra-frame event clustering, and pure-math Layer B healthy reference comparison across 4 collapsible stroke brackets persisted locally in JSON.
  - Non-verdict engineering policy: software never issues automated pass/fail decisions, never converts DC / Noise Monitor voltage to `mm`, and leaves unmeasured stroke spans gray.
- **Configurable Brand & Selectable Vector A4 PDF Reports:**
  - **Settings → 3. Brand & Report Header:** Configure optional Company Name, frameless PNG/SVG logo (with height slider, companion name option for square/round logos, and optional light backing), and custom Header & Report banner color.
  - **Auto-Fill Report Builder:** Automatically populates prioritized findings, reference deviations, and manual marks for review/editing, then generates continuous-flow **selectable/copyable UTF-8 vector A4 PDFs** natively via WebView2 `PrintToPdfAsync` (desktop EXE) or `window.print()` (browser).
- **Full Bilingual TR / EN Support:** Topbar Globe+Flag switcher updates all tabs, axes, findings, reports, and the integrated offline User Manual (`docs/manual/`) live without resetting viewport zoom.

## Quick Start & Build

### Prerequisites

- **Node.js 20+** and **Python 3.10+** (for verification and tests)
- **Windows x64** with built-in `.NET Framework 4.x` (`csc.exe`) and `Microsoft.Web.WebView2` `1.0.3856.49` NuGet package unpacked under `vendor/webview2/pkg/` (for desktop EXE compilation; handled automatically in GitHub Actions)

### Commands

```bash
# Canonical verification (30 unit/regression/3.2M benchmark suites + fixture parity + strict ContextRail)
node scripts/verify.mjs

# Build full offline HTML & single-file desktop EXE (with synthetic sample fixtures)
node scripts/build-bundle.js

# Build fixture-free production HTML & single-file desktop EXE
node scripts/build-bundle.js --no-fixtures

# Browser E2E & selectable vector PDF smoke tests (Windows Edge + Selenium)
python tests/smoke-test.py

# Isolated single-file WebView2 EXE verification (0 TCP ports, PrintToPdfAsync, clean shutdown)
python tests/verify-desktop.py
```

## CI & Releases

GitHub Actions (`.github/workflows/ci.yml`) validates all unit tests, synthetic fixture hashes/parity, and ContextRail project memory on Linux (`ubuntu-latest`), then builds and verifies the fixture-free production single-file Windows EXE (`--no-fixtures`) on `windows-latest`. Pushing a `v*` tag automatically publishes a GitHub Release with `Waveform_Analyzer_<tag>_win-x64.exe`, `THIRD_PARTY_LICENSES.txt`, and `SHA256SUMS.txt`.

## Third-Party Licenses

- **Plotly.js v3.3.1** — MIT License (`third_party/plotly/LICENSE.txt`)
- **Microsoft.Web.WebView2 (1.0.3856.49)** — BSD-3-Clause License
