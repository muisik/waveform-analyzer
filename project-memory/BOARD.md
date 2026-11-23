# Board

The short, canonical view of unfinished work.

Allowed task statuses: `proposed`, `active`, or `blocked`.

Each task requires: `Status`, `Priority`, `Owner`, `Related`, `Summary`, and `Acceptance`.

For shared repositories, prefer `Owner: @github-login` when the responsible GitHub identity is known. `Branch` and `Scope` are optional coordination fields: `Branch` names the task's working branch, and `Scope` is a comma-separated set of repository-relative file or directory prefixes. These fields expose likely parallel-work collisions; they do not lock files or grant repository permissions.

## TASK-0014 — Test and add verified Hantek oscilloscope file format support
- Status: proposed
- Priority: high
- Owner: @muisik
- Branch: main
- Scope: src/io/, docs/manual/oscilloscopes.js, tests/run-tests.js, README.md
- Related: REQ-0001, RISK-0001
- Summary: Inspect real Hantek oscilloscope captures (e.g., DSO4072C / DSO4000 CSV/waveform exports), verify headers, voltage/time scaling, and single- vs two-channel simultaneity, then implement a strict Hantek parser module with regression tests and update oscilloscope documentation status from pending to verified.
- Acceptance: Real Hantek capture formats parse deterministically with strict header/unit validation and zero silent guessing of unverified cross-channel alignment; regression tests and `node scripts/verify.mjs` pass; `docs/manual/oscilloscopes.js` and `README.md` reflect verified Hantek support.

## TASK-0020 — Add per-finding photo attachment with preset aspect-ratio crop/zoom editor for A4 PDF reports
- Status: proposed
- Priority: medium
- Owner: @muisik
- Branch: main
- Scope: src/ui/template.html, src/ui/styles.css, src/ui/viewer.js, src/export/evidence-export.js, src/i18n/translations.js, tests/smoke-test.py
- Related: DEC-0007, REQ-0002, REQ-0006
- Summary: Allow technicians to attach a local photo (e.g., physical sensor track, connector, or encoder disc image) to each queued finding in the Report Builder, opening an offline interactive pan/zoom/crop modal locked to a small set of predefined layout-safe aspect-ratio presets (e.g., 16:9, 4:3, 1:1) so attached images embed cleanly into A4 PDF finding cards without breaking report geometry.
- Acceptance: Report Builder exposes per-finding image upload, interactive zoom/pan crop constrained to predefined aspect-ratio presets (100% offline canvas export, no external libraries), preview/remove controls, and consistent non-overflowing rendering inside `#printReportRoot` selectable A4 PDFs verified by `tests/smoke-test.py` and `node scripts/verify.mjs`.
