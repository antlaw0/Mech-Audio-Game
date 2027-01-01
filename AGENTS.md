# Codex Repository Instructions

These instructions apply to the entire repository.

## Session startup

Read this file and [SESSION_NOTES.md](SESSION_NOTES.md). Run `npm run task:status` to check freshness. Use `npm run task:context -- targeting` or another group in [PROJECT_INDEX.md](docs/PROJECT_INDEX.md). Read only relevant sections below the handoff in the authority list. Check actual source and local changes before editing, including untracked files. Search named symbols first. Exclude media, generated output, inventory snapshots, archives, captures and backups unless relevant.

## Authority order

1. The user's current explicit instructions.
2. `SESSION_NOTES.md` for the active task.
3. This file for repository operating rules.
4. `docs/TARGETING_SYSTEM.md` for the accepted targeting redesign and pilot-machine gameplay design (not current implementation status).
5. `AI_CONTEXT.md` for stable architecture and ownership.
6. `docs/CURRENT_STATE.md` for evidence-backed status.
7. `docs/ROADMAP.md` for milestone order.
8. Current source code and authored data as implementation truth.
9. Archived documents as historical context only.

Report conflicts instead of silently choosing an outdated document over current source.

## Branch and task discipline

- Begin ordinary work from an updated `dev` branch and use a short-lived task branch.
- Do not modify or merge `main` unless the task explicitly concerns a verified milestone promotion.
- One task must have one outcome, defined scope, acceptance criteria, and verification commands.
- Preserve unrelated local changes. Never reset, discard, or overwrite work merely to obtain a clean tree.
- Avoid broad cleanup, framework replacement, combat retuning, or unrelated refactoring during a feature or bug fix.

## Targeting redesign and local implementation

- Before targeting work, read relevant sections of `docs/TARGETING_SYSTEM.md`, `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`, `docs/FILE_OWNERSHIP.md`, and current source. Distinguish accepted future behavior from verified current behavior and proposals.
- The accepted direction is one integrated Manual Control / Target Lock system, not three independently maintained playtest variants. Preserve the old implementation through Git.
- The lock delegates orientation, not locomotion or normal firing. Directional aim bindings become subsystem navigation while locked; continuous weapon firing solutions replace player-managed tiers. Automation must obey physical constraints and audio-first requirements.
- T0 evidence is in `docs/TARGETING_T0_AUDIT.md`. Check the handoff for current approvals. Obtain Anthony’s approval for unresolved design rules and new phases.
- Historical stage-based instructions in the existing backlog or baseline documents describe legacy behavior, not requirements for the redesigned system. Update evidence-backed status only after verification.

## Authoritative data and calculations

- `packages/client/src/data/parts/parts.json` is the authoritative authored parts catalog.
- Never silently normalize, regenerate, delete, or overwrite authored catalog fields.
- Validation and verification must be read-only with respect to authored data.
- Use `packages/client/src/systems/parts/statResolver.ts` for resolved part values.
- Use `packages/client/src/systems/weight/mechWeight.ts` for weight states.
- Ground capacity comes from the equipped ground-mobility part's `ratedLoad`.
- Flight capacity comes from `liftCapacity`; never substitute it for `ratedLoad`.
- UI modules display authoritative or resolved values and must not create duplicate calculation systems.

## Runtime boundaries

- `packages/client/src/test-map/main.ts` is the composition root.
- Keep orchestration there, but put reusable calculations, state policies, DOM rendering, and lifecycle behavior in focused modules.
- Do not broadly rewrite `main.ts`; extract only the smallest coherent boundary required by the task.
- Avoid circular imports back into `main.ts`.
- Changes limited to UI must not casually refactor combat, audio, networking, or world simulation.

## Accessibility requirements

- Critical gameplay information must remain available through audio, speech, semantic HTML, and keyboard interaction.
- Do not require color, pointer use, visual meters, or visual inspection as the only interaction or test method.
- Avoid positive tabindex, announcement floods and ambiguous audio cues. Keep all actions keyboard operable.
- Preserve editable-control focus protection and predictable focus restoration.
- Every closing brace in new or modified TypeScript or JavaScript must have a trailing comment explaining what it closes.
- Test and diagnostic output must be understandable as plain text with NVDA.

## Debugging evidence ladder

1. Reproduce the failure.
2. Record exact expected and actual behavior.
3. Identify the responsible subsystem and authoritative data owner.
4. Add only diagnostics that distinguish plausible causes.
5. Prove the root cause.
6. Add a failing regression test where practical.
7. Apply the smallest focused fix.
8. Remove temporary diagnostics unless they retain operational value.
9. Run automated verification.
10. Perform the narrow manual regression check.

Do not make successive speculative edits across unrelated files.

## Required verification

- Iterate with `npm run test:focus -- <group-or-file>` or `npm run verify:changed`. During implementation: `npm run verify:quick`.
- Before commit or completion: `npm run verify`.
- For audio, browser, keyboard, NVDA, focus, and gameplay behavior, perform and record the relevant manual checks linked from `SESSION_NOTES.md`.
- Automated success must never be reported as manual gameplay or accessibility verification.

## Completion report

State:

- Exact files changed.
- Automated commands run and whether they passed.
- Manual checks completed.
- Manual checks Anthony still needs to perform.
- Known risks, failures, or deferred work.

## Permanent Windows development and playtesting rules

- Develop and debug directly in Anthony's local Windows repository. Preserve existing local work, including uncommitted changes and local commits.
- Run automated verification before handing off for playtesting. Report failures and distinguish automated results from manual checks.
- Use run.bat from the repository root for manual playtesting. Notify Anthony when the build is ready and wait for his feedback.
- Address and retest Anthony's playtest feedback before advancing to another implementation phase.
- Never push to GitHub without Anthony's explicit approval for the push.
