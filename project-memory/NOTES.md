# Notes

Open or planned task detail, durable rationale, decisions, requirements, risks, source provenance, and implementation context.

Search by exact `TASK-####`, `DEC-####`, `REQ-####`, or `RISK-####` ID. Do not read this file in full by default. Each record requires `Status`, `Related`, and `Last updated`.

Accepted decisions should also identify where the resulting current truth is reflected.

When a task is completed or cancelled, detailed implementation notes, acceptance proof, test evidence, outcome, and remaining boundary move to `HISTORY.md`. Keep only a short Notes stub when discoverability is useful. Durable `DEC`, `REQ`, and `RISK` records remain here when they still explain current or future work.

## REQ-0001 — Preserve raw waveform bytes, frame boundaries, and calibration provenance
- Status: accepted
- Related: TASK-0001, TASK-0002, TASK-0013, DEC-0002, RISK-0001
- Last updated: 2026-11-19

Source `.REC`/`.CSV` files must remain immutable; `validFrameCount` must strictly bound parsed `.REC` frames so stale bank slots beyond `validFrameCount` are ignored; raw ADC codes must never be fabricated for CSV files; display scaling (`V/div`) must stay isolated from calibration and data values; intra-frame analytics and plots must never interpolate across unverified frame gaps.

## REQ-0002 — Fully offline standalone HTML and single-file desktop EXE with fixture-free production mode
- Status: accepted
- Related: TASK-0001, TASK-0012, DEC-0001, DEC-0008, RISK-0003
- Last updated: 2026-11-19

No files leave the local machine; no local HTTP/TCP server or external browser launch is permitted in the desktop EXE; Plotly.js (MIT license preserved in `third_party/plotly/`), WebView2 assemblies, bilingual manual, and UI assets embed offline. Production `--no-fixtures` builds must embed zero sample `.rec`/`.csv` bytes or filenames.

## REQ-0003 — Independent per-channel CH1/CH2 detection, monotonic tolerance thresholds, and unified findings
- Status: accepted
- Related: TASK-0002, TASK-0007, TASK-0009, DEC-0003, DEC-0006
- Last updated: 2026-11-19

User-directed requirement (2026-11-18). DC / Noise Monitor and Position / Motion Output channels have distinct physical noise floors and must derive independent automatic thresholds from their own data. Explicit `CH1 Tol (mV)` and `CH2 Tol (mV)` must evaluate per channel monotonically (raising a threshold never increases finding count). Automatic findings (red), healthy-reference deviations (purple), and manual marks (gold) appear in one unified Findings table and toggle independently via plot legend pills.

## REQ-0004 — Non-verdict engineering inspection and Position-Output-only stroke estimation
- Status: accepted
- Related: TASK-0004, TASK-0005, TASK-0011, TASK-0013, DEC-0007
- Last updated: 2026-11-19

The software must never emit automated pass/fail warranty decisions; report technician evaluation defaults to `"Değerlendirme yapılmadı"` / `"Not evaluated"`. Stroke `%` and equivalent `mm` fluctuations apply exclusively to Position / Motion Output (`wiper`), never DC / Noise Monitor voltage. Unmeasured stroke intervals render gray and are never assumed healthy; inferred min–max spans without explicit `Vmin–Vmax` carry provisional-span styling.

## REQ-0005 — Persistent 4-stroke-group healthy reference archive with mandatory integer Stroke
- Status: accepted
- Related: TASK-0008, TASK-0010, DEC-0004, DEC-0005, RISK-0002
- Last updated: 2026-11-19

User-directed requirement (2026-11-18/19). Operators save verified healthy recordings or import `.json`/`.jsonl` (single or batch, schema-validated) and `.rec`/`.csv` (inline Name + mandatory integer Stroke confirmation) into 4 collapsible stroke brackets (`0 – 300 mm`, `301 – 500 mm`, `501 – 1250 mm`, `1251 mm ve Üstü`) persisted with zero external DB dependencies (`references.json` on desktop, `localStorage` in browser). Stroke fields accept only integer digits (max 4 digits, no commas/decimals/spinners/datalist arrows).

## REQ-0006 — Single-source bilingual TR/EN UI, offline manual, and reports
- Status: accepted
- Related: TASK-0004, TASK-0005, TASK-0006, TASK-0011, TASK-0012
- Last updated: 2026-11-19

User-directed requirement (2026-11-16/18). Language switching is governed solely from the topbar Globe+Flag dropdown (no duplicate modal switchers) and updates every tab, plot axis, finding summary, embedded manual, and PDF report live without resetting zoom or data. Manual content compiles from `docs/manual/` into both embedded help and `docs/OSCILLOSCOPE_TEST_GUIDE_*.md`.

## DEC-0001 — Use single-file WinForms + WebView2 EXE via RAM WebResourceRequested instead of local HTTP server
- Status: accepted
- Related: TASK-0001, REQ-0002
- Last updated: 2026-11-19
- Reflected in: scripts/Launcher.cs, scripts/build-bundle.js, project-memory/SYSTEM.md

Replaced the legacy `TcpListener` HTTP launcher with a self-contained WinForms + WebView2 executable (`csc.exe` x64). Embedded HTML is served purely from RAM via `WebResourceRequested` (avoiding the 2 MB `NavigateToString` cap), managed WebView2 DLLs load via `AssemblyResolve`, and native `WebView2Loader.dll` extracts with SHA-256 verification to `%LOCALAPPDATA%\WaveformAnalyzer\native\`. File bytes, saves, brand config, and reference storage pass over `PostWebMessageAsJson`, eliminating firewall prompts and open TCP ports.

## DEC-0002 — Use nominal frame-sequence X axis with null breaks instead of overlap trimming
- Status: accepted
- Related: TASK-0002, REQ-0001, RISK-0001
- Last updated: 2026-11-19
- Reflected in: src/time/nominal-axis.js, project-memory/SYSTEM.md

Empirical REC timestamp deltas (~397 ms) differ from nominal 500 ms frame spans (~103 ms apparent overlap), and earlier overlap trimming produced artificial spikes. Frames are placed sequentially on a clearly labeled nominal recording axis separated by `null` breaks, preserving 100% of raw samples and exposing raw uint64 REC timestamps separately in hover/inspector details.

## DEC-0003 — Independent per-channel auto baselines and fixed-pool NMS monotonic tolerance
- Status: accepted
- Related: TASK-0007, REQ-0003
- Last updated: 2026-11-19
- Reflected in: src/analysis/events.js, tests/run-tests.js, project-memory/SYSTEM.md

When explicit `toleranceMvCh1` or `toleranceMvCh2` is set, intra-frame medium-window candidates are sorted deterministically by magnitude and greedily suppressed (`< 48` sample peak spacing) *before* applying the threshold cutoff. This guarantees strict monotonicity (raising tolerance can never shift NMS winners and surface new findings), while unset channels remain on independent own-data adaptive baselines.

## DEC-0004 — Zero-dependency JSON reference archive persisted to LocalAppData on desktop
- Status: accepted
- Related: TASK-0008, REQ-0005, RISK-0002
- Last updated: 2026-11-19
- Reflected in: src/model/profiles.js, scripts/Launcher.cs, src/ui/viewer.js, project-memory/SYSTEM.md

Chosen over SQLite to maintain zero runtime native dependencies and human-readable portable archives (`schemaVersion: 2`). Desktop launcher handles `ref-store-load` and `ref-store-save` atomically against `%LOCALAPPDATA%\WaveformAnalyzer\references.json`; browser mode uses `localStorage` with batch JSON/JSONL import and export.

## DEC-0005 — Pure-math Layer B reference ceiling without self-reference fingerprint bypass
- Status: accepted
- Related: TASK-0010, REQ-0005
- Last updated: 2026-11-19
- Reflected in: src/model/profiles.js, src/analysis/events.js, tests/run-tests.js, project-memory/SYSTEM.md

User-directed engineering decision (2026-11-19). Layer B compares identical metrics (`rawP90Mv` for DC/Noise, `quadP90Mv` for Position/Motion) and stores reference `maxRawP90Mv` / `maxQuadP90Mv`, setting the deviation threshold to `max(refP95 * 1.45, refP95 + max(stepMv * 1.25, 60), refMaxP90 * 1.05, refBaseFloor + 60, 60)`. Identical signals naturally yield zero deviations without any fingerprint bypass.

## DEC-0006 — Single-frame paginated Tab 3 inspector with tolerance-driven notable frame stepping
- Status: accepted
- Related: TASK-0009, REQ-0003
- Last updated: 2026-11-19
- Reflected in: src/model/recording.js, src/ui/viewer.js, src/ui/template.html, project-memory/SYSTEM.md

User-directed UX simplification (2026-11-19). Removed `◀ Blok / Blok ▶` and `◀ Sapmalı / Sapmalı ▶` buttons; each frame (`1600` samples) renders as a single unit with 64-row bottom-right numbered pagination. `isNotable` aligns strictly with active `CH1/CH2 Tol` or Auto findings; toggling `Yalnızca yüksek sapmalı örnekler` automatically skips clean frames and converts `◀ Kare / Kare ▶` into flagged-frame navigation.

## DEC-0007 — Configurable Brand/Header settings, Auto-Fill Report Builder, and selectable vector A4 PDF via WebView2 PrintToPdfAsync
- Status: accepted
- Related: TASK-0011, REQ-0004, REQ-0006
- Last updated: 2026-11-19
- Reflected in: src/ui/template.html, src/ui/styles.css, src/ui/viewer.js, src/export/evidence-export.js, scripts/Launcher.cs, project-memory/SYSTEM.md

User-directed product decision (2026-11-19). Added runtime Settings Group 3 (`3. Marka ve Rapor Başlığı`): optional Company Name, frameless PNG/SVG Logo upload (`20–36 px` height slider, square/round companion name toggle, optional light backing), and Header/Report Color picker persisted to `%LOCALAPPDATA%\WaveformAnalyzer\brand.json` / `localStorage`. Replaced rasterized JPEG-only multi-page report PDF output with continuous-flow selectable UTF-8 vector HTML (`#printReportRoot`, `@media print`, ~3 finding cards per A4 page, right-aligned non-clipping stroke map ticks, unified `Model / Seri`) saved natively via `CoreWebView2.PrintToPdfAsync` in the desktop EXE (zero print dialog, zero external PDF printer dependency) and `window.print()` in standalone HTML.

## DEC-0008 — Consolidated single-branch generic main with synthetic fixtures and automated CI Prod EXE releases
- Status: accepted
- Related: TASK-0012, RISK-0003, REQ-0002
- Last updated: 2026-11-19
- Reflected in: .github/workflows/ci.yml, scripts/build-bundle.js, scripts/generate-sample-fixtures.mjs, third_party/plotly/, project-memory/SYSTEM.md

User-directed repository strategy (2026-11-19). Because Company Name, Logo, and Header Color are user-configurable at runtime (`DEC-0007`), maintaining separate branches is unnecessary. Consolidated on single branch `main` with deterministic synthetic captures (`scripts/generate-sample-fixtures.mjs`), vendored MIT Plotly.js under `third_party/plotly/`, universal channel role names (`Sabit / Gürültü Kanalı`, `Konum / Hareket Çıkışı`, `Genel Sinyal`), and automated Linux verification + Windows `--no-fixtures` Prod EXE builds and `v*` GitHub Releases in `.github/workflows/ci.yml` starting at `v0.9.0`.

## DEC-0009 — Dedicated Square Wave / Pulse Encoder channel role (`pulse`) isolated from analog ripple detectors
- Status: accepted
- Related: TASK-0013, REQ-0001, REQ-0004
- Last updated: 2026-11-20
- Reflected in: src/analysis/pulse.js, src/analysis/events.js, src/model/recording.js, src/model/profiles.js, src/i18n/translations.js, project-memory/SYSTEM.md

User-directed capability addition (2026-11-20). Added `CHANNEL_ROLES.PULSE = 'pulse'` (`Kare Dalga / Enkoder` / `Square Wave / Pulse Encoder`) with guarded bimodal auto-detection (`amplitudeV >= 1.8 V`, `railRatio >= 0.72`, `>= 4` Schmitt hysteresis edges) that never misclassifies analog Position sweeps or narrow Noise channels. `src/analysis/pulse.js` analyzes logic plateaus, missing pulses, narrow glitches, duty-cycle drift, edge-excluded interior plateau ringing (honoring monotonic `CH1/CH2 Tol`), dead/stuck frames, and dual-channel Quadrature A/B 90° phase strictly inside frame boundaries, feeds flat plateau-only ripple to the lower plot, and suppresses `mm` position conversion.

## DEC-0010 — WCAG luminance-adaptive Dark/Light Header Theme with subtle alpha-following thin logo contour
- Status: accepted
- Related: TASK-0015, DEC-0007, REQ-0006
- Last updated: 2026-11-20
- Reflected in: src/export/evidence-export.js, src/ui/styles.css, src/ui/template.html, src/ui/viewer.js, project-memory/SYSTEM.md

User-directed UX safeguard (2026-11-20). Selecting a header background color now derives a complete Dark or Light theme (`computeHeaderTheme(hexColor)`, WCAG sRGB relative luminance cutoff `L >= 0.34`) across topbar text, selects, tab pills, buttons, Settings preview, selectable vector A4 PDF banners, and canvas exports. A razor-thin alpha-following 4-way `0.6px` `drop-shadow` contour (`--header-logo-outline` / `--pr-logo-outline`, light on dark headers and dark on light headers) keeps same-color logos legible without adding a box frame unless the user opts into contrast backing.

## RISK-0001 — Reverse-engineered UNI-T REC layout and unverified acquisition overlap
- Status: active
- Related: REQ-0001, DEC-0002, TASK-0002
- Last updated: 2026-11-19

The 4,208,032-byte `.REC` structure and `step_V = V/div / 25` conversion were empirically verified on UNI-T UTD2152S-E captures. Other firmware revisions or oscilloscope models (e.g., Hantek DSO4072C) could use different offsets or scaling. Mitigation: strict structural guards in `rec-parser.js` reject unrecognized headers/scales with explicit error messages instead of silently misplotting.

## RISK-0002 — Heterogeneous step sizes or sensor families inside Group Average references
- Status: active
- Related: REQ-0005, DEC-0004, TASK-0008
- Last updated: 2026-11-19

Averaging saved references across a stroke bracket assumes similar oscilloscope vertical resolution (`stepMv`) and transducer series. Mixing 40 mV/LSB and 80 mV/LSB recordings or different sensor series shifts baseline medians. Mitigation: `evaluateAgainstReferenceProfile` surfaces explicit `[Not: farklı adım ...]` mismatch notes, and operators can select an individual reference record instead of the group average.

## RISK-0003 — Real bench capture fixtures excluded via deterministic synthetic generator
- Status: mitigated
- Related: TASK-0012, DEC-0008, REQ-0002
- Last updated: 2026-11-19

Resolved on 2026-11-19 by replacing raw capture fixtures with deterministic synthetic captures generated via `scripts/generate-sample-fixtures.mjs` and enforcing fixture-free `--no-fixtures` production builds in CI.

## TASK-0014 — Test and add verified Hantek oscilloscope file format support
- Status: proposed
- Related: REQ-0001, RISK-0001
- Last updated: 2026-11-20

### Context and planned scope
- Current verified intake covers UNI-T `.REC` binary recordings and `.CSV` physical-unit files; Hantek oscilloscopes (e.g., DSO4072C / DSO4000 series) have not been tested yet and are explicitly marked unverified in `README.md` and `docs/manual/oscilloscopes.js`.
- Next phase steps once real Hantek captures are available:
  1. Reverse-engineer and verify exact file headers, delimiters, voltage/timebase scaling, and single-channel vs simultaneous dual-channel export semantics.
  2. Never assume time alignment across separate A/B capture runs (`docs/manual/oscilloscopes.js` invariant).
  3. Implement dedicated parser module under `src/io/` with strict negative tests and update `docs/manual/oscilloscopes.js` + `README.md`.

## TASK-0013 — Design and implement Square Wave / Pulse Encoder analysis profile
- Status: completed
- Related: DEC-0009, REQ-0001, REQ-0004
- Last updated: 2026-11-20
- History: project-memory/HISTORY.md#task-0013--design-and-implement-square-wave--pulse-encoder-analysis-profile

## TASK-0015 — Upgrade Header Color picker to WCAG adaptive Dark/Light Header Theme with subtle alpha-following logo contour
- Status: completed
- Related: DEC-0010, DEC-0007, REQ-0006
- Last updated: 2026-11-20
- History: project-memory/HISTORY.md#task-0015--upgrade-header-color-picker-to-wcag-adaptive-darklight-header-theme-with-subtle-alpha-following-logo-contour

## TASK-0016 — Polish Brand-first Settings UX, offline HSV/EyeDropper/WinForms color picker, empty-recording report alert, and paginated A4 PDF layout
- Status: completed
- Related: DEC-0007, DEC-0010, REQ-0006
- Last updated: 2026-11-20
- History: project-memory/HISTORY.md#task-0016--polish-brand-first-settings-ux-offline-hsveyedropperwinforms-color-picker-empty-recording-report-alert-and-paginated-a4-pdf-layout

## TASK-0017 — Add Analog/Encoder signal mode toggle, coupled pulse channels, Alt Grafik label, and horizontal strip Encoder navigation
- Status: completed
- Related: DEC-0009, REQ-0001, REQ-0006
- Last updated: 2026-11-20
- History: project-memory/HISTORY.md#task-0017--add-analogencoder-signal-mode-toggle-coupled-pulse-channels-alt-grafik-label-and-horizontal-strip-encoder-navigation

## TASK-0018 — Release v1.0.0: unrestricted channel roles, A/B cursor pulse count, long-filename card overflow guard, scope docs, and Prod-EXE-only Release
- Status: completed
- Related: DEC-0008, DEC-0009, REQ-0001, REQ-0002, REQ-0006
- Last updated: 2026-11-20
- History: project-memory/HISTORY.md#task-0018--release-v100-unrestricted-channel-roles-ab-cursor-pulse-count-long-filename-card-overflow-guard-scope-docs-and-prod-exe-only-release

## TASK-0019 — Separate Analog (Stroke) vs Square Wave / Pulse Encoder healthy reference libraries & release v1.1.0
- Status: completed
- Related: DEC-0004, DEC-0005, DEC-0009, REQ-0005, REQ-0006
- Last updated: 2026-11-23
- History: project-memory/HISTORY.md#task-0019--separate-analog-stroke-vs-square-wave--pulse-encoder-healthy-reference-libraries--release-v110

## TASK-0020 — Add per-finding photo attachment with preset aspect-ratio crop/zoom editor & JPEG compression for A4 PDF reports
- Status: completed
- Related: DEC-0007, REQ-0002, REQ-0006
- Last updated: 2026-11-24
- History: project-memory/HISTORY.md#task-0020--add-per-finding-photo-attachment-with-preset-aspect-ratio-cropzoom-editor--jpeg-compression-for-a4-pdf-reports

## TASK-0021 — Explore direct PC-streaming oscilloscope and DAQ live acquisition adapter
- Status: proposed
- Related: DEC-0001, REQ-0001, REQ-0002
- Last updated: 2026-11-24

### Feasibility Research & Architecture Notes (2026-11-24)
- User-directed future roadmap exploration: evaluate connecting oscilloscopes or PC-streaming instruments directly to `Waveform Analyzer` instead of transferring files manually via USB flash drives.
- Architectural compatibility: Our WinForms + WebView2 host (`scripts/Launcher.cs`) already bridges binary payloads to the JS engine via `PostWebMessageAsJson` with zero local HTTP server (`DEC-0001`), so live/direct capture adapters can emit the exact canonical recording structure expected by `createRecordingSession()` while preserving 100% offline operation.
- Evaluated instrument classes and tradeoffs:
  1. **LAN SCPI over Raw TCP Socket (Zero extra Windows drivers):** Benchtop scopes with Ethernet (Rigol, Siglent, Keysight, Tektronix, LAN-capable UNI-T UPO) accept SCPI binary waveform commands (`:STOP`, `:WAV:FORM BYTE/WORD`, `:WAV:PRE?`, `:WAV:DATA?`) over native `.NET System.Net.Sockets.TcpClient` (ports 5555/5025). Preserves single-EXE zero-install simplicity; note that benchtop scopes still operate in block-mode (trigger → deep memory → binary transfer), not infinite gapless streaming.
  2. **USB SCPI / USBTMC (Budget USB-only bench scopes like UNI-T UTD2152 / Hantek DSO2000):** Requires Windows VISA runtime (`NI-VISA` / `Ivi.Visa`) or WinUSB/USBTMC framing; firmware SCPI dialects and memory-depth transfer speeds vary per model and must be validated against hardware.
  3. **True Gap-Free Continuous USB Streaming (PicoScope `ps2000a/3000a/4000a/5000a` SDK, Digilent WaveForms, or USB/Ethernet DAQ such as LabJack T4/T7 / NI-DAQmx):** Streams ADC samples continuously into PC RAM via native callback (`RunStreaming`) with zero inter-frame hardware dead time — solving `.REC` frame-gap limitations and enabling continuous full-stroke sweeps and exact mechanical encoder PPR/revolution verification. Requires optional dynamically loaded vendor DLLs so offline file-only users keep zero-install behavior.
  4. **Zero-Driver Watch Folder (`FileSystemWatcher`):** Lightweight bridge watching an export folder used by vendor PC software to auto-load newly saved `.REC`/`.CSV` files.
- **Automatic Live-Stream Recording (User-directed requirement, 2026-11-24):** While streaming live from a connected oscilloscope/DAQ device, the desktop host must automatically record the incoming raw waveform stream to local disk (lossless raw archive with timestamp/calibration metadata) so every test session is preserved automatically for later offline replay, auditability, and PDF reporting without requiring manual export steps.
- Invariant for future implementation: Any live/streaming intake must explicitly label whether timestamps/samples are verified gap-free continuous (`continuous: true`) versus block-triggered segmented captures (`continuous: false`) and never blur the two.

## TASK-0011 — Refine Report Builder, configurable Brand/Header settings, Auto-Fill, and selectable vector A4 PDF
- Status: completed
- Related: DEC-0007, REQ-0004, REQ-0006
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0011--refine-report-builder-configurable-brandheader-settings-auto-fill-and-selectable-vector-a4-pdf

## TASK-0012 — Consolidate single-branch generic Waveform Analyzer v0.9.0 with synthetic fixtures and CI Prod EXE release pipeline
- Status: completed
- Related: DEC-0008, RISK-0003, REQ-0002, REQ-0006
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0012--consolidate-single-branch-generic-waveform-analyzer-v090-with-synthetic-fixtures-and-ci-prod-exe-release-pipeline

## TASK-0001 — Remove local HTTP server and migrate desktop host to single-file WebView2 EXE
- Status: completed
- Related: DEC-0001, REQ-0001, REQ-0002
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0001--remove-local-http-server-and-migrate-desktop-host-to-single-file-webview2-exe

## TASK-0002 — Build adaptive multi-scale stability engine, event grouping, and Layer A/B/C scanner
- Status: completed
- Related: DEC-0002, REQ-0001, REQ-0003, RISK-0001
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0002--build-adaptive-multi-scale-stability-engine-event-grouping-and-layer-abc-scanner

## TASK-0003 — Implement three-tab workspace, modal settings, and exact proportional mouse interactions
- Status: completed
- Related: REQ-0001, REQ-0003
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0003--implement-three-tab-workspace-modal-settings-and-exact-proportional-mouse-interactions

## TASK-0004 — Add single-source bilingual user manual, scope test guides, and offline PNG/PDF evidence and report export
- Status: completed
- Related: REQ-0004, REQ-0006
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0004--add-single-source-bilingual-user-manual-scope-test-guides-and-offline-pngpdf-evidence-and-report-export

## TASK-0005 — Release v2.1.0 maintenance fixes and full TR/EN bilingual synchronization
- Status: completed
- Related: REQ-0004, REQ-0006
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0005--release-v210-maintenance-fixes-and-full-tren-bilingual-synchronization

## TASK-0006 — Simplify UI to shared Y axis, 10-div V/div, compact subbar controls, and HD layout
- Status: completed
- Related: REQ-0006
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0006--simplify-ui-to-shared-y-axis-10-div-vdiv-compact-subbar-controls-and-hd-layout

## TASK-0007 — Split independent CH1/CH2 auto thresholds, monotonic per-channel Tol, unified Findings, and 4 overlay toggles
- Status: completed
- Related: DEC-0003, REQ-0003
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0007--split-independent-ch1ch2-auto-thresholds-monotonic-per-channel-tol-unified-findings-and-4-overlay-toggles

## TASK-0008 — Build persistent 4-stroke-group reference library with batch JSON/JSONL import-export and inline .REC/.CSV confirmation
- Status: completed
- Related: DEC-0004, REQ-0005, RISK-0002
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0008--build-persistent-4-stroke-group-reference-library-with-batch-jsonjsonl-import-export-and-inline-reccsv-confirmation

## TASK-0009 — Streamline Tab 3 Recording Info with tolerance-aligned single-frame pagination and smart notable frame stepping
- Status: completed
- Related: DEC-0006, REQ-0003
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0009--streamline-tab-3-recording-info-with-tolerance-aligned-single-frame-pagination-and-smart-notable-frame-stepping

## TASK-0010 — Fix reference self-deviation via pure-math ceiling, enforce 4-digit integer Stroke inputs, and refine stroke bracket naming
- Status: completed
- Related: DEC-0005, REQ-0005
- Last updated: 2026-11-19
- History: project-memory/HISTORY.md#task-0010--fix-reference-self-deviation-via-pure-math-ceiling-enforce-4-digit-integer-stroke-inputs-and-refine-stroke-bracket-naming
