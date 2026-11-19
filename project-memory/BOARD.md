# Board

The short, canonical view of unfinished work.

Allowed task statuses: `proposed`, `active`, `blocked`.

Each task requires: `Status`, `Priority`, `Owner`, `Related`, `Summary`, and `Acceptance`.

For shared repositories, prefer `Owner: @github-login` when the responsible GitHub identity is known. `Branch` and `Scope` are optional coordination fields: `Branch` names the task's working branch, and `Scope` is a comma-separated set of repository-relative file or directory prefixes. These fields expose likely parallel-work collisions; they do not lock files or grant repository permissions.

## TASK-0011 — Refine Report Builder modal, frameless header logo, and PDF report branding
- Status: proposed
- Priority: high
- Owner: @muisik
- Branch: main
- Scope: src/export/evidence-export.js, src/ui/template.html, src/ui/styles.css, src/ui/viewer.js, src/i18n/translations.js
- Related: DEC-0007, REQ-0004, REQ-0006
- Summary: Finalize Report Builder modal fields/layout, add configurable frameless topbar logo and PDF report header branding, and align report sections (tolerances, active reference summary, product/serial metadata, limitations) with user direction.
- Acceptance: Topbar displays configurable frameless brand logo; PDF report header includes configurable branding and finalized metadata/tolerance/reference sections without duplicate Model/Serial text or wrapped footer buttons; `npm run verify`, `npm run build`, `npm run build:prod`, and `python tests/smoke-test.py` pass.

## TASK-0012 — Consolidate single-branch generic Waveform Analyzer v0.9.0 with synthetic fixtures and CI Prod EXE release pipeline
- Status: proposed
- Priority: medium
- Owner: @muisik
- Branch: main
- Scope: src/, docs/, scripts/, package.json
- Related: DEC-0008, RISK-0003, REQ-0002, REQ-0006
- Summary: Consolidate the generic Waveform Analyzer on `main` with universal channel terminology, synthetic test fixtures, vendored MIT Plotly.js, and automated CI production EXE releases.
- Acceptance: `main` runs end-to-end with synthetic fixtures and fixture-free `--no-fixtures` builds while preserving full parser, stability analysis, cursor, reference, and export capabilities; `npm run verify` passes.
