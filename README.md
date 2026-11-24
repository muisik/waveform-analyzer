# Waveform Analyzer

Zero-dependency, 100% offline dual-channel oscilloscope waveform viewer, adaptive stability analyzer, and technical PDF report generator for Windows desktop (`.exe`) and standalone HTML.

## Supported & Tested Formats

- **Tested & Verified:**
  - **UNI-T `.REC`** binary multi-frame recordings (verified on UNI-T UTD2152S-E 4,208,032-byte layout — raw uint8 ADC codes, uint64 timestamps, per-frame `V/div` & offset, `validFrameCount` stale-slot protection).
  - **`.CSV`** physical-unit (`V` / `mV`) oscilloscope exports (cross-checked within `≤ 1e-9 V`).
- **Not Yet Tested — Current File Format Constraint:**
  - **Hantek oscilloscopes** (e.g. Hantek DSO4072C / DSO4000 series) have **NOT been tested yet**. Capturing real Hantek samples, verifying headers/scaling, and adding a dedicated Hantek parser module is our sole remaining near-term format constraint (`TASK-0014`).

## Illustrated User Guide & Sample Reports (`docs/user-guide/`)

A complete Turkish illustrated product brochure, screen-by-screen walkthrough, and two real generated example A4 PDF technical reports (built under the fictional showcase brand **Meridyen Sensör & Test Lab**) are included in [`docs/user-guide/`](docs/user-guide/) (never embedded into HTML/EXE builds):

- **Single-File Illustrated Brochure & Manual PDF (12 pages):** [`docs/user-guide/Meridyen_Waveform_Analyzer_Kullanim_ve_Tanitim_Kilavuzu_TR.pdf`](docs/user-guide/Meridyen_Waveform_Analyzer_Kullanim_ve_Tanitim_Kilavuzu_TR.pdf)
- **Illustrated Markdown Guide (TR):** [`docs/user-guide/KULLANIM_VE_TANITIM_KILAVUZU_TR.md`](docs/user-guide/KULLANIM_VE_TANITIM_KILAVUZU_TR.md)
- **Example Generated A4 PDF Reports:**
  - Analog 400 mm Linear Potentiometer (with 301–500 mm Group Average reference + `16:9` & `4:3` cropped photos): [`MRD-L400-2026-0412_Analog_Cetvel_Teknik_Rapor_TR.pdf`](docs/user-guide/ornek-raporlar/MRD-L400-2026-0412_Analog_Cetvel_Teknik_Rapor_TR.pdf)
  - 24 V HTL Quadrature Pulse Encoder (missing pulse, edge glitch + `1:1` cropped optical disk photo): [`MRD-ENC24-2026-0891_Enkoder_Teknik_Rapor_TR.pdf`](docs/user-guide/ornek-raporlar/MRD-ENC24-2026-0891_Enkoder_Teknik_Rapor_TR.pdf)
- **Oscilloscope Measurement Setup Guides:** [`docs/OSCILLOSCOPE_TEST_GUIDE_TR.md`](docs/OSCILLOSCOPE_TEST_GUIDE_TR.md) | [`docs/OSCILLOSCOPE_TEST_GUIDE_EN.md`](docs/OSCILLOSCOPE_TEST_GUIDE_EN.md)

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
  - Subbar **`Mod: Analog ↔ Mod: Enkoder`** (`Mode: Analog ↔ Encoder`) toggle auto-switches on load and adapts default navigation (Analog: proportional X/Y wheel + 2D box drag + dual `Alt Grafik: Dalgalanma ↔ Sıçrama`; Encoder: horizontal X-only wheel + full-height horizontal time-strip drag + single `Alt Grafik: Plato (mV)` with unlocked `Ctrl+Wheel`, `Auto Y`, `V/div` up to `10 V/div`, and middle-drag pan).
  - Analog profiles run independent per-channel CH1/CH2 auto baselines, strictly monotonic explicit `CH1 Tol / CH2 Tol (mV)` thresholds, intra-frame event clustering, and pure-math Layer B healthy reference comparison across 4 collapsible stroke brackets persisted locally in JSON (`Settings → 3. Healthy Reference Profiles → Analog / Position`).
  - Digital **Square Wave / Pulse Encoder** profile detects missing pulses, narrow glitches/bounce, duty-cycle drift, edge-excluded plateau ringing/overshoot, stuck/dead frames, and dual-channel Quadrature A/B 90° phase mismatches without firing false spikes on legitimate 5 V / 24 V switching edges, with its own stroke-free **Square Wave / Encoder** healthy reference category comparing rail amplitude, duty cycle, and plateau ripple ceilings.
  - Non-verdict engineering policy: software never issues automated pass/fail decisions, never converts DC / Noise Monitor or Pulse Encoder voltage to `mm`, and leaves unmeasured stroke spans gray.
- **Adaptive Dark/Light Brand Theme & Selectable Vector A4 PDF Reports:**
  - **Settings → 1. Brand & Report Theme:** Configure optional Company Name (always paired alongside `Waveform Analyzer`), frameless PNG/SVG logo (with height slider, companion name option for square/round logos, automatic subtle thin alpha-following outer contour so same-color logos stay visible, and optional contrast backing), and Dark/Light Header & Report Theme color via built-in offline HSV/HEX/EyeDropper + WinForms ColorDialog picker with WCAG automatic text/control contrast.
  - **Auto-Fill Report Builder & Offline Finding Photo Cropper:** Automatically populates prioritized findings, reference deviations, and manual marks for review/editing; lets technicians attach optional physical inspection photos per finding with a streamlined 3-button preset cropper (`4:3`, `16:9`, `1:1`) with pan/zoom/90° rotate and automatic low-loss balanced JPEG compression (`≤240 KB`), placing full-width zoomed waveform plots and crisp centered photos stacked cleanly inside paginated continuous-flow **selectable/copyable UTF-8 vector A4 PDFs** (`Page X / Y`) via WebView2 `PrintToPdfAsync` (desktop EXE) or `window.print()` (browser).
- **Full Bilingual TR / EN Support:** Topbar Globe+Flag switcher updates all tabs, axes, findings, reports, and the integrated offline User Manual (`docs/manual/`) live without resetting viewport zoom.

## What It Does & What It Cannot Do (Scope & Boundaries)

### What Waveform Analyzer Does (In Scope)
- **Offline Multi-Frame & Single-Capture Inspection:** Opens UNI-T `.REC` (up to 1,000 frames / 3.2M values) and physical-unit `.CSV` captures completely offline without altering source files or fabricating ADC codes.
- **Analog Stability & Reference Comparison:** Quantifies intra-frame local fluctuation (`P5–P95` and peak-to-peak `P-P`), isolates spikes, contact dropouts, noise bursts, DC shifts, and ADC saturation while ignoring smooth direction reversals, maps Position / Motion Output findings onto approximate `%` / `mm` stroke regions, and flags deviations against saved healthy references.
- **Digital Square Wave / Pulse Encoder Diagnostics (Intra-Frame):** Automatically detects 5 V TTL / 24 V HTL pulse trains, counts observed pulses per channel for A vs B comparison (including exact A–B cursor span pulse counting), checks dual-channel 90° A/B quadrature order, and isolates missing pulses, narrow glitches, duty-cycle drift, edge-excluded plateau ringing/overshoot, and stuck/dead frames.
- **Traceable Technical Documentation:** Exports high-DPI PNG/1-page evidence sheets, raw/annotation CSVs, and selectable vector A4 PDF reports with frame/sample traceability (`K<frame> #<sample>`).

### What Waveform Analyzer Cannot Do (Physical & Scope Limits)
- **Cannot stitch `.REC` frames into gap-free continuous time:** UNI-T `.REC` is a segmented frame recorder (`1,600` samples/frame), not a continuous streaming logger. On fast timebases (e.g., encoder sweeps), inter-frame hardware dead time means pulses between frames are physically absent from the file; on slow timebases (e.g., `50 ms/div`), frames overlap (`~103 ms`) with coarse timestamps where blind cropping or periodic cross-correlation risks artificial spikes or shifted encoder pulses. **For guaranteed gap-free continuous time, capture a single deep-memory `.CSV` (or use a USB streaming oscilloscope / logic analyzer).**
- **Observed pulse count is NOT physical total PPR / revolutions:** Displayed pulse totals reflect only pulses inside captured frames (useful for comparing CH1 A against CH2 B). Catalog `PPR` / `RPM` verification, Z-index channel correlation, and frequency-domain FFT jitter spectra are not implemented.
- **No automated QA Pass/Fail verdicts:** Flagged anomalies are prioritized engineering review candidates — never automated warranty or production pass/fail decisions (report assessment always starts at `Not evaluated` / `Değerlendirme yapılmadı`).
- **Not a mechanical linearity machine & no cross-role `mm` fabrication:** Equivalent `mm` fluctuation is an approximate linear voltage scaling on Position / Motion Output only — never absolute mechanical linearity and never computed from DC / Noise Monitor or Pulse Encoder channels. Unmeasured stroke spans stay gray and are never assumed healthy.
- **No true frequency (Hz) or velocity (mm/s) across `.REC` frame gaps:** Nominal axis spans (`0.5 s/frame`) represent frame sequence rather than verified continuous physical acquisition time.
- **Unverified oscilloscope families & live device streaming:** Currently operates strictly on exported `.REC`/`.CSV` files without direct USB/LAN oscilloscope control; **Hantek (DSO4072C / DSO4000)** captures remain unverified pending real sample files (`TASK-0014`).

## Roadmap / Next Steps

1. **Hantek Oscilloscope File Support (`TASK-0014` — Immediate Next Release):**
   - Currently our sole near-term format constraint. Once real Hantek capture files arrive, headers, voltage/time scaling, and dual-channel simultaneity will be verified and integrated as a dedicated parser under `src/io/` with strict regression tests.
2. **Direct PC-Streaming Oscilloscope & DAQ Integration (`TASK-0021` — Future Exploration):**
   - Technically feasible directly inside the existing offline C# WinForms + WebView2 host (`scripts/Launcher.cs`) via `PostWebMessageAsJson` (zero cloud, zero local HTTP server), feeding the exact same `createRecordingSession()` analysis engine:
     - **Option A — Zero-Driver LAN SCPI (Benchtop Scopes):** Modern Rigol / Siglent / Keysight / Tektronix / LAN-capable UNI-T scopes support raw TCP Socket SCPI (`port 5555/5025`) natively via built-in `.NET TcpClient` — enabling 1-click binary waveform pull (`:WAV:FORM BYTE/WORD`, `:WAV:DATA?`) over lab Ethernet without USB flash drives or extra Windows drivers. (Still block-mode / deep-memory capture rather than infinite gapless streaming.)
     - **Option B — True Gap-Free Continuous USB Streaming (PicoScope / USB-Ethernet DAQ):** Dedicated PC-streaming instruments (e.g. **PicoScope `ps2000a/3000a/4000a/5000a` SDK**, **Digilent WaveForms**, or **LabJack T4/T7 / NI-DAQmx**) stream ADC samples continuously into PC RAM without inter-frame dead time — removing the `.REC` frame-gap limitation and enabling continuous full-stroke sweeps and exact mechanical encoder PPR/revolution verification. (Requires an optional vendor driver/DLL loaded dynamically on test stations.)
     - **Option C — Zero-Driver Watch Folder:** Optional `FileSystemWatcher` in `Launcher.cs` to auto-open new `.REC`/`.CSV` exports saved by vendor PC sync utilities.
     - **Automatic Lossless Recording During Live Stream:** Any live-streaming session will automatically record incoming raw samples + calibration metadata to local disk in real time so every bench test is archived for offline replay and traceable PDF reporting.

## Quick Start & Build

### Prerequisites

- **Node.js 20+** and **Python 3.10+** (for verification and tests)
- **Windows x64** with built-in `.NET Framework 4.x` (`csc.exe`) and `Microsoft.Web.WebView2` `1.0.3856.49` NuGet package unpacked under `vendor/webview2/pkg/` (for desktop EXE compilation; handled automatically in GitHub Actions)

### Commands

```bash
# Canonical verification (36 unit/regression/pulse/reference/photo-crop/theme/3.2M benchmark suites + fixture parity + strict ContextRail)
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

GitHub Actions (`.github/workflows/ci.yml`) validates all unit tests, synthetic fixture hashes/parity, and ContextRail project memory on Linux (`ubuntu-latest`), then builds and verifies the fixture-free production single-file Windows EXE (`--no-fixtures`) on `windows-latest`. Pushing a `v*` tag automatically publishes a GitHub Release containing the single-file production executable (`Waveform_Analyzer_<tag>_win-x64.exe`) with its SHA-256 checksum in the release notes.

## Third-Party Licenses

- **Plotly.js v3.3.1** — MIT License (`third_party/plotly/LICENSE.txt`)
- **Microsoft.Web.WebView2 (1.0.3856.49)** — BSD-3-Clause License
