# Board

The short, canonical view of unfinished work.

Allowed task statuses: `proposed`, `active`, or `blocked`.

Each task requires: `Status`, `Priority`, `Owner`, `Related`, `Summary`, and `Acceptance`.

For shared repositories, prefer `Owner: @github-login` when the responsible GitHub identity is known. `Branch` and `Scope` are optional coordination fields: `Branch` names the task's working branch, and `Scope` is a comma-separated set of repository-relative file or directory prefixes. These fields expose likely parallel-work collisions; they do not lock files or grant repository permissions.

## TASK-0013 — Design and implement Square Wave / Pulse Encoder analysis profile
- Status: proposed
- Priority: medium
- Owner: @muisik
- Branch: main
- Scope: src/analysis/, src/i18n/translations.js, src/ui/, tests/run-tests.js
- Related: REQ-0001, REQ-0004
- Summary: Add a dedicated digital Square Wave / Pulse Encoder channel role and analyzer (high/low logic threshold estimation, rising/falling edge extraction, missing-pulse / period-jitter / duty-cycle anomaly detection, plateau ringing/overshoot measurement, and optional A/B quadrature 90-degree phase verification) without disturbing analog stability profiles.
- Acceptance: Synthetic square-wave and quadrature A/B encoder fixtures with injected missing pulses, duty-cycle drift, phase glitches, and plateau noise are detected accurately with zero false edge spikes on clean 5 V / 24 V pulse streams; `node scripts/verify.mjs` and browser smoke tests pass.

## TASK-0014 — Test and add verified Hantek oscilloscope file format support
- Status: proposed
- Priority: high
- Owner: @muisik
- Branch: main
- Scope: src/io/, docs/manual/oscilloscopes.js, tests/run-tests.js, README.md
- Related: REQ-0001, RISK-0001
- Summary: Inspect real Hantek oscilloscope captures (e.g., DSO4072C / DSO4000 CSV/waveform exports), verify headers, voltage/time scaling, and single- vs two-channel simultaneity, then implement a strict Hantek parser module with regression tests and update oscilloscope documentation status from pending to verified.
- Acceptance: Real Hantek capture formats parse deterministically with strict header/unit validation and zero silent guessing of unverified cross-channel alignment; regression tests and `node scripts/verify.mjs` pass; `docs/manual/oscilloscopes.js` and `README.md` reflect verified Hantek support.
