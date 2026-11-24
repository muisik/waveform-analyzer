# History

The canonical record of completed or cancelled tasks and their completion evidence.

Allowed task statuses: `completed`, `cancelled`.

Each record requires `Status`, `Related`, `Evidence`, and `Outcome`. Completed tasks require `Completed: YYYY-MM-DD`; cancelled tasks require `Cancelled: YYYY-MM-DD`.

Detailed implementation notes, acceptance proof, test evidence, outcome, and any remaining boundary for completed or cancelled work belong here rather than being duplicated in `NOTES.md`.

## TASK-0001 — Remove local HTTP server and migrate desktop host to single-file WebView2 EXE
- Status: completed
- Completed: 2026-11-16
- Related: DEC-0001, REQ-0001, REQ-0002
- Evidence: Commits `abca4fe`, `ad5f5c3`, `00badc7`; `scripts/Launcher.cs` + `scripts/build-bundle.js` verified via `tests/verify-desktop.py` (isolated single-file EXE opened in native WebView2 with 0 open TCP ports, working drag-drop/CLI file loading, and clean `WM_CLOSE`).
- Outcome: Replaced the legacy `TcpListener` HTTP desktop launcher with a hardened single-file WinForms + WebView2 x64 EXE (`dist/desktop` and `--no-fixtures` `dist/desktop-prod`). Managed WebView2 DLLs load from RAM via `AssemblyResolve`, native `WebView2Loader.dll` verifies SHA-256 into `%LOCALAPPDATA%\WaveformAnalyzer\native\`, and DevTools/context-menus/status bar are disabled in end-user mode.
- Remaining boundary: Requires Windows `.NET Framework 4.x` (`csc.exe`) and local `vendor/webview2/pkg` SDK at build time.

## TASK-0002 — Build adaptive multi-scale stability engine, event grouping, and Layer A/B/C scanner
- Status: completed
- Completed: 2026-11-16
- Related: DEC-0002, REQ-0001, REQ-0003, RISK-0001
- Evidence: Commit `532e1dc`; `node tests/run-tests.js` (fixture regression, negative parser tests, synthetic signal suite, 3.2M-sample 1,000-frame benchmark) and `python verify_fixtures.py` (SHA-256 + 3,200-sample CSV cross-check within `1e-9 V`).
- Outcome: Implemented modular binary `.REC` and `.CSV` parsers preserving raw codes and `validFrameCount`, quadratic-detrended `W=64` block variation metrics, multi-scale `W=16/64/256` adaptive scanner (`Noise Kanalı` / `Cetvel Çıkışı`), baseline-return event clustering, true physical ADC saturation deviation, and Layer A/B/C evaluation architecture.
- Remaining boundary: `.REC` format offsets remain empirically reverse-engineered for UNI-T UTD2152S-E (`RISK-0001`).

## TASK-0003 — Implement three-tab workspace, modal settings, and exact proportional mouse interactions
- Status: completed
- Completed: 2026-11-16
- Related: REQ-0001, REQ-0003
- Evidence: Commit `b97a1ad`; verified by `python tests/smoke-test.py` W3C pointer/wheel tests (exact inverse `1/1.2 <-> 1.2` cursor-centered zoom, `Shift+Wheel` X-only, `Ctrl+Wheel` Y-only, middle-drag pan without triggering box zoom, left-drag box zoom, double-click full reset).
- Outcome: Delivered single-window 3-tab layout (`İnceleme` / `Bulgular` / `Kayıt Bilgileri`), modal Settings preserving active viewport/zoom, and oscilloscope-grade mouse/keyboard interactions with fullscreen support.
- Remaining boundary: Subsequent simplification rounds refined subbar controls and Tab 3 pagination (`TASK-0006`, `TASK-0009`).

## TASK-0004 — Add single-source bilingual user manual, scope test guides, and offline PNG/PDF evidence and report export
- Status: completed
- Completed: 2026-11-16
- Related: REQ-0004, REQ-0006
- Evidence: Commits `a54267c`, `0fdbf94`, `2fad66d`, `a90431e`; `node tests/run-tests.js` position/spatial-grouping/PDF/evidence tests and `tests/smoke-test.py` Help & Report modal tests.
- Outcome: Built single-source `docs/manual/` compiler feeding both in-app offline Help modal and generated `docs/OSCILLOSCOPE_TEST_GUIDE_TR.md` / `_EN.md`; implemented robust intra-frame Theil-Sen/IRLS stroke position estimation, horizontal Stroke Inspection Map with unmeasured gray spans, spatial repeat clustering, zero-dependency PDF 1.4 writer (`src/export/pdf-writer.js`), high-DPI PNG/1-page evidence export, and semi-automatic multi-section A4 Inspection Report PDF builder.
- Remaining boundary: Report modal branding, configurable logo placement, and final field set are tracked in `TASK-0011`.

## TASK-0005 — Release v2.1.0 maintenance fixes and full TR/EN bilingual synchronization
- Status: completed
- Completed: 2026-11-16
- Related: REQ-0004, REQ-0006
- Evidence: Commits `b57ceca`, `45d8935`; verified via `node tests/run-tests.js` canonical metric parity, stationary-wiper pass count, provisional-span separation, and TR/EN session relocalization tests plus `python tests/smoke-test.py`.
- Outcome: Enforced identical canonical metrics across Main Screen, Evidence PNG, and PDF Report (`SAMPLE_NOISY` CH1 `120/200/600 mV`), prevented false pass counts on stationary wiper recordings, clearly distinguished provisional observed spans from verified `Vmin–Vmax`, purged stale `dist/` root EXEs, hardened V/div and middle-mouse pan, and unified full TR/EN localization across UI, plots, reports, and manual.
- Remaining boundary: Secondary modal language switchers were later removed in `TASK-0006`.

## TASK-0006 — Simplify UI to shared Y axis, 10-div V/div, compact subbar controls, and HD layout
- Status: completed
- Completed: 2026-11-18
- Related: REQ-0006
- Evidence: Commits `f5273f7`, `aae4b79`, `8fc51be`, `44c4ce9`, `aae951e`, `f1437b3`, `1155002`, `dd6afc2`; verified via `python tests/smoke-test.py` across HD/FHD viewports.
- Outcome: Consolidated upper waveform onto one shared auto-fitting Y axis with 10-div `V/div` display scaling, fixed Plotly HTML hover formatting, moved 3 main tabs to topbar center and `Dosya Aç` to topbar right alongside icon-only `?` Help, Globe+Flag language dropdown, and icon-only Fullscreen, removed secondary Help/Report modal language switchers, moved `Oto:` outside sensitivity dropdown with faded `Manuel` override indicator, upgraded inline Stroke/Tol `↵ / Set / ✓ / ✕` icons, introduced single-flip `Tanım: Dalgalanma/Sıçrama` toggle, and fixed `button.active-mode:hover` contrast.
- Remaining boundary: Configurable topbar logo & brand theme settings tracked in `TASK-0011`.

## TASK-0007 — Split independent CH1/CH2 auto thresholds, monotonic per-channel Tol, unified Findings, and 4 overlay toggles
- Status: completed
- Completed: 2026-11-18
- Related: DEC-0003, REQ-0003
- Evidence: Commit `d8f78d6`; `node tests/run-tests.js` monotonicity test across `1..900 mV`, CH1/CH2 isolation test (`SAMPLE_CLEAN` omits fake 160 mV baseline noise), and `python tests/smoke-test.py`.
- Outcome: Separated `toleranceMvCh1` and `toleranceMvCh2` with fixed-pool deterministic NMS ensuring monotonic finding counts; derived CH1 and CH2 automatic thresholds independently from each channel's own distribution; unified red automatic findings, purple reference deviations, and gold manual marks in Tab 2 Findings with source filters and conditional verdict controls (free-text notes only for auto/reference, full verdict+delete for manual marks); added 4 independent plot overlay legend toggles (`Şüpheliler`, `Referanslar`, `İşaretler`, `Kare Sınırları`) and synchronized stroke position readouts on both channels' A/B cursors.
- Remaining boundary: None for Layer A/C detection; Layer B self-deviation math was refined in `TASK-0010`.

## TASK-0008 — Build persistent 4-stroke-group reference library with batch JSON/JSONL import-export and inline .REC/.CSV confirmation
- Status: completed
- Completed: 2026-11-19
- Related: DEC-0004, REQ-0005, RISK-0002
- Evidence: Commits `523a186`, `8bdf08d`, `c271a10`; `node tests/run-tests.js`, `python tests/smoke-test.py` (including empty-session explicit error feedback, inline `.rec` confirmation card, active save, group accordion counts, and batch JSON export/import), and `scripts/Launcher.cs` `references.json` persistence check.
- Outcome: Implemented 4 collapsible stroke accordions (`0 – 300 mm`, `301 – 500 mm`, `501 – 1250 mm`, `1251 mm ve Üstü`) with group median averages, per-row inline Rename/Export/Delete, mandatory Stroke enforcement, explicit `#refActiveSessionBar` status and non-silent empty-session error feedback, inline Name + Stroke confirmation card (`#refPendingImportCard`) for single/multi `.REC`/`.CSV` imports, batch JSON/JSONL auto-import/export, and persistent desktop `%LOCALAPPDATA%\WaveformAnalyzer\references.json` storage.
- Remaining boundary: Operators should group compatible sensor series/step sizes when using Group Average (`RISK-0002`).

## TASK-0009 — Streamline Tab 3 Recording Info with tolerance-aligned single-frame pagination and smart notable frame stepping
- Status: completed
- Completed: 2026-11-19
- Related: DEC-0006, REQ-0003
- Evidence: Commits `99848a7`, `8bdf08d`, `50fc424`; `node tests/run-tests.js` (`Tab 3 getNotableFindingBlocks & isNotable` suite verifying `SAMPLE_NOISY` `Tol=600 mV` -> `[31]`/`#1543`, `Tol=700 mV` -> `[]`) and `python tests/smoke-test.py` pagination + clean-frame auto-skip verification.
- Outcome: Removed `convBadge` and unused side panels from Tab 3 while preserving the 5 recording summary cards; replaced hardcoded `2.2×step / 3 LSB` notable heuristics with active `candidateScan.findings` + `CH1/CH2 Tol` filtering (`getSampleNeighborhood`, `getNotableFindingBlocks`, `getNotableFrameIndices`); removed `◀ Blok / Blok ▶` and `◀ Sapmalı / Sapmalı ▶` buttons in favor of single-frame 64-row bottom-right numbered pagination (`#samplePagination`) and clean-frame auto-skipping on `◀ Kare / Kare ▶` when `Yalnızca yüksek sapmalı örnekler` is checked.
- Remaining boundary: None.

## TASK-0010 — Fix reference self-deviation via pure-math ceiling, enforce 4-digit integer Stroke inputs, and refine stroke bracket naming
- Status: completed
- Completed: 2026-11-19
- Related: DEC-0005, REQ-0005
- Evidence: Commits `50fc424`, `42998c3`, `c271a10`; `node tests/run-tests.js` (30/30 suites including `SAMPLE_CLEAN` vs `SAMPLE_CLEAN` = `0`, `SAMPLE_NOISY` vs `SAMPLE_NOISY` = `0`, `SAMPLE_NOISY` vs `SAMPLE_CLEAN` >= 1 reference findings without any fingerprint bypass), `python verify_fixtures.py` PASS, `python tests/smoke-test.py` (5/5 suites including `400,5.2abc` -> `4005` sanitization), and headless Edge visual inspection.
- Outcome: Fixed Layer B Noise metric parity (`rawP90Mv` vs `rawP90Mv`) and stored reference `maxRawP90Mv` / `maxQuadP90Mv` ceilings with `+1.25×stepMv` quantization margin, removing all self-reference fingerprint bypass logic; removed datalist and number spinner arrows across Stroke fields and enforced strict 4-digit integer (`0–9`) input; updated the top stroke bracket label to `1251 mm ve Üstü`.
- Remaining boundary: User requested adding configurable frameless topbar logo and brand/report headers (`TASK-0011`).

## TASK-0011 — Refine Report Builder, configurable Brand/Header settings, Auto-Fill, and selectable vector A4 PDF
- Status: completed
- Completed: 2026-11-19
- Related: DEC-0007, REQ-0004, REQ-0006
- Evidence: `node tests/run-tests.js` (30/30 suites including unified `modelSerialPart` and `brand` report metadata), `python tests/smoke-test.py` (5/5 suites verifying Settings Brand company name / frameless SVG logo / header color swatch, Report Builder Auto-Fill on empty open, single-line `.modal-footer` buttons, unified `Model / Seri`, and headless Edge `Page.printToPDF` vector PDF with `/Font` + `/ToUnicode` selectable UTF-8 text), and `python tests/verify-desktop.py` verifying native desktop WebView2 `CoreWebView2.PrintToPdfAsync` (496 KB selectable PDF output).
- Outcome: Added Settings Group 3 (`3. Marka ve Rapor Başlığı` / `3. Brand & Report Header`) for Company Name, frameless PNG/SVG Logo upload (`20–36 px` height slider, optional name next to logo, optional light backing), and Header/Report Color picker persisted in `brand.json` / `localStorage`; merged duplicate `Model: X · Seri: X` into single `Model / Seri: X` driving `XXXXX_Teknik_Rapor_TR.pdf` / `XXXXX_Technical_Report_EN.pdf`; fixed `.modal-footer` button wrapping; added automatic finding/classification/note population when opening Report Builder (`✨ Bulguları Otomatik Doldur`); built continuous-flow selectable vector A4 report renderer (`#printReportRoot`, right-aligned non-clipping stroke map ticks, compact ~3 finding cards/page) powered by WebView2 `PrintToPdfAsync` on desktop and `window.print()` in standalone HTML.
- Remaining boundary: Standalone browser HTML mode relies on the browser's built-in "Save as PDF" print target when outside the desktop EXE.

## TASK-0012 — Consolidate single-branch generic Waveform Analyzer v0.9.0 with synthetic fixtures and CI Prod EXE release pipeline
- Status: completed
- Completed: 2026-11-19
- Related: DEC-0008, RISK-0003, REQ-0002, REQ-0006
- Evidence: `node scripts/generate-sample-fixtures.mjs` + `python verify_fixtures.py` PASS, `node scripts/build-bundle.js` & `--no-fixtures` builds (`Waveform_Analyzer.html` / `Waveform_Analyzer.exe`), `node scripts/verify.mjs` (30/30 tests + strict ContextRail 0 errors / 0 warnings), `python tests/smoke-test.py` (zero `SAMPLE_*` fixture leak in prod HTML), and `python tests/verify-desktop.py` (isolated single-file EXE + 0 TCP ports + clean `WM_CLOSE`).
- Outcome: Consolidated onto single generic branch `main` at `v0.9.0`; extracted MIT Plotly.js v3.3.1 to `third_party/plotly/`; added deterministic synthetic fixtures (`SAMPLE_CLEAN.rec`, `SAMPLE_NOISY.rec`, `SAMPLE_FRAME1.csv`); renamed channel roles to universal terminology (`Sabit / Gürültü Kanalı`, `Konum / Hareket Çıkışı`, `Genel Sinyal` / `DC / Noise Monitor`, `Position / Motion Output`, `Generic Signal`); updated single-source bilingual manual and build artifacts to generic `Waveform Analyzer`; replaced standalone memory workflow with unified `.github/workflows/ci.yml` running Linux verification + Windows `--no-fixtures` Prod EXE build and automatic `v*` GitHub Release publishing.
- Remaining boundary: Verified Hantek oscilloscope intake tracked as `TASK-0014` on `BOARD.md`; digital square-wave / pulse encoder profile completed in `TASK-0013` below.

## TASK-0013 — Design and implement Square Wave / Pulse Encoder analysis profile
- Status: completed
- Completed: 2026-11-20
- Related: DEC-0009, REQ-0001, REQ-0004
- Evidence: `node scripts/verify.mjs` (32/32 unit suites including dedicated clean 5 V A/B quadrature 0-false-finding check, 24 V 6-fault isolation check, monotonic `CH1 Tol (mV)` suppression, suppressed `mm` conversion, and TR <-> EN pulse re-localization), `node scripts/generate-demo-samples.mjs` (12 synthetic `.REC` samples verifying all 10 analog captures stay `noise/wiper` while Samples 11–12 auto-detect `pulse/pulse`), and `python tests/smoke-test.py` (Pulse role option, 24 V sample upload, digital summary strip, 6-finding badge, and `--no-fixtures` purity).
- Outcome: Created `src/analysis/pulse.js` (`detectPulseWaveformCandidate`, `analyzePulseChannel`, `analyzeQuadratureAB`, `formatPulseFindingReason`) and wired `CHANNEL_ROLES.PULSE = 'pulse'` (`Kare Dalga / Enkoder` / `Square Wave / Pulse Encoder`) through `src/analysis/events.js`, `src/model/recording.js`, `src/model/profiles.js`, `src/export/evidence-export.js`, `src/i18n/translations.js`, `src/ui/template.html`, `src/ui/viewer.js`, and `scripts/build-bundle.js`. Detects missing pulses (`pulse_missing`), narrow glitches (`pulse_glitch`), duty-cycle drift (`pulse_duty_drift`), edge-excluded plateau ringing (`pulse_plateau_noise`), dead/stuck frames (`pulse_stuck_level`), and dual-channel Quadrature A/B 90° phase mismatches (`pulse_quadrature_phase`) strictly inside frame boundaries, plots clean plateau-only ripple on the lower axis, suppresses `mm` conversion, and ships 2 ready-to-try GitHub-only pulse samples (`samples/11..12`).
- Remaining boundary: Index Z-pulse correlation and frequency-domain FFT jitter spectra remain outside current scope.

## TASK-0015 — Upgrade Header Color picker to WCAG adaptive Dark/Light Header Theme with subtle alpha-following logo contour
- Status: completed
- Completed: 2026-11-20
- Related: DEC-0010, DEC-0007, REQ-0006
- Evidence: `node scripts/verify.mjs` (Suite 32 WCAG luminance dark/light palette & hairline logo contour unit checks), `python tests/smoke-test.py` (live `#ffffff` light vs `#1e3a8a` dark header theme switching, `--header-text`, `#brandThemeModeBadge`, and `--header-logo-outline` assertions), and headless Edge visual screenshot inspection of light/dark headers with matching-color SVG logos.
- Outcome: Added `computeHeaderTheme(hexColor)` (`L >= 0.34` WCAG sRGB relative-luminance cutoff) in `src/export/evidence-export.js` driving complete CSS custom property palettes (`--header-*` and `--pr-header-*`) across `.scope-topbar`, tabs, dropdowns, Settings preview `#brandHeaderPreview`, selectable vector A4 PDF banners, and canvas exports. Added light corporate theme swatches (`#e2e8f0`, `#ffffff`), live `Koyu Tema / Açık Tema` (`Dark Theme / Light Theme`) indicator badge `#brandThemeModeBadge`, and a razor-thin 4-way `0.6px` alpha-following `drop-shadow` contour on `.brand-logo` and `.pr-logo-img` (disabled automatically when optional solid contrast backing is checked).
- Remaining boundary: Plot waveform channel colors (`CH1` blue / `CH2` amber) remain fixed for visual consistency across reports.

## TASK-0016 — Polish Brand-first Settings UX, offline HSV/EyeDropper/WinForms color picker, empty-recording report alert, and paginated A4 PDF layout
- Status: completed
- Completed: 2026-11-20
- Related: DEC-0007, DEC-0010, REQ-0006
- Evidence: `node scripts/verify.mjs` (33/33 unit suites including provisional Wiper `equivText` and `Stroke not set` parity test + ContextRail 0 errors / 0 warnings), `python tests/smoke-test.py` (Group 1 Brand ordering, preserved `Waveform Analyzer` title alongside company name, offline HSV/HEX color picker popover, empty-recording `#reportModalAlert` in fixture-free prod HTML, unnumbered PDF headings, `Sonuç ve Değerlendirme`, `Rapor Sonu` closing rule, and `@page counter(page) / counter(pages)`), `python tests/verify-desktop.py` (rebuilt `Launcher.cs` with `pick-color` WinForms `ColorDialog` & `0.52 in` PDF footer margin), and rendered screenshot + multi-page PDF page-render visual inspection.
- Outcome: Reordered Settings modal so `1. Marka ve Rapor Teması` (`1. Brand & Report Theme`) leads ahead of `2. Kanal Rolleri` and `3. Sağlam Referans Profilleri`; kept `Waveform Analyzer` permanently visible beside optional Company Name (`<Company> | Waveform Analyzer`); aligned Logo Height slider beside the live header preview and placed both shortened checkboxes on a single row; replaced WebView2-broken native `<input type="color">` with an offline 2D HSV/HEX/EyeDropper popover plus WinForms `ColorDialog` bridge (`pick-color`) in `scripts/Launcher.cs`; surfaced clear bilingual empty-recording alerts (`#reportModalAlert`) in Report Builder when no file is loaded; fixed Wiper `Equiv. Position` to use `provisionalRange` (or explicit `Strok girilmedi` / `Stroke not set`); and polished A4 PDF spacing, taller overview plot (`620 px` / `92 mm`), unnumbered section titles (`#1`/`#2` findings only), `Sonuç ve Değerlendirme` heading, `Rapor Sonu` closing rule, and per-page `Sayfa X / Y` (`Page X / Y`) footers.
- Remaining boundary: Browser `window.print()` users on legacy non-Chromium engines may fall back to browser-managed page footers if CSS `@page` margin boxes are unsupported.

## TASK-0017 — Add Analog/Encoder signal mode toggle, coupled pulse channels, Alt Grafik label, and horizontal strip Encoder navigation
- Status: completed
- Completed: 2026-11-20
- Related: DEC-0009, REQ-0001, REQ-0006
- Evidence: `node scripts/verify.mjs` (34/34 unit suites including Suite 34 verifying `setSignalMode`, coupled `setChannelRole`/`setChannelRoles` across Analog REC, CSV, and Pulse REC without ever producing half-pulse states + `getLowerModeMeta('pulse_plateau')` TR/EN parity + ContextRail 0 errors / 0 warnings), `python tests/smoke-test.py` (5/5 browser E2E suites verifying `Mod: Analog`/`Mod: Enkoder` placement left of `Alt Grafik:`/`Lower Plot:`, Settings CH1<->CH2 pulse coupling, auto-switch on 24 V pulse sample, locked single `Alt Grafik: Plato (mV)` control, Encoder plain-Wheel X-only zoom, W3C left-drag full-height horizontal time-strip X-only zoom, AND unlocked `Ctrl+Wheel`, `5 V/div`, `Auto Y`, and Middle-drag Pan), and headless Edge visual inspection of Analog subbar, Encoder full view, and mid-drag horizontal strip curtain.
- Outcome: Renamed lower-plot toggle prefix from `Tanım:` to `Alt Grafik:` (`Lower Plot:` in EN); added global `Mod: Analog ↔ Mod: Enkoder` (`Mode: Analog ↔ Encoder`) flip toggle (`#signalModeToggleBtn`) immediately left of `#lowerModeToggleBtn` that auto-switches on file load and toggles freely for any `.REC`/`.CSV`; enforced strict coupled `pulse/pulse` channel pairing in auto-suggestion (`src/analysis/events.js`), session setters (`setChannelRole`, `setChannelRoles`, `setSignalMode` in `src/model/recording.js`), and Settings role dropdowns; locked `#lowerModeToggleBtn` to a single `Plato (mV)` / `Plateau (mV)` state with `Mantık Platosu Dalgalanması` caption in Encoder mode while preserving dual `Dalgalanma ↔ Sıçrama` in Analog mode; added `5 V/div` and `10 V/div` display scales for 24 V HTL encoders; and adapted Encoder mode default plot interactions to horizontal X-only Wheel zoom and full-height horizontal time-strip Left-drag selection (`yaxis.fixedrange: pulseMode`) with live `#mouseHint` updates while keeping `Ctrl+Wheel`, `Shift+Wheel`, `Auto Y`, `V/div`, and Middle-drag Pan completely unlocked.
- Remaining boundary: None for dual-channel Analog/Encoder mode navigation; Hantek capture support remains tracked under `TASK-0014`.

## TASK-0018 — Release v1.0.0: unrestricted channel roles, A/B cursor pulse count, long-filename card overflow guard, scope docs, and Prod-EXE-only Release
- Status: completed
- Completed: 2026-11-20
- Related: DEC-0008, DEC-0009, REQ-0001, REQ-0002, REQ-0006
- Evidence: `node scripts/verify.mjs` (34/34 unit suites verifying independent CH1/CH2 pulse+analog roles, exact intra-frame/cross-frame A/B cursor pulse counts, Evidence cursor delta formatting + fixture parity + ContextRail 0 errors / 0 warnings), `python tests/smoke-test.py` (5/5 browser E2E suites verifying unrestricted Settings CH1/CH2 dropdowns, live `#cursorReadout` pulse count, zero `.metric` overflow on long unbroken filenames in Tab 3, and `--no-fixtures` purity), `python tests/verify-desktop.py` (rebuilt `v1.0.0.0` WinForms + WebView2 EXE), visual screenshot verification of Tab 3 and A/B cursor pulse readout, and GitHub Actions `v1.0.0` Release publishing `Waveform_Analyzer_v1.0.0_win-x64.exe`.
- Outcome: Removed forced two-channel `pulse` coupling in `src/analysis/events.js`, `src/model/recording.js`, and `src/ui/viewer.js` so users can freely mix Pulse + Analog channels while `Mod: Analog ↔ Enkoder` governs plot navigation and `Alt Grafik:` locks to `Plato (mV)` only when both channels are `pulse`; added `countPulseEdgesInRange` (`src/analysis/pulse.js`) & `session.countPulsesInRange` displaying hysteresis-validated A–B cursor pulse counts (honestly flagging multi-frame sums) in `#cursorReadout` and Evidence exports; fixed Tab 3 `.metric` and modal/PDF long-filename overflow via `min-width: 0; overflow-wrap: anywhere; word-break: break-word` + full `title` tooltips; documented explicit in-scope/out-of-scope physical boundaries (including `.REC` segmented frame limits vs deep-memory `.CSV`) in `README.md` and `docs/manual/sections.js`; bumped version to `1.0.0` (`package.json`, `Launcher.cs`, `build-bundle.js`, `pdf-writer.js`, manual); and updated `.github/workflows/ci.yml` so GitHub Releases attach strictly the single-file Prod EXE (`Waveform_Analyzer_<tag>_win-x64.exe`) with SHA-256 checksum in release notes.
- Remaining boundary: Hantek oscilloscope format verification remains proposed under `TASK-0014` pending real capture files.

## TASK-0019 — Separate Analog (Stroke) vs Square Wave / Pulse Encoder healthy reference libraries & release v1.1.0
- Status: completed
- Completed: 2026-11-23
- Related: DEC-0004, DEC-0005, DEC-0009, REQ-0005, REQ-0006
- Evidence: `node scripts/verify.mjs` (35/35 unit suites including Suite 35 verifying stroke-free pulse reference creation, pure-math self-reference invariance on 5 V & 24 V pulse recordings, purple Layer B plateau-overshoot detection vs clean pulse reference, `kind_mismatch` cross-category guard, pulse group median averaging, mixed Analog+Pulse batch JSON roundtrip, legacy Analog JSON compatibility & TR/EN Layer B localization + fixture parity + ContextRail 0 errors / 0 warnings), `python tests/smoke-test.py` (5/5 browser E2E suites verifying auto-opening Encoder reference tab, hidden mandatory stroke field, saving active 24 V encoder reference, importing 5 V encoder `.rec` with stroke-free confirmation card, 2-record Encoder Group Average, isolated Analog 4-accordion tab, and purple Layer B deviation rows in Tab 2), `python tests/verify-desktop.py` (`v1.1.0.0` single-file WebView2 EXE), visual screenshot inspection of the 2-tab Reference Library, and GitHub Actions `v1.1.0` Prod-EXE-only Release.
- Outcome: Extended `src/model/profiles.js` (`REFERENCE_KINDS`, `PULSE_REF_GROUP_ID`, `getReferenceProfileKind`, `formatPulseVoltageClass`, `pulseStats` extraction/aggregation, pure-math Layer B pulse rail amplitude / duty / plateau ripple comparison & localized `plateauBlocks` purple deviation detection with explicit `kind_mismatch` cross-category guard), wired `pulseBlocks` in `src/analysis/events.js` and TR/EN Layer B re-localization in `src/i18n/translations.js`, and added the 2-category segmented tab bar (`Analog / Cetvel (Strok Grupları)` | `Kare Dalga / Enkoder`) in Settings Section 3 (`src/ui/template.html`, `src/ui/styles.css`, `src/ui/viewer.js`) that auto-selects on active recording type, hides mandatory Stroke for Encoder saves/imports, preserves 100% backward compatibility with existing `references.json` files, bumped app/EXE/manual version to `v1.1.0`, and logged future Report photo cropper requirement as `TASK-0020` on `BOARD.md`.
- Remaining boundary: Hantek capture support (`TASK-0014`) and per-finding report photo attachment/cropper (`TASK-0020`) remain proposed on `BOARD.md`.

## TASK-0020 — Add per-finding photo attachment with preset aspect-ratio crop/zoom editor & JPEG compression for A4 PDF reports
- Status: completed
- Completed: 2026-11-23
- Related: DEC-0007, REQ-0002, REQ-0006
- Evidence: `node scripts/verify.mjs` (36/36 unit suites including Suite 36 verifying `computeCropSourceRect` preset ratio preservation & clamping across `4:3`/`16:9`/`1:1`, 4 rotations, extreme pan/zoom, `normalizeFindingPhoto` security filtering, and report model photo sanitization + fixture parity + ContextRail 0 errors / 0 warnings), `python tests/smoke-test.py` (5/5 browser E2E suites uploading a real 1200×900 PNG into Finding #1, confirming zero compression dropdown & 3 side-by-side preset buttons, exercising `4:3`/`16:9`/`1:1` (`1040×780`, `1120×630`, `840×840`), zoom, 90° rotation, caption, thumbnail preview, full-width stacked `.pr-finding-card.has-photo .pr-finding-photo-band` rendering in `#printReportRoot`, and selectable Chromium `Page.printToPDF` + fallback canvas PDF), `python tests/verify-desktop.py` (`v1.2.0.0` single-file WebView2 EXE), visual screenshot & rendered PDF inspection of the simplified Crop Modal, stacked A4 PDF layout, Page 1 print table header fix, and 12-page illustrated Turkish user guide + 2 example reports (`docs/user-guide/`), plus GitHub Actions `v1.2.0` Prod-EXE-only Release.
- Outcome: Created zero-dependency `src/export/photo-crop.js` (`PHOTO_CROP_PRESETS` `4:3` `1040×780` / `16:9` `1120×630` / `1:1` `840×840`, automatic low-loss balanced JPEG compression `q=0.86`, min quality `0.68`, soft ceiling `≤240 KB`, `computeCropSourceRect`, `renderCroppedPhotoToCanvas`, `exportCompressedCroppedPhoto`, `normalizeFindingPhoto`) bundled via `scripts/build-bundle.js`; built streamlined offline `#photoCropModalBackdrop` in Report Builder with 3 side-by-side preset buttons (with inline ratio-frame icons, zero dropdowns), drag-to-pan, mouse-wheel/slider zoom (`1×–5×`), 90° rotation, rule-of-thirds overlay, live byte-savings badge, optional caption, `✓ Tamam` confirmation, and per-finding thumbnail/re-crop/replace/remove controls keeping full-res originals cleanly in session memory (`URL.revokeObjectURL` on cleanup); rendered attached photos stacked cleanly beneath full-width zoomed waveform plots (preserving full plot readability while fitting 2 photo findings per A4 page) inside both selectable vector A4 PDF (`renderPrintableReportInto`, also fixing `.pr-stability-table th` print sticky positioning) and legacy canvas PDF fallback (`generateInspectionReportPdfBlob`); published illustrated Turkish user guide & example A4 PDF reports under `docs/user-guide/`; logged researched live PC-streaming scope roadmap as `TASK-0021`; and bumped release version to `v1.2.0`.
- Remaining boundary: Hantek oscilloscope file support (`TASK-0014`, pending real capture files) and future live PC-streaming device integration (`TASK-0021`) remain proposed on `BOARD.md`.
