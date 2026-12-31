# T0 targeting baseline and source audit

Date: 2026-12-31  
Status: Automated baseline passed on reconciled isolated checkout; Windows/NVDA/audio smoke test remains open. Anthony approved the keypad design and proceeding.
Scope: planning only. No gameplay code, authored parts, or saved data changed.

## Evidence reviewed

- Remote dev at `888d31524d82bad2059027d945661f466238fb70` (documentation commit).
- Remote main at `81fe2e80fb60d0767381e3b31e5f92efc6caca6f` (latest gameplay).
- Common ancestor `211794dbc52be0e8c73fc18093be6efff8024c28`.
- GitHub compare: main 10 commits ahead, dev 1 ahead, divergent. Tree comparison shows only 3 gameplay paths in main absent from dev: `packages/client/src/test-map/audio.ts`, `input.ts`, `update.ts`. Dev contains the 9 documentation changes from 2026-12-30. No overlapping modified file paths at these tips.
- Inspected latest main source for controls/input, update, target-lock, target-layout, main, types, weapons, combat ECS, audio, awareness, keyboard focus, part schema/resolver and HTML. Relevant current architecture and ownership documents inspected.

## Binding audit

| Action | Current default | Proposed change |
|---|---|---|
| Right hand | Digit1 | Corner key; Numpad 3 spatial or Numpad 1 old order, pending confirmation |
| Left hand | Digit2 | Corner key; Numpad 1 spatial or Numpad 3 old order, pending confirmation |
| Left shoulder | Digit3 | Numpad 7 |
| Right shoulder | Digit4 | Numpad 9 |
| Rotate left/right | Numpad 4/6 | Unlocked rotation; locked component movement |
| Look up/down | Numpad 8/2 | Unlocked pitch; locked component movement |
| Recenter pitch | Numpad 5 | Occupied; do not replace until approved. Existing 8+2 chord is an alternative when unlocked |
| Fire | Numpad 0 | Unchanged |
| Target lock | No explicit toggle action in current registry | Numpad 5 only if approved |

Evidence: `controls.ts` lines 42–76 define defaults and actions, lines 80–131 create/store/load bindings with `mech.testMap.controlBindings.v2`, lines 145–164 swap conflicts and expose a Num Lock debug reservation helper. `input.ts` lines 119–147 set look direction and pitch reset on the chord or recenter action; lines 177–191 set weapon slot; keyup clears pending selection. The frame consumes selected slot in main around 9304. `update.ts` around 594 consumes pitchResetPending and starts a hard recenter spring with a confirmation sound. Renaming defaults alone will not affect a stored binding map. The pause-controls help in `test-map.html` around line 1260 says Numpad bindings work with Num Lock off; verify actual current behavior rather than relying on the help or unused debug helper. The live input matcher uses KeyboardEvent.code. Both the lock toggle and weapon selection must reliably survive a quick keydown/keyup occurring between frames.

## Current runtime audit and plan

- `target-lock.ts`: current `updateTargetLock` continuously scores candidates with range, horizontal/vertical alignment and LOS; current retained target/progress state and LockLevel cap are linked. T1 should extract explicit selected identity and independently scored candidate/quality state, with deterministic acquisition, no silent target switching, invalid target lifecycle and an input edge rather than a held toggle. A selected target's tracking must not depend on its inclusion in the rotating candidate slice.
- `main.ts`: around 9413–9533 masks rotational input when Alt subsystem modifier held and processes player movement before the current lock update around 10056. Introduce a pre-movement selected-target snapshot or safe scheduling seam; use one physical orientation authority and do not overwrite pose after collision. Existing reset paths around 1334, 4246, 4505, 9280 and frame masks must clear pending toggle/navigation. Audit pause, focus, dash, FPS debug, world streaming, death and loadout changes. Add deterministic tests around state transition and regression harness before integration.
- `update.ts`: normal yaw uses movementProfile.turnRate, weight and turn scale; vertical aim uses pitch velocity, acceleration, spring and maximum pitch. Current pitch suppression consumes previous-frame lock/refinement context. Auto tracking must reuse limits and respect current axis sign, angular wrap, elevation, delta time, recoil, movement/flight differences; expose automatic aim as an input/policy to update, not a second competing pose writer.
- `target-layout.ts`: existing directional adjacency, exposed nodes, fallback and layout types are reusable. T2 replaces Alt-plus-stage gated navigation, with general initially and valid part fallback; avoid both rotation and part navigation on the same key. Confirm how to return to general selection and how invalid parts are handled. Test layouts independently.
- `main.ts` around 10012–10201: currently derives head/computer modifiers from head range, computer lockOn and lock chips, stage cap on head damage, refinement update and audio, Bronze vs higher gates and subsystem announcements. T3 moves stage-dependent behavior to continuously evaluated mechanical/geometry/computer solution. Keep head damage meaningful. Do not add a dexterity field without approval (not present in inspected part schema). Existing accuracy, stability, range, lockOn, sensorStrength, computeBandWidth, effectiveRange and weapon angles are candidate inputs; confirm authoritative resolved fields and avoid double penalties.
- `main.ts` around 10230–10272, 10324–10692: weapon-specific missile confirmation timer, minigun direct hitscan ray, missile center-mass blast and directed projectile paths differ. Current Bronze sets effective direct-fire/missile accuracy to zero; locked projectile path uses spawnPlayerBulletToward. T3 must remove discrete stages deliberately, preserve physical misses/obstructions, heat/energy/ammo/reload, weapon-specific guidance, melee and explosions; avoid mixing candidate with locked-target assistance. Test with seeded/controlled inputs and compare manual vs assisted outcomes.
- `audio.ts`: presence/transition chirps, target guidance, milestone and full lock tones, separate missile lock sounds. `types.ts` exposes lock-progress audio methods. T4 replaces stage semantics and obsolete feedback with coherent acquisition/release/loss, alignment and readiness; preserve the manual alignment/perception cue and incoming missile warning. Do not rewrite spatial audio or change unrelated latest reload audio.
- `controls.ts`, `input.ts`, `test-map.html` and dynamic controls UI in `main.ts`: T1 adds approved toggle, T2 migrates weapon defaults, replaces legacy directional gate, preserves recenter and makes labels/help accurate. Existing `keyboard-focus.ts` remains authority; test NVDA and actual keyboard, repeat, fast taps, keyup when focus changes, pause and alternate bindings. Inspect current Num Lock control and debug handling before any mapping changes.
- `tests/`: existing tests cover parts, resources, lots and world helper behavior but no dedicated targeting/input suite was found in the tree. Add narrow pure targeting, binding-migration, orientation and route tests in the established test harness; use existing verify commands rather than invent a parallel framework.

## Local baseline and blockers

Normal workflow requires an updated dev branch and a short-lived task branch. This remote audit did not merge main into dev, since the local checkout and local changes are unknown. The observed divergence is disjoint by file, so a non-destructive merge of the latest main into the updated local dev is a plausible reconciliation once local changes and branch rules are checked. Main must remain untouched. Record the resulting commit and a pre-redesign tag/reference. Do not force-push or reset away any local work.

A shell probe established Node v24.24.0 and npm 11.21.3 in the remote execution workspace, but it is not a local Windows checkout. Direct Git access failed with an SSL certificate chain error on `git ls-remote https://github.com/antlaw0/Mech-Audio-Game.git`; do not bypass TLS validation. GitHub connector reads succeeded. Therefore no dependency install, `npm run verify:quick`, `npm run verify`, browser startup, NVDA or audio/combat smoke test was run. The historical baseline is not promoted to verified. Local Windows testing remains necessary.

Suggested local workflow (inspect results before changing branches):

```powershell
git status
git fetch origin
git branch --show-current
git log --oneline --left-right origin/dev...origin/main
git diff --stat origin/dev...origin/main
```

If the local working tree and branch state permit, update dev from origin/dev using a fast-forward and reconcile main's existing changes into dev under the repository's branch discipline; resolve any unexpected conflicts explicitly. Record exact baseline commit, run npm ci if needed, npm run verify, npm run dev:playtest, and complete the D0.2 smoke-test matrix. Verify legacy aim/recenter/weapon bindings with NVDA before altering them. Preserve a Git baseline reference. Report startup/build/verification failures separately.

## Decisions needed before T1

1. Confirm Numpad 5 repurposing despite current pitch recenter function; approve alternate recenter behavior and whether a separate rebindable key remains.
2. Confirm spatial vs existing ordinal slot mapping for the two lower corners.
3. Approve acquisition and invalid-target policies: proposed candidate within existing legal range and reticle cone with clear LOS at lock-on; stable nearest/alignment score tie-break; keep identity briefly through temporary LOS loss (duration and distance to tune), release with cue if permanently unavailable; no auto-switch. Confirm retention and component fallback rules before implementation.
4. Approve phased approach and confirm baseline results. Larger accuracy formulas, exact stat additions, audio patterns and balancing can be refined in their respective later phases.

The accepted overall integrated design remains unchanged. This audit makes the next code work actionable without asserting untested functionality or silently resolving design choices.

## Follow-up implementation session

- Approved Numpad 5 target lock, spatial weapon corners (1 left hand, 3 right hand, 7 left shoulder, 9 right shoulder). Top-row 5 is standalone rebindable recenter; existing unlocked 8+2 chord retained.
- Certificate-aware Git clone succeeded with the environment-provided CA bundle. Merged existing main history into isolated dev-derived branch, with no overlapping changes; main itself untouched. Baseline npm ci and npm run verify passed: 30/30 tests.
- Initial tracking uses existing legal candidate scorer and preserves explicitly selected identity; provisional LOS/range grace is 0.75 seconds; dead/unloaded targets release immediately. The current weapon range is used for validity. Full manual gameplay, accessibility and balance remain pending.
- Legacy weapon-specific refinement audio, missile acquisition and component damage routing require further phases.

### Initial implementation verification

- Clean merged code baseline: full verify passed (30 tests).
- Initial T1 plus early T2 control changes: verify:quick passed; final full verify passed (35 tests including five new tests for explicit lock, retention/loss, bounded shortest-arc turning and saved binding migration). Current authored parts validation passed. No authored data modified.
- Initial implementation selects general targeting; directional navigation changes selected component once a legacy firing candidate is in the lock box. Part-specific damage routing, dynamic firing-solution feedback and removal of residual stage-based missile/diagnostic logic are not complete. Direct projectiles now fire along actual player aim in both control states.
- Track existing physical aim and movement limits; 0.75-second provisional retention across visibility/range interruptions. Weapon selection resets weapon-specific solution but preserves pilot lock identity subject to eligibility. Top-row 5 is the chosen alternate rebindable recenter key.
- Windows manual checks required: new and migrated keypad mappings; lock on stationary/elevated/moving targets; movement and cover strafing while tracked; release without unwanted turn; change weapon while locked; acquire/no-candidate/loss feedback; NVDA focus, held/repeated key, quick taps, pitch chord and alternate recenter; missile guidance and direct-fire regression. Record actual results before marking T1/T2 verified.
