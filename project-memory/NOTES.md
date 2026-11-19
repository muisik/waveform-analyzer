# Notes

Open or planned task detail, durable rationale, decisions, requirements, risks, source provenance, and implementation context.

Search by exact `TASK-####`, `DEC-####`, `REQ-####`, or `RISK-####` ID. Do not read this file in full by default. Each record requires `Status`, `Related`, and `Last updated`.

Accepted decisions should also identify where the resulting current truth is reflected.

When a task is completed or cancelled, detailed implementation notes, acceptance proof, test evidence, outcome, and remaining boundary move to `HISTORY.md`. Keep only a short Notes stub when discoverability is useful. Durable `DEC`, `REQ`, and `RISK` records remain here when they still explain current or future work.

## REQ-0001 — Preserve raw waveform bytes, frame boundaries, and calibration provenance
- Status: accepted
- Related: TASK-0001, TASK-0002, DEC-0002, RISK-0001
- Last updated: 2026-11-19

Initial architecture requirement (2026-11-16). Source `.REC`/`.CSV` files must remain immutable; `validFrameCount` must strictly bound parsed `.REC` frames so stale bank slots (e.g., `SAMPLE_NOISY.rec` slots 37–75) are ignored; raw ADC codes must never be fabricated for CSV files; display scaling (`V/div`) must stay isolated from calibration and data values; intra-frame analytics and plots must never interpolate across unverified frame gaps.

## REQ-0002 — Fully offline standalone HTML and single-file desktop EXE with fixture-free production mode
- Status: accepted
- Related: TASK-0001, TASK-0012, DEC-0001, RISK-0003
- Last updated: 2026-11-19

Offline-first packaging requirement (2026-11-16). No files leave the local machine; no local HTTP/TCP server or external browser launch is permitted in the desktop EXE; Plotly.js (with MIT license preserved), WebView2 assemblies, bilingual manual, and UI assets embed offline. Production `--no-fixtures` builds must embed zero sample `.rec`/`.csv` bytes or filenames.

## REQ-0003 — Independent per-channel CH1/CH2 detection, monotonic tolerance thresholds, and unified findings
- Status: accepted
- Related: TASK-0002, TASK-0007, TASK-0009, DEC-0003, DEC-0006
- Last updated: 2026-11-19

User-directed requirement (2026-11-18). Noise and Position Output channels have distinct physical noise floors and must derive independent automatic thresholds from their own data. Explicit `CH1 Tol (mV)` and `CH2 Tol (mV)` must evaluate per channel monotonically (raising a threshold never increases finding count). Automatic findings (red), healthy-reference deviations (purple), and manual marks (gold) appear in one unified Findings table and toggle independently via plot legend pills.

## REQ-0004 — Non-verdict engineering inspection and Position-Output-only stroke estimation
- Status: accepted
- Related: TASK-0004, TASK-0005, TASK-0011, DEC-0007
- Last updated: 2026-11-19

Engineering inspection policy (2026-11-16). The software must never emit automated pass/fail warranty decisions; report technician evaluation defaults to `"Değerlendirme yapılmadı"` / `"Not evaluated"`. Stroke `%` and equivalent `mm` fluctuations apply exclusively to Position Output (`wiper`), never Noise Monitor voltage. Unmeasured stroke intervals render gray and are never assumed healthy; inferred min–max spans without explicit `Vmin–Vmax` carry provisional-span styling.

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

Replaced the legacy `TcpListener` HTTP launcher with a self-contained WinForms + WebView2 executable (`csc.exe` x64). Embedded HTML is served purely from RAM via `WebResourceRequested` (avoiding the 2 MB `NavigateToString` cap), managed WebView2 DLLs load via `AssemblyResolve`, and native `WebView2Loader.dll` extracts with SHA-256 verification to `%LOCALAPPDATA%\WaveformAnalyzer\native\`. File bytes, saves, and reference storage pass over `PostWebMessageAsJson`, eliminating firewall prompts and open TCP ports.

## DEC-0002 — Use nominal frame-sequence X axis with null breaks instead of overlap trimming
- Status: accepted
- Related: TASK-0002, REQ-0001, RISK-0001
- Last updated: 2026-11-19
- Reflected in: src/time/nominal-axis.js, project-memory/SYSTEM.md

Empirical REC timestamp deltas (~397 ms) differ from nominal 500 ms frame spans (~103 ms apparent overlap), and earlier prototype overlap trimming (v0.3) produced artificial spikes. Frames are placed sequentially on a clearly labeled nominal recording axis separated by `null` breaks, preserving 100% of raw samples and exposing raw uint64 REC timestamps separately in hover/inspector details.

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

User-directed engineering decision (2026-11-19). Comparing a recording to its own healthy reference previously triggered false purple deviations because Noise profiles stored detrended `p95P90Mv` while checking raw `rawP90Mv` against `1.3 * P95` (ignoring the top 5% normal tail and `+1 LSB` ADC steps). Rather than patching with a same-file fingerprint skip, Layer B compares identical metrics (`rawP90Mv` for Noise, `quadP90Mv` for Wiper) and stores reference `maxRawP90Mv` / `maxQuadP90Mv`, setting the deviation threshold to `max(refP95 * 1.45, refP95 + max(stepMv * 1.25, 60), refMaxP90 * 1.05, refBaseFloor + 60, 60)`. Identical signals naturally yield zero deviations without any bypass.

## DEC-0006 — Single-frame paginated Tab 3 inspector with tolerance-driven notable frame stepping
- Status: accepted
- Related: TASK-0009, REQ-0003
- Last updated: 2026-11-19
- Reflected in: src/model/recording.js, src/ui/viewer.js, src/ui/template.html, project-memory/SYSTEM.md

User-directed UX simplification (2026-11-19). Removed `◀ Blok / Blok ▶` and `◀ Sapmalı / Sapmalı ▶` buttons; each frame (`1600` samples) renders as a single unit with 64-row bottom-right numbered pagination. `isNotable` aligns strictly with active `CH1/CH2 Tol` or Auto findings; toggling `Yalnızca yüksek sapmalı örnekler` automatically skips clean frames and converts `◀ Kare / Kare ▶` into flagged-frame navigation.

## DEC-0007 — Configurable topbar logo and PDF report branding
- Status: proposed
- Related: TASK-0011, REQ-0006
- Last updated: 2026-11-19

User-directed product decision (2026-11-19): support runtime configurable frameless topbar logo and customizable PDF inspection report header branding alongside final Report Builder adjustments.

## DEC-0008 — Single-branch generic release and runtime branding strategy
- Status: proposed
- Related: TASK-0012, RISK-0003, REQ-0002
- Last updated: 2026-11-19

Keep branding and domain defaults isolated behind runtime configuration so a single `main` branch serves general oscilloscope analysis without separate custom forks.

## RISK-0001 — Reverse-engineered UNI-T REC layout and unverified acquisition overlap
- Status: active
- Related: REQ-0001, DEC-0002, TASK-0002
- Last updated: 2026-11-19

The 4,208,032-byte `.REC` structure and `step_V = V/div / 25` conversion are verified only on `SAMPLE_CLEAN.rec`, `SAMPLE_NOISY.rec`, and `SAMPLE_FRAME1.csv` (UNI-T UTD2152S-E). Other firmware revisions or oscilloscope models (e.g., Hantek DSO4072C) could use different offsets or scaling. Mitigation: strict structural guards in `rec-parser.js` reject unrecognized headers/scales with explicit error messages instead of silently misplotting.

## RISK-0002 — Heterogeneous step sizes or sensor families inside Group Average references
- Status: active
- Related: REQ-0005, DEC-0004, TASK-0008
- Last updated: 2026-11-19

Averaging saved references across a stroke bracket assumes similar oscilloscope vertical resolution (`stepMv`) and transducer series. Mixing 40 mV/LSB and 80 mV/LSB recordings or different resistance tracks shifts baseline medians. Mitigation: `evaluateAgainstReferenceProfile` surfaces explicit `[Not: farklı adım ...]` mismatch notes, and operators can select an individual reference record instead of the group average.

## RISK-0003 — Real bench capture fixtures must stay out of public repository and production builds
- Status: active
- Related: TASK-0012, DEC-0008, REQ-0002
- Last updated: 2026-11-19

Regression fixtures for public distribution must be generated deterministically via `scripts/generate-sample-fixtures.mjs` rather than committing raw bench capture binaries, and `--no-fixtures` production builds must embed zero fixture payloads.

## TASK-0011 — Refine Report Builder modal, frameless header logo, and PDF report branding
- Status: proposed
- Related: DEC-0007, REQ-0004, REQ-0006
- Last updated: 2026-11-19

### Context and planned scope
- Support frameless runtime brand logo rendering directly on the header (`src/ui/styles.css`, `src/ui/template.html`).
- Embed configurable brand logo into inspection report headers in `src/export/evidence-export.js`.
- Fix observed modal/PDF polish gaps awaiting user confirmation:
  - Duplicate `Model: SAMPLE_NOISY · Seri: SAMPLE_NOISY` summary text when product model field is unset.
  - Wrapped `PDF Rapor Oluştur` / `Kapat` buttons in `.modal-footer` caused by long disclaimer text.
  - Optional addition of active `CH1/CH2 Tol`, active Layer B reference profile summary, customer/case fields, and final limitations box length per user feedback.

## TASK-0012 — Consolidate single-branch generic Waveform Analyzer v0.9.0 with synthetic fixtures and CI Prod EXE release pipeline
- Status: proposed
- Related: DEC-0008, RISK-0003, REQ-0002, REQ-0006
- Last updated: 2026-11-19

### Context and planned scope
- Complete configurable branding and report builder polish (`TASK-0011`).
- Keep branding and domain defaults (app title, logo, universal channel roles, stroke brackets, report header) runtime-configurable on a single `main` branch.
- Address `RISK-0003` before any public repository exposure.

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
