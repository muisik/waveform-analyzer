# System

Current implemented state of Waveform Analyzer (`v1.2.0`, single-branch generic `main`). Updated solely from repository code, build configuration, tests, and verified documentation.

## Purpose and Scope

- Offline dual-channel oscilloscope waveform inspection and electrical instability analysis tool for technical service and engineering review of UNI-T `.REC` (binary) and `.CSV` recordings.
- Supports smooth pan/zoom over multi-frame captures, analog local fluctuation quantification (`P5–P95` and peak-to-peak `P-P`), digital Square Wave / Pulse Encoder timing, plateau ringing & A/B 90° quadrature analysis, localized spike/dropout/noise-burst/reference-deviation detection, approximate stroke position estimation, WCAG-adaptive dark/light brand header themes, and selectable vector A4 PDF reporting.
- **Out of scope:** Automated pass/fail warranty verdicts, mechanical linearity certification, live USB oscilloscope acquisition drivers, cloud/ERP integration, or fabricating unverified physical continuity across oscilloscope frame gaps.

## Components

- **`src/io/`**: `rec-parser.js` (strict binary UNI-T `.REC` parser preserving uint8 raw codes, uint64 `BigInt` timestamps, per-frame scale/offset, and `validFrameCount` truncation) and `csv-parser.js` (physical unit V/mV CSV parser with BOM and scientific-notation support).
- **`src/calibration/`**: `voltage.js` (explicit `Raw -> Physical Conversion -> Display` layer tracking `file_metadata_inferred`, `csv_cross_checked`, `csv_physical_units`, and `manual_unverified`).
- **`src/time/`**: `nominal-axis.js` (nominal frame-sequence X axis separating frame boundaries with explicit `null` breaks; never trims unverified timestamp overlaps).
- **`src/analysis/`**:
  - `local-variation.js` (quadratic detrending & 64-sample block metrics: `rawP90Mv`, `rawPpMv`, `quadP90Mv`, `quadPpMv`, outlier residuals).
  - `pulse.js` (digital Square Wave / Pulse Encoder detector & analyzer: bimodal auto-detection, Schmitt hysteresis edges, missing pulse, glitch, duty drift, edge-excluded plateau ringing, stuck frame, and dual-channel Quadrature A/B 90° phase check).
  - `events.js` (multi-scale `W=16/64/256` adaptive stability scanner, `pulse` role dispatch, independent per-channel auto baselines, fixed-pool NMS strictly monotonic explicit `CH1/CH2 Tol`, baseline-return event clustering, Layer A/B/C summaries).
  - `position.js` (intra-frame Theil-Sen / IRLS quadratic stroke position estimation, directional pass counting, unmeasured stroke coverage, spatial grouping).
- **`src/model/`**:
  - `recording.js` (`createRecordingSession`, calibration overrides, `getSampleNeighborhood`, `getNotableFindingBlocks`, `getNotableFrameIndices`, visible stats, lower-plot traces including pulse plateau ripple).
  - `profiles.js` (dual-category healthy reference library: Analog 4 stroke brackets `0–300`, `301–500`, `501–1250`, `1251 mm ve Üstü` with mandatory integer stroke + stroke-free `Square Wave / Pulse Encoder` category `g_pulse`, pure-math Layer B analog & pulse plateau deviation detection with `kind_mismatch` cross-category guard, group median aggregation, backward-compatible batch JSON/JSONL import/export).
- **`src/export/`**: `pdf-writer.js` (offline PDF 1.4 JPEG encoder for single-region evidence/fallback), `photo-crop.js` (zero-dependency offline finding photo preset cropper `4:3`/`16:9`/`1:1` + automatic low-loss balanced JPEG compressor `≤240 KB`), `evidence-export.js` (`computeHeaderTheme` WCAG dark/light palette + thin logo contour, canonical PNG, evidence PDF, `buildInspectionReportModel`, and `renderPrintableReportInto` continuous-flow selectable vector A4 HTML/CSS print renderer with full-width stacked finding waveform + cropped photo), `measurements.js` & `annotations.js` (CSV exporters).
- **`src/i18n/`**: `translations.js` (runtime TR/EN localization for UI, universal channel roles including `pulse`, findings, brand theme settings, tooltips, and reports).
- **`src/ui/`**: `template.html`, `styles.css`, `viewer.js`, `manual-viewer.js` (single-window 3-tab Plotly v3.3.1 application with Settings [Roles, Reference Library, Adaptive Brand & Header Theme], Help Manual, Auto-Fill Report Builder, and `@media print` `#printReportRoot`).
- **`third_party/plotly/`**: Bundled MIT-licensed `plotly-3.3.1.min.js` and `LICENSE.txt`.
- **`docs/manual/`**: `sections.js`, `oscilloscopes.js`, `compiler.js` (single-source bilingual documentation compiled into embedded offline help and synced `docs/OSCILLOSCOPE_TEST_GUIDE_*.md`).
- **`docs/user-guide/`**: Illustrated Turkish usage guide & product showcase (`KULLANIM_VE_TANITIM_KILAVUZU_TR.md`, 12-page printable A4 brochure `Meridyen_Waveform_Analyzer_Kullanim_ve_Tanitim_Kilavuzu_TR.pdf`, 15 screenshots in `assets/`, and 2 real generated example A4 PDF reports in `ornek-raporlar/`) under the fictional showcase brand `Meridyen Sensör & Test Lab`; excluded from HTML/EXE bundles.
- **`scripts/`**: `build-bundle.js` (standalone HTML + single-file WinForms/WebView2 EXE packager with `--no-fixtures` mode), `Launcher.cs` (C# desktop host with `CoreWebView2.PrintToPdfAsync`), `generate-sample-fixtures.mjs` (deterministic test fixture generator for `fixtures/`), `generate-demo-samples.mjs` (generator for GitHub-only `samples/` 12-file showcase, never embedded in builds), `verify.mjs` (canonical cross-platform verification runner), ContextRail validators & coordination scripts.
- **`samples/`**: 12 GitHub-only synthetic `.REC` recordings (10 analog across all 4 stroke brackets `0–300`, `301–500`, `501–1250`, `1251+ mm` + 2 digital 5 V / 24 V A/B pulse encoder recordings) plus `samples/README.md`; excluded from HTML/EXE bundles.
- **`tests/` & `verify_fixtures.py`**: `run-tests.js` (36 unit, synthetic, pulse, signal-mode, dual-category reference library, photo crop geometry, adaptive theme, report stability, regression, and 3.2M-sample benchmark suites), `smoke-test.py` (headless Edge browser, Brand-first Settings, offline color picker, empty-recording report alert, Adaptive Theme, Analog/Encoder signal mode & horizontal-strip navigation, dual-category Reference Library, per-finding photo crop/compress & Vector-PDF, and `--no-fixtures` prod E2E), `verify-desktop.py` (isolated single-EXE WebView2 + `PrintToPdfAsync` smoke), `verify_fixtures.py` (SHA-256 & 3,200-sample CSV parity check).
- **`.github/workflows/ci.yml`**: Linux verification (`node scripts/verify.mjs` + coordination check) and Windows `--no-fixtures` production single-file EXE build, purity gate, artifact upload, and automatic GitHub Release publishing of the single-file Prod EXE (`Waveform_Analyzer_<tag>_win-x64.exe`, SHA-256 in release notes) on `v*` tags.

## Primary Flows

1. **Recording Intake:** User opens `.REC`/`.CSV` via topbar `Dosya Aç`, drag-and-drop, CLI/EXE argument, or embedded synthetic demo selector (full build only). Desktop host transfers file bytes via `PostWebMessageAsJson` with zero local HTTP server.
2. **Analysis Pipeline:** `createRecordingSession` builds nominal windows, calibrates voltages, computes 64-sample `blockMetrics`, suggests universal roles (`Sabit / Gürültü Kanalı` / `DC / Noise Monitor`, `Konum / Hareket Çıkışı` / `Position / Motion Output`, `Kare Dalga / Enkoder` / `Square Wave / Pulse Encoder`, or `Genel Sinyal` / `Generic Signal`), runs Layer A adaptive / per-channel explicit `Tol` scanning (or dedicated digital pulse & A/B quadrature analysis when `pulse`), runs Layer B pure-math reference deviation checks when active, and computes stroke coverage + spatial clusters.
3. **Interactive Inspection (3 Tabs):**
   - **Tab 1 (`İnceleme`):** Shared-Y upper waveform + synced lower variation/outlier/plateau-ripple plot, 10-div `V/div` display scale (`5 mV/div`–`10 V/div`), global `Mod: Analog ↔ Enkoder` flip toggle (auto-switched on load, freely switchable for any `.REC`/`.CSV` without restricting independent CH1/CH2 roles or locking axes), mode-aware `Alt Grafik:` toggle (single locked `Plato (mV)` when both channels are `pulse`, dual `Dalgalanma ↔ Sıçrama` in Analog or mixed Pulse+Analog), mode-aware mouse navigation (Analog: proportional `1/1.2 ↔ 1.2` wheel, Shift+Wheel X, Ctrl+Wheel Y, left-drag box zoom; Encoder: plain wheel X-only, Ctrl+Wheel Y, Shift+Wheel X+Y, left-drag full-height horizontal time-strip; middle-mouse pan & `Auto Y`/`V/div` always unlocked), A/B cursors with synchronized stroke position and intra-frame A–B pulse counting, 4 overlay toggles (`Şüpheliler`, `Referanslar`, `İşaretler`, `Kare Sınırları`), unified inspector card, and `Dışa Aktar` PNG/PDF menu.
   - **Tab 2 (`Bulgular`):** Horizontal Stroke Inspection Map (gray unmeasured intervals, dashed provisional-span warning), spatial repeat groups, unified red/purple/gold findings table with filters (including 6 pulse categories), inline notes, report queue toggles, manual-mark cleanup, and CSV export.
   - **Tab 3 (`Kayıt Bilgileri`):** 5 recording summary cards + single-frame paginated `Ham Örnek ve ADC Denetçisi` (64 rows/page, bottom-right numbered pagination, per-row A/B cursor placement, row-click jump to Tab 1; tolerance-aligned clean-frame skipping).
4. **Settings (Brand Theme, Roles & References):**
   - Group 1: Configurable Company Name (always paired alongside `Waveform Analyzer`), frameless Logo upload (`20–36 px` height slider beside live preview, two compact single-row toggles, automatic thin alpha-following logo contour), and WCAG-adaptive Dark/Light Header & Report Theme with built-in offline HSV/HEX/EyeDropper popover + WinForms `ColorDialog` bridge persisted to `%LOCALAPPDATA%\WaveformAnalyzer\brand.json` / `localStorage`.
   - Group 2: Channel role selection (`auto`, `noise`, `wiper`, `pulse`, `unknown` -> `Genel Sinyal`).
   - Group 3: Dual-category Reference Library (`Analog / Cetvel` with 4 collapsible stroke accordions & mandatory integer stroke | `Kare Dalga / Enkoder` stroke-free category with rail voltage class, duty & plateau ripple stats), persisted to `%LOCALAPPDATA%\WaveformAnalyzer\references.json` (desktop) or `localStorage` (browser), with group median averages, batch JSON/JSONL import/export, and auto-detecting inline `.REC`/`.CSV` confirmation.
5. **Auto-Fill Report Builder, Finding Photo Cropper & Selectable Vector PDF:** Opening `📑 Rapor Hazırla` without a loaded recording displays an explicit alert (`#reportModalAlert`); with a recording loaded, empty queues auto-populate spatial groups, unlocated findings, reference deviations, and manual marks (`✨ Bulguları Otomatik Doldur`), allow attaching optional physical photos per finding via a streamlined offline 3-button preset cropper (`4:3`, `16:9`, `1:1`; pan/zoom/90° rotate + automatic low-loss balanced JPEG compression `≤240 KB` with no compression dropdown), display unified `Model / Seri`, derive `<Serial>_Teknik_Rapor_TR.pdf` / `<Serial>_Technical_Report_EN.pdf`, and render spacious continuous-flow selectable A4 HTML into `#printReportRoot` (unnumbered headings, taller `92 mm` overview plot, provisional/verified Wiper `Equiv. Position`, `#1`/`#2` finding cards with full-width waveform plot stacked above a centered framed photo when attached so 2 photo findings fit per A4 page, `Conclusion & Evaluation` heading, `End of Report` closing rule, and `@page` `Page X / Y` footers) saved natively via WebView2 `PrintToPdfAsync` (desktop EXE) or `window.print()` (standalone HTML).
6. **Packaging:** `node scripts/build-bundle.js` produces demo HTML (`dist/Waveform_Analyzer.html`) and EXE (`dist/desktop/Waveform_Analyzer.exe`); `node scripts/build-bundle.js --no-fixtures` produces fixture-free `dist/prod/Waveform_Analyzer.html` and `dist/desktop-prod/Waveform_Analyzer.exe`.

## Boundaries and Sources of Truth

- Runtime behavior — `src/` code and native tests (`tests/run-tests.js`, `tests/smoke-test.py`, `tests/verify-desktop.py`, `verify_fixtures.py`).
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
- CH1 and CH2 auto thresholds are derived independently per channel; explicit `toleranceMvCh1` / `toleranceMvCh2` evaluation is strictly monotonic.
- Layer B reference comparison uses same-metric `rawP90Mv` / `quadP90Mv` baselines plus quantization margin and reference `maxP90Mv` ceiling with no fingerprint bypass, so identical data naturally yields zero deviations.
- Stroke position (`%` and `mm`) and equivalent fluctuation (`mm`) are computed exclusively from Position / Motion Output (`wiper`), never from DC / Noise Monitor or Square Wave / Pulse Encoder voltage; unmeasured stroke zones are shown gray and never assumed healthy.
- Any user-selected header color deterministically derives contrasting Dark or Light text, control surfaces, PDF banner ink, and a thin alpha-following logo contour via `computeHeaderTheme`.
- Desktop distribution embeds Plotly.js (MIT preserved) and WebView2 assemblies offline with zero local HTTP/TCP server (HTML served from RAM via WebView2 `WebResourceRequested`) and zero embedded fixtures in `--no-fixtures` production builds.
- Inspection PDF reports emit selectable/copyable UTF-8 vector text via `#printReportRoot` + `CoreWebView2.PrintToPdfAsync` / browser print with continuous flow and never auto-judge product pass/fail.
- ContextRail governance: completed tasks leave `BOARD.md` for `HISTORY.md`; `SYSTEM.md` describes implemented truth only; `ContextRail: TASK-####` code traces resolve to lifecycle and Notes records.

## External Interfaces

- **Input files:** UNI-T `.REC` (4,208,032-byte 1,000-slot bank layout), `.CSV` (`Time Base`, `Sampling Rate`, `Data Uint`, `Data points`), reference `.json`/`.jsonl` (`schemaVersion: 2`, mandatory `name` and integer `strokeMm`), brand logos (PNG/SVG/JPEG/WebP <= 2 MB).
- **Desktop WebView2 bridge (`scripts/Launcher.cs`):** JSON messages `open-file`, `file-opened`, `ref-store-load`/`loaded`/`save`, `brand-store-load`/`loaded`/`save`, `pick-color`/`color-picked`, `print-report-pdf` / `report-pdf-done`, `lang-changed`, plus native `SaveFileDialog`, `ColorDialog`, drag-drop, and CLI file path handoff.
- **Persistent desktop storage:** `%LOCALAPPDATA%\WaveformAnalyzer\references.json`, `brand.json`, `crash.log`, `WebView2Data\`, and SHA-256-verified `native\1.0.3856.49-x64-<hash>\WebView2Loader.dll`.
- **Exports:** Offline PNG (`image/png`), selectable vector A4 PDF reports (`CoreWebView2.PrintToPdfAsync` / `window.print()`), 1-page evidence PDF 1.4 (`application/pdf`), raw measurements CSV, annotations/findings CSV, and portable reference library JSON.

## Known Limits

- UNI-T `.REC` binary layout and `step_V = V/div / 25` scaling were empirically reverse-engineered for UNI-T UTD2152S-E; `Hantek DSO4072C` remains unverified pending real capture files (`TASK-0014`).
- Nominal X axis represents frame sequence (`0.5 s/frame`) rather than proven continuous gap-free physical acquisition time.
- Pulse encoder timing relies on intra-frame sample periods; multi-channel Z-index correlation and frequency-domain FFT jitter spectra are not implemented.
- Desktop EXE build requires Windows `.NET Framework 4.x` (`csc.exe`) and `Microsoft.Web.WebView2` `1.0.3856.49` SDK (auto-fetched in GitHub Actions `ci.yml`).
