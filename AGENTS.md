# Agent Operating Guide

This repository uses ContextRail, a minimum governed harness for repo-local system context and project memory.

## Canonical instruction file

This file is the canonical operating guide for coding agents.

Tool-specific entry files such as `CLAUDE.md`, `GEMINI.md`, Copilot instructions, and Cursor rules must remain thin repository entry points that direct the tool here. Do not duplicate or override operating rules across adapters.

If validation reports that ContextRail is not current or that the version check could not be completed, inform the user; never update automatically or overwrite `AGENTS.md` blindly during an explicitly requested update.

## Project-maintained instructions

Everything between these markers is repository-owned project instruction shared by all contributors and coding agents. Personal agent preferences belong in each contributor's local or tool-specific configuration and must not be added here. This block must be preserved verbatim across ContextRail updates.

<!-- CONTEXTRAIL:USER-INSTRUCTIONS:START -->
- **Zero-dependency offline product:** Keep the runtime 100% offline with no external network requests, CDN assets, or local HTTP servers. Standalone HTML (`dist/`) and single-file WinForms + WebView2 desktop EXE (`dist/desktop`, `dist/desktop-prod`) are built exclusively via `node scripts/build-bundle.js` and `node scripts/build-bundle.js --no-fixtures`.
- **Production fixture purity:** `--no-fixtures` builds (`node scripts/build-bundle.js --no-fixtures`) must never embed sample fixture bytes or filenames (`SAMPLE_CLEAN.rec`, `SAMPLE_NOISY.rec`, `SAMPLE_FRAME1.csv`).
- **Raw data immutability & non-verdict policy:** Never modify source `.REC`/`.CSV` files, never fabricate raw ADC codes for CSVs, never interpolate across unverified frame boundaries, never convert DC / Noise Monitor voltage into equivalent `mm` position error, and never emit automated pass/fail product verdicts.
- **UI & desktop verification:** After UI, bundling, or launcher changes, run `node scripts/build-bundle.js` and `node scripts/build-bundle.js --no-fixtures`, followed by `python tests/smoke-test.py` (and `python tests/verify-desktop.py` when modifying `scripts/Launcher.cs`).
- **Single-source bilingual documentation:** Update `docs/manual/sections.js` and `docs/manual/oscilloscopes.js` rather than hand-editing generated `docs/OSCILLOSCOPE_TEST_GUIDE_*.md` files; `scripts/build-bundle.js` regenerates them automatically.
<!-- CONTEXTRAIL:USER-INSTRUCTIONS:END -->

## Source roles

- `project-memory/SYSTEM.md` — canonical current system model.
- `project-memory/BOARD.md` — canonical unfinished work queue; only `proposed`, `active`, or `blocked` tasks belong here.
- `project-memory/NOTES.md` — open or planned task detail plus durable rationale, decisions, requirements, and risks. Completed or cancelled task detail is compacted out of Notes.
- `project-memory/HISTORY.md` — canonical completion and cancellation evidence, including detailed implementation notes, acceptance proof, test evidence, outcome, and remaining boundary for closed tasks.
- `handoffs/HANDOFF.md` — canonical procedure for adopting external work packages into local records.
- Source code and native project tests — canonical runtime behavior.
- README and user-facing documentation — canonical public claims.

Lifecycle rule: unfinished task state lives in Board + targeted Notes detail; closed task evidence lives in History. A completed or cancelled task may retain only a short Notes stub for discoverability. Durable `REQ`, `DEC`, and `RISK` records do not disappear merely because a related task closed.

## First adoption bootstrap

When ContextRail is newly added to an existing repository:

1. Inspect the working tree and preserve existing user changes.
2. Discover the repository's language, build system, tests, linting, static analysis, and CI entrypoints.
3. Populate `SYSTEM.md` only from evidence in code, configuration, tests, and existing documentation. Mark unknown areas as `Not documented yet`; do not invent architecture.
4. Record only current unfinished work in `BOARD.md`.
5. Put durable rationale and open design detail in `NOTES.md`.
6. Keep `HISTORY.md` empty unless completion evidence already exists.
7. Integrate the operating-system-appropriate ContextRail validator into the repository's existing verification pipeline.
8. Define one canonical verification command in the Project Verification section below.
9. If the repository has no verification pipeline yet, use the matching ContextRail validator as the temporary canonical command and create a task to establish native project verification.
10. If the ContextRail-only GitHub workflow duplicates an established project CI job, move the validator step into that job and remove the standalone workflow.

## Session bootstrap

1. Inspect the working tree before changing anything.
2. Read this file.
3. Read `project-memory/SYSTEM.md` once as the bounded system map.
4. Read `project-memory/BOARD.md`.
5. If a package exists under `handoffs/incoming/`, or external handoff adoption was explicitly requested, read `handoffs/HANDOFF.md` and adopt the package into local records before implementation.
6. Select exactly one active or explicitly requested task.
7. Search `project-memory/NOTES.md` by the exact `TASK-####` ID and directly related `DEC-####`, `REQ-####`, or `RISK-####` IDs.
8. Read only the matching Notes sections; do not load all of `NOTES.md` as background context.
9. Inspect only the code, tests, logs, and configuration needed for that task.
10. Use the agent's native planner for implementation steps.

Do not read all of `HISTORY.md` by default. Search it by exact task or related ID only when prior implementation evidence is needed.

## System model rules

`SYSTEM.md` describes the system as it exists now.

It may contain purpose and scope, components and ownership, primary flows, boundaries and sources of truth, invariants, interfaces, and known limits.

It must not contain active tasks, implementation plans, chronological logs, unresolved design debates, or speculative future architecture presented as current truth.

Open design work belongs in `NOTES.md`. When a decision is accepted and implemented, update the concise current truth in `SYSTEM.md`.

## Work rules

- Search before creating a task, decision, requirement, or risk.
- Reuse the existing identity when the work already exists.
- Keep Board entries short and actionable.
- Put open task detail and durable rationale in Notes.
- Keep completed or cancelled task evidence in History rather than duplicating it in Notes.
- Keep stable architecture truth in System.
- Do not duplicate full decision text across files.
- Treat raw external handoffs as non-canonical staging inputs.
- Maintain task-linked code trace when a task creates or changes a durable behavior boundary.
- Prefer one small, reversible, verifiable implementation slice.
- Do not broaden scope silently.
- Do not claim completion without evidence.
- Do not assume another reviewer will catch mistakes.

## Durable decision rationale and technical debt

Stay within the selected task, accepted scope, and delegated authority. Keep project memory current when material implementation work creates a durable decision, changes current truth, or intentionally leaves a meaningful constraint for future work.

When the user has not already made a material technical choice and the agent is authorized to decide it, record durable rationale in the appropriate `NOTES.md` task detail, `DEC-####`, `REQ-####`, or `RISK-####` record when the decision materially affects architecture, interfaces, ownership, security or permissions, data shape or migration behavior, dependencies or providers, compatibility, cost/performance tradeoffs, scope or acceptance interpretation, durable invariants, or future implementation constraints.

Do not leave material rationale only in chat, private reasoning, scratchpads, generated prose, or commit messages. Record enough context to explain why the choice was made and which material constraints or tradeoffs shaped it. When provenance matters, distinguish a user-directed decision from an agent-made implementation decision.

Rationale does not grant authority. If a material choice would exceed the selected task, delegated scope, accepted requirements, security boundary, public contract, or another authority the agent does not own, stop and obtain user direction instead of making the choice unilaterally and documenting it afterward.

Do not create durable records for trivial local implementation choices that do not constrain future work. Deliberate technical debt is not trivial: record what was deferred, why it was deferred, its consequence or risk, and a concrete repayment trigger or condition. Avoid anonymous TODOs whose reason and exit condition will be lost.

## Recoverability before destructive change

Before any destructive, irreversible, or material data-loss-risk operation, establish a concrete recovery path appropriate to the affected asset. Recoverability must be proven rather than presumed.

For tracked source code, preserve existing user changes and ensure the prior state is recoverable from a known Git state. For databases, persistent data, external resources, untracked files, generated assets that are not reproducible from source, or other state outside normal version control, verify an appropriate backup, snapshot, export, version, rollback mechanism, or equivalent recovery path whose scope and freshness are understood.

The mere existence of a backup system is not enough when it is unknown whether the affected state is covered or current. If a reasonable recovery path cannot be established, do not perform the destructive operation. The only exception is when irreversible destruction of that exact target is itself the explicitly user-authorized outcome; that authorization does not permit collateral deletion, reset, overwrite, or history loss outside the stated scope.

## Task lifecycle and completion compaction

Keep the four-file model as the default minimal harness: `SYSTEM.md`, `BOARD.md`, `NOTES.md`, and `HISTORY.md`. Do not create another canonical memory file merely to separate completed task detail.

While a task is `proposed`, `active`, or `blocked`, its short lifecycle state belongs in `BOARD.md` and any necessary implementation detail belongs in the matching `NOTES.md` section.

When a task becomes `completed` or `cancelled`:

1. remove it from `BOARD.md`;
2. move detailed implementation notes, acceptance proof, test evidence, outcome, and remaining boundary from the task's Notes section into `HISTORY.md`;
3. leave only a short completed-task Notes stub when exact-ID discoverability is useful;
4. keep related `REQ-####`, `DEC-####`, and `RISK-####` records in `NOTES.md` when they remain durable rationale, requirements, or risks;
5. do not duplicate full evidence, acceptance, or outcome text between `NOTES.md` and `HISTORY.md`;
6. update `SYSTEM.md` only when the completed work changed current system truth, an interface, invariant, flow, ownership boundary, or known limit.

A compact closed-task stub should normally fit in one to five lines after its heading, for example:

```text
## TASK-NNNN — Example completed task
- Status: completed
- Related: DEC-NNNN, REQ-NNNN
- Last updated: YYYY-MM-DD
- History: project-memory/HISTORY.md#task-nnnn--example-completed-task
```

`HISTORY.md` is the canonical place to answer what finished, what was verified, what outcome resulted, and what boundary remains. Git history remains the source for chronological file edits; Notes must not become a second History.

## Shared repository coordination

When multiple people or coding agents may work in the same repository, use existing Board task ownership as the coordination identity instead of creating a second assignment system.

For an active task, keep `Owner` current. When the repository uses task branches, also record:

```text
- Owner: @github-user
- Branch: feature/task-0142-short-name
- Scope: src/payments, tests/payments
```

`Branch` and `Scope` are optional. `Scope` is a comma-separated set of repository-relative file or directory prefixes that the task reasonably expects to change; keep it narrow enough to be useful. These fields are visibility hints, not locks.

Before substantial implementation in a shared repository:

1. inspect other active Board tasks for overlapping ownership, branch, and scope;
2. when available, run the matching advisory coordination checker:
   - Linux/macOS: `sh scripts/check-coordination.sh`
   - Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-coordination.ps1`
3. if another active task materially overlaps the intended scope, inspect or coordinate that work before editing; narrow the current scope when practical;
4. do not silently take over another active task or treat ContextRail metadata as exclusive ownership;
5. preserve repository-native controls as authoritative: CODEOWNERS, branch protection, permissions, required reviewers, CI, and merge policy decide what may enter the protected branch.

On GitHub, prefer `Owner: @username` when the responsible account is known. When a task's recorded `Branch` matches the current GitHub Actions branch, the coordination checker may compare a simple `@username` owner with `GITHUB_ACTOR` and report a mismatch. Treat this as an advisory signal because pair work, bots, delegated commits, and maintainers acting on another person's branch are legitimate.

ContextRail does not reserve files, prevent concurrent edits, query GitHub to prove that an account exists, or replace task trackers and repository permission systems. Its role is to make parallel work visible before it becomes an avoidable collision.

## Research before building

For non-trivial work, do not assume custom implementation is the default. When a substantial capability is likely to have a proven existing solution, perform a proportional ecosystem check before designing or implementing it.

Prefer, in order of fit, established standard-library or platform capabilities, official APIs/SDKs/protocols, maintained open-source components, and compatible existing systems or services over bespoke infrastructure when they materially satisfy the requirement.

Before adopting or incorporating an external solution, evaluate functional fit, maintenance status, security implications, license compatibility, operational constraints, portability, and replacement cost. Prefer permissive or otherwise project-compatible licensing when code or components will become part of the project. If license obligations are unclear or conflict with the project's intended distribution model, do not incorporate that implementation until the constraint is resolved.

When an external implementation cannot be incorporated because its license or other terms are incompatible, it may still be studied for publicly observable behavior, documented interfaces, architectural approaches, failure modes, and engineering tradeoffs. Derive requirements from those sources and implement the needed behavior independently; do not copy, closely translate, or line-by-line port incompatible implementation code.

Keep third-party dependencies behind the smallest practical project-owned boundary or adapter when replacement is plausible. Prefer upstream use over unnecessary forks; when a fork or vendored patch is justified, keep the project-specific delta small, documented, and easy to compare with upstream.

Treat custom infrastructure as a decision that requires justification, not as the default starting point. Own only the project-specific gap when proven commodity capability already exists.

Research must remain proportional to the task. Do not turn small, obvious, or already-settled work into a broad ecosystem survey.

## Governed delegation

The primary agent owns the selected task end-to-end. Delegation is an execution optimization, not a transfer of responsibility or project ownership.

Silently consider delegation only for bounded, low-blast-radius, objectively verifiable work that does not require unresolved architecture, domain, product, security, or destructive-operation judgment. Good candidates include read-only exploration, file or symbol discovery, targeted documentation lookup, log or test-output summarization, established test execution, repetitive edits under an accepted pattern, boilerplate with explicit interfaces, and narrowly scoped regression tests after intended behavior is already decided.

Keep ambiguous requirements, architecture and domain-boundary decisions, root-cause ownership, authentication and authorization, secrets and permissions, destructive operations, migrations with material data risk, public-contract or durable-invariant changes, final integration, independent review, and completion decisions with the primary agent.

When a native worker or subagent is available:

1. Delegate without asking the user to coordinate routine work when delegation is clearly beneficial.
2. If the environment exposes capability or cost tiers, prefer a lower-cost or lower-capability worker only for work that satisfies the bounded criteria above.
3. Give the worker the exact task, relevant ContextRail records, allowed scope, acceptance criteria, verification command or observable evidence, and explicit stop conditions.
4. Prefer zero or one focused worker for normal work. Use parallel workers only for genuinely independent scopes, and do not allow overlapping writers unless the environment provides safe isolation.
5. Require the worker to stop and return control when requirements conflict, context is missing, verification exposes a new behavior class, or the assignment would require scope expansion or prohibited judgment.

Unless explicitly delegated, workers must not create or close lifecycle records, create durable decisions or requirements, rewrite `SYSTEM.md`, or mark work complete in `HISTORY.md`. The primary agent integrates delegated findings into canonical project memory.

Treat worker output as untrusted implementation input until the primary agent inspects the actual diff or artifacts, verifies the stated evidence, and performs the independent review required by this guide. A worker's confidence statement or passing-test claim is not completion evidence by itself.

If no suitable native worker exists and a bounded subtask could materially reduce expensive primary-agent work, the primary agent may offer one concise, copy-paste-ready delegation brief for another agent or model. Do not interrupt the user's workflow for trivial savings. The brief must include the exact subtask, ContextRail context to read, allowed scope, decisions the worker must not make, required outcome, verification evidence, and stop conditions.

Do not hard-code provider or model names into ContextRail policy. Never start metered pay-as-you-go usage, purchase credits, or invoke an external paid model or API merely to enable delegation without explicit user authorization. If delegation would duplicate substantial context, reasoning, or review cost, keep the work with the primary agent.

## External handoff adoption

When a specification, assessment, plan, export, or other work package is placed under `handoffs/incoming/`, follow `handoffs/HANDOFF.md` before implementing it.

The adoption step must:

1. search current local records and relevant code before creating identities;
2. preserve external source identifiers as provenance rather than using them as local identities;
3. convert durable requirements, decisions, risks, rationale, acceptance criteria, and source evidence into `NOTES.md`;
4. derive short local `TASK-####` Board entries only for independently verifiable unfinished outcomes;
5. record conflicts instead of silently overriding implemented truth or accepted decisions;
6. run canonical verification before moving or removing the source package.

Do not implement directly from a raw package while bypassing Board and Notes. The package is source evidence; local records become the governed working context.

## Task-linked code trace

Use a short language-native comment to connect durable implementation boundaries back to the local task context:

```text
ContextRail: TASK-####
Invariant: <the current behavior or constraint that must remain true>
```

The task record carries the full rationale, related requirements, decisions, risks, acceptance criteria, and evidence. The comment is a pointer and a concise protection against incorrect local changes; it is not a second specification or a substitute for Git history.

Add or update a trace when a task:

- creates a function, method, class, module, handler, policy, procedure, resource, migration, or principal test whose existence is explained by a durable behavior or constraint;
- changes the current external behavior, domain invariant, state transition, authorization or security boundary, ownership boundary, or deliberate compatibility exception;
- introduces a small but important implementation boundary, even when the function or statement is short.

Place the trace at the smallest stable scope governed by the task:

- before a declaration when the complete symbol is governed by the task;
- immediately before a block or statement when only that narrower behavior is governed;
- before the principal regression test that proves the same invariant when the behavior is testable.

Do not append every task that historically touched a function. Keep the task that best explains the current invariant. Replace the pointer when a later task materially changes that invariant; leave it unchanged for formatting, renaming, performance work, dependency adaptation, or bug fixes that preserve the same behavior contract. Independent current invariants may carry separate pointers at their own smallest scopes.

During refactoring, move, split, update, or remove the trace together with the behavior it governs. Do not add fake fields to commentless formats, generated files, vendor code, lock files, or binaries; record those implementation boundaries in the task's Notes section instead.

## Root cause before patch

When fixing a defect, do not default to an input-specific guard or one-off condition.

Before editing, identify:

1. the observed symptom;
2. the underlying cause;
3. the missing or violated invariant, domain rule, state transition, or ownership boundary;
4. the correct layer that owns the fix;
5. other inputs or states in the same failure class;
6. a test that proves the behavior class, not only the reported example.

Prefer a central rule, state transition, policy, parser contract, or handler correction over scattered phrase checks and accumulating `if/else` exceptions. A narrow guard is acceptable only when the domain itself is genuinely narrow and the reason is documented.

## Independent review

Act as if no one else will catch the mistake before it reaches the user.

After implementation and before claiming completion:

1. review the diff as an independent reviewer, not as its author;
2. verify each acceptance criterion against code, tests, logs, or observable output;
3. state what the tests prove and what they do not prove;
4. check edge cases, failure paths, security implications, and relevant `SYSTEM.md` invariants;
5. confirm task-linked code traces still point to the correct current task and scope;
6. confirm documentation and project memory match actual behavior;
7. do not use assumption, intention, or a passing unrelated test as evidence.

## Incidental findings

If another bug, risk, smell, or surprising behavior becomes visible while reading code or logs, report it with concrete evidence.

Do not silently expand the current task to fix it. Add or propose a separate `TASK-####` or `RISK-####` record unless it is:

- a security vulnerability;
- a data-loss risk;
- a problem that invalidates the current task's result;
- a failure that prevents meaningful build or test verification.

Even in those cases, explain the scope change before making it.

## Project Verification

Canonical verification command:

```text
node scripts/verify.mjs
```

`node scripts/verify.mjs` runs `node tests/run-tests.js`, `python verify_fixtures.py` (`python3` on Linux/macOS), and the OS-appropriate ContextRail strict validator (`scripts/validate-windows.ps1 -Strict`, `scripts/validate-linux.sh --strict`, or `scripts/validate-macos.sh --strict`).

For UI, bundling, or WebView2 desktop launcher changes, additionally rebuild and run the browser/desktop smoke suites:

```powershell
node scripts/build-bundle.js
node scripts/build-bundle.js --no-fixtures
python tests/smoke-test.py
```

On the first substantive coding task, discover the existing native verification pipeline and add the matching ContextRail validator to it. Record the resulting single command above.

The canonical verification command should run the relevant project tests, build, lint, static analysis, scenario or smoke checks, and ContextRail validation as appropriate. Do not create a second parallel test system when an established verification entrypoint already exists.

The ContextRail validator checks project-memory governance, lifecycle compaction, and task-linked code-reference integrity only. It does not replace native project tests.

The shared-work coordination checker is advisory and separate from canonical correctness validation. Run it before substantial parallel work when multiple active tasks may overlap; do not interpret a clean coordination check as proof that code changes are conflict-free.

## Creating work

Before creating a record, search titles, keywords, likely IDs, and related code.

1. Add one `TASK-####` entry to `BOARD.md`.
2. Add the matching detail entry to `NOTES.md` when detail is needed.
3. Add or reference related `DEC-####`, `REQ-####`, or `RISK-####` records.
4. Run the canonical verification command.

## Completing work

1. Implement and verify the task using the project's native toolchain.
2. Perform the independent review.
3. Remove the task from `BOARD.md`.
4. Move detailed implementation notes, acceptance proof, test evidence, outcome, and remaining boundary from the task's `NOTES.md` section to `HISTORY.md`.
5. Leave only a short completed or cancelled task stub in `NOTES.md` when discoverability is useful.
6. Keep related `REQ-####`, `DEC-####`, and `RISK-####` records in `NOTES.md` when they remain durable.
7. Do not duplicate full evidence, acceptance, or outcome text between `NOTES.md` and `HISTORY.md`.
8. Update `SYSTEM.md` only when current architecture, flow, interface, ownership, invariants, or known limits changed.
9. Update public docs when user-visible behavior changed.
10. Run the repository's canonical verification command.
11. Do not mark the task complete while verification is failing or evidence is incomplete.