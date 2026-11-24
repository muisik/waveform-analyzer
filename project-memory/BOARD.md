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

## TASK-0021 — Explore direct PC-streaming oscilloscope and DAQ live acquisition adapter
- Status: proposed
- Priority: medium
- Owner: @muisik
- Branch: main
- Scope: scripts/Launcher.cs, src/io/, src/model/recording.js, src/ui/viewer.js, README.md
- Related: DEC-0001, REQ-0001, REQ-0002
- Summary: Design an optional offline acquisition bridge inside the WinForms/WebView2 desktop host (`Launcher.cs`) supporting zero-driver LAN SCPI binary block pulls (`TcpClient`) and/or continuous gap-free USB streaming devices (e.g., PicoScope SDK / LabJack / USBTMC via dynamic DLL adapter) plus optional watch-folder auto-load, automatically recording raw streamed captures to local disk in real time while feeding canonical recording objects directly into `createRecordingSession()`.
- Acceptance: Selected target hardware protocol is verified end-to-end offline with zero local HTTP server, automatic lossless local raw capture recording during live streaming, explicit distinction between continuous gap-free streams and block-mode triggers, no regression to zero-install standalone file mode, and full unit + desktop verification passing.
