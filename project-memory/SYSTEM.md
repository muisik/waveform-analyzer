# System

Current implemented state of Waveform Analyzer (`v2.1.0` working branch baseline). Updated solely from repository code, build configuration, tests, and verified documentation.

## Purpose and Scope

- Offline dual-channel oscilloscope waveform inspection and electrical instability analysis tool built for technical service review of linear potentiometric transducers recorded on UNI-T oscilloscopes (`.REC` binary and `.CSV` exports).
- Helps technicians pan/zoom full multi-frame captures, quantify local fluctuation (`P5–P95` and peak-to-peak `P-P`), detect localized spikes/dropouts/noise bursts/reference deviations, estimate approximate stroke positions, and generate offline PNG/PDF inspection evidence.
- **Out of scope:** Automated pass/fail warranty verdicts, mechanical linearity certification, live USB oscilloscope acquisition drivers, cloud/ERP integration, or fabricating unverified physical continuity across oscilloscope frame gaps.

## Components

- **`src/io/`**: `rec-parser.js` (strict binary UNI-T `.REC` parser preserving uint8 raw codes, uint64 `BigInt` timestamps, per-frame scale/offset, and `validFrameCount` truncation) and `csv-parser.js` (physical unit V/mV CSV parser with BOM and scientific-notation support).
- **`src/calibration/`**: `voltage.js` (explicit `Raw -> Physical Conversion -> Display` layer; tracks provenance statuses `file_metadata_inferred`, `csv_cross_checked`, `csv_physical_units`, and `manual_unverified`).
- **`src/time/`**: `nominal-axis.js` (nominal frame-sequence X axis separating frame boundaries with explicit `null` breaks; never trims unverified timestamp overlaps).
- **`src/analysis/`**:
  - `local-variation.js` (quadratic detrending & 64-sample block metrics: `rawP90Mv`, `rawPpMv`, `quadP90Mv`, `quadPpMv`, outlier residuals).
  - `events.js` (multi-scale `W=16/64/256` adaptive stability scanner, independent per-channel auto baselines, fixed-pool NMS strictly monotonic explicit `CH1/CH2 Tol`, baseline-return event clustering, Layer A/B/C summaries).
  - `position.js` (intra-frame Theil-Sen / IRLS quadratic stroke position estimation, directional pass counting, unmeasured stroke coverage, spatial grouping).
- **`src/model/`**:
  - `recording.js` (`createRecordingSession`, calibration override management, `getSampleNeighborhood`, `getNotableFindingBlocks`, `getNotableFrameIndices`, visible stats, lower-plot traces).
  - `profiles.js` (4 stroke brackets `0–300`, `301–500`, `501–1250`, `1251 mm ve Üstü`, healthy reference construction, pure-math Layer B reference comparison & localized deviation detection, group median aggregation, batch JSON/JSONL import/export).
- **`src/export/`**: `pdf-writer.js` (zero-dependency offline PDF 1.4 JPEG encoder), `evidence-export.js` (canonical PNG & 1-page / multi-page A4 PDF inspection report generator), `measurements.js` & `annotations.js` (CSV exporters).
- **`src/i18n/`**: `translations.js` (runtime TR/EN localization for UI, roles, findings, tooltips, and reports).
- **`src/ui/`**: `template.html`, `styles.css`, `viewer.js`, `manual-viewer.js` (single-window 3-tab Plotly v3.3.1 application with Settings, Help Manual, and Report Builder modals).
- **`docs/manual/`**: `sections.js`, `oscilloscopes.js`, `compiler.js` (single-source bilingual documentation compiled into embedded offline help and synced `docs/OSCILLOSCOPE_TEST_GUIDE_*.md`).
- **`scripts/`**: `build-bundle.js` (standalone HTML + single-file WinForms/WebView2 EXE packager with `--no-fixtures` mode), `Launcher.cs` (C# desktop host), `verify.mjs` (canonical cross-platform verification runner), ContextRail validators & coordination scripts.
- **`tests/` & `verify_fixtures.py`**: `run-tests.js` (30 unit, synthetic, regression, and 3.2M-sample benchmark suites), `smoke-test.py` (headless Edge browser & `--no-fixtures` prod E2E), `verify-desktop.py` (isolated single-EXE WebView2 smoke), `verify_fixtures.py` (SHA-256 & 3,200-sample CSV parity check).

## Primary Flows

1. **Recording Intake:** User opens `.REC`/`.CSV` via topbar `Dosya Aç`, drag-and-drop, CLI/EXE argument, or embedded demo selector (full build only). Desktop host transfers file bytes via `PostWebMessageAsJson` with zero local HTTP server.
2. **Analysis Pipeline:** `createRecordingSession` builds nominal windows, calibrates voltages, computes 64-sample `blockMetrics`, suggests roles (`Noise Kanalı` / `Cetvel Çıkışı`), runs Layer A adaptive / per-channel explicit `Tol` scanning, runs Layer B pure-math reference deviation checks when a reference is active, and computes stroke coverage + spatial clusters.
3. **Interactive Inspection (3 Tabs):**
   - **Tab 1 (`İnceleme`):** Shared-Y upper waveform + synced lower variation/outlier plot (`Tanım: Dalgalanma/Sıçrama`), 10-div `V/div` display scale, proportional `1/1.2 ↔ 1.2` wheel zoom, Shift+Wheel X / Ctrl+Wheel Y, middle-mouse pan, left-drag box zoom, A/B cursors with synchronized stroke position, 4 overlay toggles (`Şüpheliler`, `Referanslar`, `İşaretler`, `Kare Sınırları`), unified finding/reference/mark inspector card, and `Dışa Aktar` PNG/PDF menu.
   - **Tab 2 (`Bulgular`):** Horizontal Stroke Inspection Map (gray unmeasured intervals, dashed provisional-span warning when `Vmin–Vmax` unset), spatial repeat groups, unified red/purple/gold findings table with source/priority/channel/category filters, inline notes, report queue toggles, manual-mark cleanup, and CSV export.
   - **Tab 3 (`Kayıt Bilgileri`):** 5 recording summary cards + single-frame paginated `Ham Örnek ve ADC Denetçisi` (64 rows/page, bottom-right numbered pagination, per-row A/B cursor placement, row-click jump to Tab 1; checking `Yalnızca yüksek sapmalı örnekler` filters strictly by active Tol/Auto findings and turns `◀ Kare / Kare ▶` into clean-frame-skipping notable frame navigation).
4. **Reference Library & Persistence:** Inside Settings Group 2, operators save the active recording or import single/batch `.json`/`.jsonl` (auto-validated) or `.rec`/`.csv` (inline Name + mandatory 4-digit integer Stroke confirmation card) into 4 collapsible stroke accordions with group median averages and per-row Rename/Export/Delete. Desktop persists to `%LOCALAPPDATA%\WaveformAnalyzer\references.json`; browser falls back to `localStorage`.
5. **Packaging:** `npm run build` produces demo HTML (`dist/Waveform_Analyzer.html`) and single-file EXE (`dist/desktop/Waveform_Analyzer.exe`); `npm run build:prod` produces fixture-free `dist/prod/Waveform_Analyzer.html` and `dist/desktop-prod/Waveform_Analyzer.exe`.

## Boundaries and Sources of Truth

- Runtime behavior — `src/` code and native tests (`tests/run-tests.js`, `tests/smoke-test.py`, `verify_fixtures.py`).
- Current system model — `project-memory/SYSTEM.md`.
- Active work — `project-memory/BOARD.md`.
- Task detail and durable rationale — `project-memory/NOTES.md`.
- Completed evidence — `project-memory/HISTORY.md`.
- External intake procedure — `handoffs/HANDOFF.md`.
- User-facing guides & embedded help — `docs/manual/sections.js` and `docs/manual/oscilloscopes.js` (compiled by `scripts/build-bundle.js`).

## Invariants

- Raw files are never mutated; CSV recordings never receive fabricated ADC raw codes; stale `.REC` frame slots beyond `validFrameCount` are strictly ignored.
- Frame boundaries are never crossed by smoothing, interpolation, or intra-frame event grouping.
- Display vertical scale (`V/div`, 10-div view) alters only visual axes and never changes calibration, voltages, or metrics.
- CH1 and CH2 auto thresholds are derived independently per channel; explicit `toleranceMvCh1` / `toleranceMvCh2` evaluation is strictly monotonic (higher threshold never increases finding count).
- Layer B reference comparison uses same-metric `rawP90Mv` / `quadP90Mv` baselines plus quantization margin and reference `maxP90Mv` ceiling with no fingerprint bypass, so identical data naturally yields zero deviations.
- Stroke position (`%` and `mm`) and equivalent fluctuation (`mm`) are computed exclusively from Position Output (`wiper`), never from Noise Monitor voltage; unmeasured stroke zones are shown gray and never assumed healthy.
- Desktop distribution embeds Plotly.js (MIT preserved) and WebView2 assemblies offline with zero local HTTP/TCP server (HTML served from RAM via WebView2 `WebResourceRequested`).
- ContextRail governance: completed tasks leave `BOARD.md` for `HISTORY.md`; `SYSTEM.md` describes implemented truth only; `ContextRail: TASK-####` code traces resolve to lifecycle and Notes records.

## External Interfaces

- **Input files:** UNI-T `.REC` (4,208,032-byte 1,000-slot bank layout), `.CSV` (`Time Base`, `Sampling Rate`, `Data Uint`, `Data points`), reference `.json`/`.jsonl` (`schemaVersion: 2`, mandatory `name` and integer `strokeMm`).
- **Desktop WebView2 bridge (`scripts/Launcher.cs`):** JSON messages `file-loaded`, `save-file` (native SaveFileDialog for `.png`/`.pdf`/`.csv`/`.json`), `ref-store-load` / `ref-store-loaded` / `ref-store-save`, `lang-changed`, plus drag-drop and CLI file path handoff.
- **Persistent desktop storage:** `%LOCALAPPDATA%\WaveformAnalyzer\references.json` (and SHA-256-verified `native\1.0.3856.49-x64-<hash>\WebView2Loader.dll` cache).
- **Exports:** Offline PNG (`image/png`), single-page and multi-page A4 PDF 1.4 (`application/pdf`), raw measurements CSV, annotations/findings CSV, and portable reference library JSON.

## Known Limits

- UNI-T `.REC` binary format is empirically reverse-engineered from `SAMPLE_CLEAN.rec` / `SAMPLE_NOISY.rec` (`SAMPLE_FRAME1.csv` cross-check matches Frame 1 within `1e-9 V`), not an official vendor specification; `Hantek DSO4072C` remains unverified pending sample files.
- Apparent ~103 ms gap between nominal 500 ms frame span and ~397 ms REC timestamp delta is unverified; nominal X axis represents frame sequence, not proven continuous physical time.
- Desktop EXE build requires Windows `.NET Framework 4.x` (`csc.exe`) and vendored WebView2 SDK assemblies (`vendor/webview2/pkg/`, git-ignored).
- Report Builder modal header/footer branding and field set are scheduled for final polish (`TASK-0011`), and synthetic fixture consolidation / CI release pipeline are scheduled under `TASK-0012`.
