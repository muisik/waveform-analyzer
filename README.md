# Waveform Analyzer

Zero-dependency, 100% offline dual-channel oscilloscope waveform viewer, adaptive stability analyzer, and technical PDF report generator for Windows desktop (`.exe`) and standalone HTML.

## Supported & Tested Formats

- **Tested & Verified:**
  - **UNI-T `.REC`** binary multi-frame recordings (verified on UNI-T UTD2152S-E 4,208,032-byte layout — raw uint8 ADC codes, uint64 timestamps, per-frame `V/div` & offset, `validFrameCount` stale-slot protection).
  - **`.CSV`** physical-unit (`V` / `mV`) oscilloscope exports (cross-checked within `≤ 1e-9 V`).
- **Not Yet Tested — Next Phase:**
  - **Hantek oscilloscopes** (e.g. Hantek DSO4072C / DSO4000 series) have **NOT been tested yet**. Capturing real Hantek samples, verifying headers/scaling, and adding a dedicated Hantek parser module is the next scheduled development phase (`TASK-0014`).

## Ready-to-Try Synthetic Samples (`samples/`)

The [`samples/`](samples/) directory contains **12 ready-to-open synthetic `.REC` recordings** spanning all 4 analog stroke brackets (`100 mm`, `250 mm`, `400 mm`, `750 mm`, `1500 mm`) plus 2 Square Wave / Pulse Encoder A/B quadrature recordings (`5 V` TTL clean & `24 V` HTL faulted), covering clean baseline references, repeated contact noise clusters, sharp spikes, wiper dropout steps, DC noise shifts, mid-recording `1 → 2 V/div` scale switches, ADC rail clipping, trailing stale slots, missing pulses, glitches, duty-cycle drift, plateau overshoot, and A/B phase slip.

- Stored **only in the GitHub repository** for convenient interactive testing — **never embedded** into standalone HTML or `--no-fixtures` production EXE builds.
- See [`samples/README.md`](samples/README.md) for the full 12-file guide and suggested reference-comparison, pulse encoder, and report workflows.

## Key Features

- **100% Offline Single-File Distribution:**
  - Single-file Windows x64 WinForms + WebView2 desktop executable (`Waveform_Analyzer.exe`, ~1.9 MB) serving embedded HTML purely from RAM via `WebResourceRequested` with **zero local HTTP/TCP server** and **zero external network requests**.
  - Standalone offline HTML bundle (`Waveform_Analyzer.html`) with bundled MIT Plotly.js v3.3.1.
  - Fixture-free production builds (`--no-fixtures`) embed zero sample data.
- **Exact Oscilloscope Intake & Raw Preservation:**
  - Parses UNI-T `.REC` binary multi-frame recordings (preserving raw uint8 ADC codes, uint64 timestamps, per-frame scale/offset, and `validFrameCount` truncation) and `.CSV` physical-unit files.
  - Never modifies source files, never fabricates ADC codes for CSVs, and never interpolates across frame boundaries.
- **Adaptive Multi-Scale Analog & Digital Square Wave / Pulse Encoder Analysis:**
  - Supports **Auto Suggest**, **DC / Noise Monitor** (`Sabit / Gürültü Kanalı`), **Position / Motion Output** (`Konum / Hareket Çıkışı`), **Square Wave / Pulse Encoder** (`Kare Dalga / Enkoder`), and **Generic Signal** (`Genel Sinyal`).
  - Analog profiles run independent per-channel CH1/CH2 auto baselines, strictly monotonic explicit `CH1 Tol / CH2 Tol (mV)` thresholds, intra-frame event clustering, and pure-math Layer B healthy reference comparison across 4 collapsible stroke brackets persisted locally in JSON.
  - Digital **Square Wave / Pulse Encoder** profile detects missing pulses, narrow glitches/bounce, duty-cycle drift, edge-excluded plateau ringing/overshoot, stuck/dead frames, and dual-channel Quadrature A/B 90° phase mismatches without firing false spikes on legitimate 5 V / 24 V switching edges.
  - Non-verdict engineering policy: software never issues automated pass/fail decisions, never converts DC / Noise Monitor or Pulse Encoder voltage to `mm`, and leaves unmeasured stroke spans gray.
- **Adaptive Dark/Light Brand Theme & Selectable Vector A4 PDF Reports:**
  - **Settings → 3. Brand & Report Theme:** Configure optional Company Name, frameless PNG/SVG logo (with height slider, companion name option for square/round logos, automatic subtle thin alpha-following outer contour so same-color logos stay visible, and optional contrast backing), and Dark/Light Header & Report Theme color with WCAG automatic text/control contrast.
  - **Auto-Fill Report Builder:** Automatically populates prioritized findings, reference deviations, and manual marks for review/editing, then generates continuous-flow **selectable/copyable UTF-8 vector A4 PDFs** natively via WebView2 `PrintToPdfAsync` (desktop EXE) or `window.print()` (browser).
- **Full Bilingual TR / EN Support:** Topbar Globe+Flag switcher updates all tabs, axes, findings, reports, and the integrated offline User Manual (`docs/manual/`) live without resetting viewport zoom.

## Quick Start & Build

### Prerequisites

- **Node.js 20+** and **Python 3.10+** (for verification and tests)
- **Windows x64** with built-in `.NET Framework 4.x` (`csc.exe`) and `Microsoft.Web.WebView2` `1.0.3856.49` NuGet package unpacked under `vendor/webview2/pkg/` (for desktop EXE compilation; handled automatically in GitHub Actions)

### Commands

```bash
# Canonical verification (32 unit/regression/pulse/theme/3.2M benchmark suites + fixture parity + strict ContextRail)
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
