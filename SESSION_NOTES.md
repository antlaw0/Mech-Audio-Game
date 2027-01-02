# Local development handoff

Branch: audit/d0-d1-ui
Base: ffce9bf48be6832d101e31cf81a422484fb42576
Snapshot: 3ea5170b331e06f0

## Approved scope

D1.5 implemented locally. See the D1.5 results in the pause audit. Local dependency repair c70ccd6 and baseline 6764201. See [results](docs/CURRENT_STATE.md#11-return-to-development-smoke-test) and [pause audit](docs/PAUSE_UI_AUDIT.md). B1 fixed in browser checks. Next is D1.6 integration of inventory, map, objectives, controls and options. Garage now lives under Developer Tools. B2 and B3 corrected. B4 and live checks remain open.

## Evidence and remaining work

- Anthony reported passing the Phase 2 Windows playtest as instructed, including diagnostic export, NVDA, console use, missile warnings, resume and sustained fire. This covers the Phase 2 branch build. The [integrated dev baseline](docs/D0_BASELINE.md) is separate. Isolated scenarios do not load live world presets. Facility and mission scenarios remain open.
- Phase 3 tooling and benchmark results live in the [project index](docs/PROJECT_INDEX.md). Run `npm run task:context -- weapons` or `npm run task:brief -- test weapons "Preserve servo windows"`. Keep automatic model delegation off. Only the Qwen formatting sample passed.
- Phase 3 quick and full checks passed, including 99 compiled modules, 41 parts and 24 test files. Focused weapons and tooling checks passed. All 28 pre-change reload comparisons matched. Headless Chrome passed the test map smoke check with stubbed playback.
- Phase 3 audio retest passed. Anthony confirmed hearing minigun fire and working reloads after the follow-up. Quick and full verification passed 25 test files and 100 runtime modules. Isolated Chrome confirmed loop recovery, release cancellation and consistent reload timing.
- FPS remains unconfirmed on Anthony’s setup. The isolated test recorded a 127 ms gap after equipping, before firing. If symptoms recur, use diagnostics.export weapons for frame-gap, burst and loop-restart evidence.
- Phase 3 ends the planned infrastructure sequence. Anthony confirmed targeting and keypad switching on the integrated baseline. Detailed NVDA, focus, and lock-loss checks remain open.
- T3 projectile prediction now matches horizontal ballistic speed in both control modes. The crossing regression failed before the fix and the five focused targeting files passed afterward. Test moving and elevated targets with a projectile weapon in run.bat. Compare manual and locked shots, cover and subsystem hits.
- T3 damage routing passed focused tests. A melee swing previously hit through a wall. It now checks obstruction and vertical reach. Direct hits use physical component impacts. Melee and guided missile blasts retain hull damage. Tests cover manual selection clearing, range, repeated lethal hits, melee facing and cover, and missile splash at 20/60/120 FPS.
- Anthony reported the tested gameplay seemed fine except for overly forgiving aim and pistol damage. He did not test explosions near enemies. No blanket manual acceptance.
- T3 balance pass remains local. Regressions reproduced off-axis redirection and tightening beyond effective range. Both passed after fixes. See docs/TARGETING_SYSTEM.md for tuning. Compare the standard pistol at 5, 15 and 20 units in both modes while stationary and moving, then equip a stabilized arm and treads. Confirm five close hits against a fresh 30 HP tank with no bonuses. Test missile and rocket splash near enemies and cover, NVDA and hit feedback before T4.

- Anthony reported improved T3 balance and approved moving to T4. No manual explosion test was reported.
- T4 replaces staged targeting sounds with signed direction and readiness cues. Garage cards, diagnostics and pause help reflect the change. Test the listening guide in docs/TARGETING_SYSTEM.md using run.bat. Check speech, cue levels, missile warning priority, pause and resume with NVDA before T5. No additional push authorized.

- T4 automated checks passed, including isolated scenarios and six targeting test files. A muted Chrome test with a spawned dummy confirmed acquisition, part navigation, firing, switching to minigun and back, general selection and release. Audible levels and NVDA remain unverified.

- Anthony reported T4 working and authorized T5 locally. T5 removed unused lock progression, aligned crowd selection, stabilized ties and corrected 120 FPS grace expiry. See docs/TARGETING_SYSTEM.md for automated and muted Chrome evidence, plus manual checks. T5 awaits live acceptance. The working changes are local. No demo promotion or push was performed.

- Anthony requested manual tracking across the full lockbox after off-angle tank shots stopped correcting. Manual direct fire now aims at the eligible intercept with existing spread and damage. Locked correction stays limited while turning. New off-axis and elevated lead tests reproduced the issue and passed after the fix. Playtest a pistol against a tank off-center at 10 and 15 units, then repeat behind cover and while locked.

- Anthony reported the restored manual tracking worked much better and approved publishing all outstanding changes to dev. This supersedes earlier local-only notes. No main promotion. Remaining live checks include NVDA and nearby explosions. D0 observations recorded and D1.1 mapped.

## Updating this handoff

Run `npm run task:handoff` and reconcile its stdout draft with the current objective, scope, changes, evidence, defects, decisions and next action. Copy the snapshot after other edits. See the index for freshness limits. Never replace unresolved human decisions with generated text.
