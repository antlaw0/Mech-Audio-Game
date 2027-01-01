# Targeting redesign and Dynamic Pilot-Machine Cooperation

Decision date: 2026-12-30; control amendment: 2026-12-31  
Status: Anthony confirmed targeting and keypad switching. Anthony reported improved T3 balance. Anthony reported T4 working and approved T5. Automated integration checks passed. Live acceptance is pending.

### T5 integration evidence

Local working tree on `fix/keypad-targeting`, base `b9a780aa457046ad5a13dc918a85f99576f45529`. See SESSION_NOTES.md for the working snapshot. The base commit alone does not include these changes.

- Guidance previously considered eight out of thirteen active enemies and chose ID 1 while firing chose ID 13. Both now score the full active roster. The selector skips visibility traces for candidates that cannot beat an already visible leader. Ties favor the existing candidate, then the lower ID. Pilot lock excludes other identities even during cover grace.
- Seven tests in `tests/targeting-integration.test.ts` exercise the striker, bruiser, tank, helicopter and dummy. Checks include an arm disable, retreat and strafe with a closer contact, cover and reacquisition, roster reversal, and 0.75-second grace at 20, 60 and 120 FPS. A simulated walker turning at 0.3 radians per second lagged a crossing bearing moving at 0.8 radians per second. At 2 radians per second the walker finished within one degree. These are synthetic turn rates.
- Automated full verification passed 27 test files, 101 runtime modules and 41 parts. All 12 isolated scenarios passed. The existing missile blast regression includes nearby enemies and a wall. No further damage or dispersion tuning was needed.
- Headless Chrome 159.0.8154.113, muted, no assistive technology. A dummy retained the selected shoulder across a pistol to minigun switch. The HUD showed recovery on firing, 94 percent health after a six-damage hit, and manual control on release. Speech text was observed. Audible playback was not evaluated.
- Pending Windows playtest with run.bat, NVDA and normal audio. Engage a group, switch weapons, retreat while locked, break sight and reacquire. Check a guided blast near exposed and covered enemies. Verify warning priority, elevation cues, pause and resume. Record audio setup and any failures before promotion.

### T4 listening guide

- A rising pair marks explicit acquisition. A falling pair marks release. Three falling notes mark loss. Merely switching weapons or finding a candidate does not change the pilot mode.
- Follow the steady tone left or right. Aim up for a higher tone or down for a lower tone. The reference pitch is 440 Hz. Short pulses get faster toward center. Their higher pitch distinguishes pilot lock from manual control. These cues describe center alignment and weapon availability, not the probability of a hit.
- Reloads, cooldown, spin-up, energy, ammo, offline mounts, melee dashes, overheat and missile acquisition can interrupt pulses. Incoming warnings take priority. Existing aim assist and enemy audio settings control the guidance. Read the exact state with diagnostics.export targeting.
- Garage weapon cards show resolved accuracy rating, range and stability. Compare these with arm precision, ground or flight stability, computer, sensor and head stats. No new equipment fields are required.
- Test acquire, navigate, switch weapons, fire, reload and release by sound. Break sight briefly and then beyond the grace period. Check warnings, pause and resume, shutdown, component loss and speech overlap with NVDA.

### T3 balance under test

- Manual direct fire aims at the eligible target throughout the weapon lockbox and leads moving targets without rotating the chassis. Visibility, range and angular limits still apply. With no eligible target the weapon fires along the pilot’s aim.
- Both modes retain the same spread penalty for misalignment. At baseline tracking it increases between 2 and 9 degrees, then stays at its maximum. Only locked fire uses that curve to limit directional correction while the mech turns. Lock grants no damage multiplier.
- Weapon accuracy controls angular dispersion. It is not a probability of hitting. Range, alignment, target motion, head, computer, sensors, arm accuracy, core stability and the active movement platform affect dispersion. Shooter speed, including vertical movement, widens the cone according to stability. Individual pellets retain their own spread.
- Direct damage is full through half effective range and falls linearly to half damage at 1.5 times effective range, rounded at impact. Minigun rays and ballistic rounds use actual hit distance. Missile and rocket blasts use authored damage and radial falloff. Melee is unchanged by this balance pass.
- The basic pistol is tuned for five unmodified close hits on a 30 HP tank. Check the catalog for tuning values. Treat these as playtest targets.
Scope: Mech Audio's real-time test-map combat. This document specifies intended behavior, not current implementation.

## 1. Why change the system?

The current component targeting and lock-refinement mechanic is rewarding against durable enemies, but many existing enemies die before deliberate subsystem selection pays off. Maintaining aim, building lock levels, selecting parts, moving, avoiding fire, and listening to an audio battlefield compete for the pilot's attention. Do not respond by globally increasing enemy health, dropping component damage, or maintaining three competing combat implementations.

The chosen solution is one integrated, two-state control system. Playtest the transition between states, not three alternatives. Preserve the previous implementation in Git, not in a legacy gameplay option.

## 2. Design philosophy: Dynamic Pilot-Machine Cooperation

- The garage is where the player engineers the partnership. Like a racing team preparing a car, design, diagnostics, and tradeoffs determine what the machine can contribute before battle.
- The machine calculates and executes delegated tasks; the pilot interprets information, decides what matters, and retains authority over movement and firing.
- Automation is a useful engineering choice, not a difficulty/accessibility crutch. Greater or lesser assistance must support viable builds, with real equipment tradeoffs.
- Manual control allows the pilot to act on judgment, anticipate an enemy, or disregard unreliable machine telemetry. An expert manual pilot should have a meaningful opportunity to outperform automatic tracking through skill, not through a magical damage bonus.
- Precision component selection is a machine-assisted capability. It is not a mandatory sequence for every attack.
- Audio is the primary perception channel. Move complexity into underlying simulation and garage decisions rather than adding competing real-time commands or speech.
- Preserve one combat simulation, physical mech, weapon system, and component damage model. Do not invent separate combat implementations or copy another game's interface.

## 3. Confirmed gameplay requirements

### Manual Control (unlocked)

- The pilot controls yaw and vertical aim using existing directional aiming bindings (currently Numpad 4/6 and 8/2).
- The pilot controls forward, reverse, left/right strafe, elevation/mobility functions where applicable, weapon choice and firing.
- Manual aiming remains meaningful: the closer a target is to the reticle center, the better the potential accuracy; range, weapon behavior, movement, stability and relevant resolved mech statistics also matter.
- No intentional subsystem selection or locked-target-specific advantages while unlocked. A pilot can orient, reposition, retreat, change targets, or fire freely without first committing to a lock, subject to ordinary weapon limitations (guided weapons may still have their own acquisition requirements).
- No hidden automated chassis rotation in this state. Audit existing pitch assistance, recentering, recoil and other behavior rather than deleting all mechanical stabilization indiscriminately.

### Target Lock (locked)

- A single explicit lock command acquires one eligible target. The selected target remains the subject of tracking rather than silently switching to a new enemy simply because another crosses the reticle.
- The machine attempts to rotate the mech's horizontal and vertical aim axes toward the target's center in the existing manual aim reticle. Reuse actual physical orientation, axis conventions, speed, acceleration, pitch limits, and resolved equipment constraints. Do not snap to the target or bypass mechanics.
- The pilot retains locomotion and firing authority. Forward/reverse adjust engagement distance; strafing can circle the enemy, evade, or move in and out of cover as allowed by existing movement and collision.
- The existing directional aiming actions now navigate parts on the selected target. Reuse the same rebindable actions, not hard-coded keypad access that would break custom controls. Component navigation must not also rotate the mech.
- Default to general enemy targeting; targeting specific components is optional and especially worthwhile against durable enemies. Selecting a part is not selecting a new enemy. Aim at the enemy center for orientation; weapon-level compensation handles the selected part where supported.
- The same lock command releases the selected target and returns control immediately to the pilot. No mode menu or manual rebuild of stage levels is required. The pilot must be free to turn, retreat, or select a different target.
- Target lock is not guaranteed hit quality. An agile target can outrun a slow mech's turn rate; the selected identity and physical alignment are distinct.
- A continuously evaluated weapon firing solution replaces explicit Bronze/Silver/Gold/Platinum stages and stage-gated subsystem selection. Accuracy is affected by range, target speed/relative movement, alignment, weapon characteristics, stability, dexterity where supported, and the computer's effectiveness. Weapon-specific readiness and guidance remain meaningful; do not merge missile acquisition with the general lock indiscriminately.

### Default keypad layout amendment (2026-12-31)

Confirmed: move the four equipped-weapon selection actions from top-row Digit1–Digit4 to Numpad 1, 3, 7, and 9. These should select the same four equipped slots in both Manual Control and Target Lock; do not add weapons or change firing authority. The movement/aiming actions remain on the existing bindings (Numpad 4/6/8/2 by default), and Numpad 0 remains fire. Use the existing rebindable control registry and preserve custom bindings.

Approved spatial layout: Numpad 1 left hand, 3 right hand, 7 left shoulder, 9 right shoulder.

Approved: Numpad 5 toggles target lock. Retain Numpad 8 + 2 together for pitch recenter while unlocked; the standalone rebindable recenter action defaults to top-row 5 (Digit5), chosen as a free fallback. Locked directions navigate components, not pitch reset.

Migrating saved bindings: the current v2 localStorage loader overlays stored values on defaults. Define a versioned migration that changes old default mappings but preserves intentionally customized ones where possible, resolves collisions deterministically and announces any needed user action, and supports reset/rebinding. Audit help text, Num Lock behavior, debug keys, keyboard focus, FPS/debug mode, and hold/release/repeat behavior. Existing top-row weapon bindings should cease being defaults, not be silently retained as a second default mapping. Test new installs, old saved defaults, custom bindings/collisions, and weapon selection while locked and unlocked.

See [T0 source audit](TARGETING_T0_AUDIT.md) for exact evidence and the remaining local baseline work.

### Shared rules

- The pilot is the only source of the normal fire command in either state. No autonomous firing is in scope.
- Both states use the same weapon, projectile, collision, damage, heat, energy, ammo, recoil, reload, and subsystem-outage paths. Preserve weapon-specific exceptions and physical collision.
- Build a mech that favors responsive direct piloting (e.g. turn response, mechanical precision, stability), automated cooperation (e.g. sensor/computer effectiveness and compensation), or a hybrid. Use existing authored stats/resolvers when available; do not silently introduce a new stat or rewrite the catalog.
- Manual expertise should have a genuine higher potential in appropriate situations. Automated targeting can be more consistent or outperform a pilot in particular conditions; exact balance and whether any inherent compensation tradeoff is needed are not yet finalized.

## 4. Recommended implementation behavior (proposals, not locked requirements)

These are starting points to validate with Anthony before encoding material game rules.

- Movement remains relative to actual physical mech facing, not an artificial target-centered coordinate transform. This preserves turn limitations and collision behavior.
- Treat selected identity, angular tracking error, weapon alignment/solution quality, and component choice as distinct values. Avoid equating lock toggled on with a usable shot. A continuous quality value can be smoothed over time without exposing discrete levels.
- General targeting aims for the enemy as a whole. Preserve incidental component damage in manual and general modes where consistent with existing routing; selected-component targeting biases or aims at a component but should not guarantee a hit.
- Separate mechanical precision (weapon spread/recoil and platform stability), geometry (distance, angular offset, target size and relative motion), and computer compensation (prediction, tracking, mount alignment if represented). Avoid counting the same penalty twice.
- Use a stable acquisition choice from eligible enemies near the reticle; avoid automatic target switching while locked. An invalid or destroyed target should safely release or fall back according to an explicit policy, with immediate audible feedback. Default on acquiring a different target to general targeting.
- Use concise, distinct acquire/release/loss and component-selection cues, plus a continuous or non-intrusive alignment/readiness signal. Preserve environmental sound and existing threat warnings as priority information.
- Use existing tuning and diagnostics paths for parameters: acquisition angle, tracking responsiveness, prediction effectiveness, selected-part difficulty, manual tolerance, quality smoothing, line-of-sight retention. These are developer controls, not legacy targeting modes.

## 5. Decisions still open

Do not treat illustrative suggestions or absent stats as implemented. Resolve behavior where it affects the implementation phase; document approved choices here.

1. Keypad layout approved; verify real keyboard chord, custom-binding migration and alternate recenter key with NVDA. Decide component navigation fallback and removal of residual legacy modifier behavior.
2. Which targets qualify (cone, distance, LOS, factions, deterministic tie-breaks)? Can a candidate be cycled before explicit acquisition?
3. How does lock persist through temporary obstruction, out-of-range motion, target streaming/despawn, computer/head failure, pause, death, respawn, loadout changes and multiple targets? Define retention limits, no blind auto-switch, and clear release/fallback.
4. How do physical yaw and pitch behave with ground/flight state, recoil, existing pitch assistance, axis limits, angular velocity and different update rates? Is pitch camera-only in any current path? Define the desired authoritative aim axis without inventing physical chassis behavior.
5. What is the exact continuous, per-weapon accuracy/solution model? How do range bands, target movement (including angular vs absolute relative velocity), stability, dexterity, aiming offset and computer stats map to spread, lead, compensation and readiness? Which existing fields are present or missing?
6. What are general targeting and component selection rules for every enemy layout, exposed, disabled or destroyed parts, empty selections, directional wrap/fallback and parts behind cover? How does direct damage, splash, melee and missile routing differ? Is recurring selection timing cost useful, or unnecessary?
7. How will guided weapons acquire and maintain missile-specific solutions while unlocked or locked? What distinctions are needed across hitscan-like, projectile, AOE, melee and guided weapons?
8. What makes manual aiming usable without sight, particularly elevation and subtle aiming error? Which cue patterns, optional speech, volume settings and tolerances work best? How should fire solution feedback represent the selected weapon versus multiple weapons?
9. Which equipment stats/costs differentiate machine-oriented builds? Do not invent independent FCS or attitude-control parts or authored numbers before auditing current catalog/resolver and approving additions.
10. How should multiplayer contracts reflect this later? Audit current client/server consumers, do not begin a networking rewrite or promote server-authoritative multiplayer into scope.

## 6. Current source and change boundaries

Inspection reference: the remote `dev` tip at documentation preparation was `211794dbc52be0e8c73fc18093be6efff8024c28`. The remote `main` tip `81fe2e80fb60d0767381e3b31e5f92efc6caca6f` was 10 commits ahead with changes to input, audio and update; reconcile locally before implementation (see roadmap). These are source observations, not a fresh playtest.

Inspect `docs/ARCHITECTURE.md`, `docs/FILE_OWNERSHIP.md`, `docs/PROJECT_INDEX.md`, `AI_CONTEXT.md` and relevant code. Source remains authoritative for current behavior. Relevant paths under `packages/client/src/test-map/`:

- `controls.ts`, `input.ts`, `types.ts`, `keyboard-focus.ts`: existing bindings, normalized input, keydown/up, editable-focus protection. Current direction actions use Numpad and Alt is a subsystem-selection modifier; audit remappable actions, Num Lock/debug handling, key repeat, held keys across transitions, focus loss and menu entry.
- `target-lock.ts`: current candidate scoring, horizontal/vertical alignment, progress/retention, `LockLevel` and update state. Separate selection from continuous solution rather than maintaining a second lock engine.
- `target-layout.ts`: existing directional node topology and eligible subsystem data. Reuse for navigation and fallback; avoid parallel layout systems.
- `update.ts`, `player-state.ts`, `constants.ts`: movement and aim state; current pitch assist has lock/refinement context. Audit and integrate automatic yaw/pitch into the existing physical update rather than overwriting orientation after physics.
- `main.ts`: composition root; current lock update, legacy stage arithmetic, pitch-assist context, subsystem gating, diagnostics and fire dispatch are intertwined. Extract narrowly where useful and inspect frame order; avoid a wholesale rewrite.
- `weapons.ts`, `combat-ecs.ts`, `missile-types.ts`, enemy definitions: weapon definitions, spread and stability, projectile spawning, guidance, impacts, target layout damage, melee and AOE. Route both modes through existing combat authority.
- `world-collision.ts`, `world-streaming.ts`, `awareness.ts`: obstruction, entity lifetime and legal-target/threat queries; reuse authoritative geometry.
- `audio.ts`, `spatial-audio.ts`, `audio-config.ts`, `three-render.ts`, `accessibility-mode-manager.ts`, `test-map.html`: actual aim state should drive visual/audio feedback, not the other way around. Audit lock tones, stage announcements, diagnostics, help, debug overlays and speech consumers.
- `runtime-config.ts`, `dev-console.ts`, `update-scheduler.ts`: tuning/debugging and scheduling. Use existing mechanisms for bounded tuning and instrumentation.
- `packages/client/src/data/parts/parts.json`, `data/parts/types.ts`, `systems/parts/statResolver.ts`, `systems/parts/effectModifiers.ts`, `systems/weight/mechWeight.ts`, `ui/garage/`: respect authoritative values, damage effects, loadout and persistence; audit before modifying schemas or data.
- `packages/shared/src/types`, `packages/shared/src/schemas`, `packages/server/src/`: inventory relevant contracts and any existing replication consumers; preserve compatibility where feasible.

## 7. Phased implementation plan

Each phase is a focused task with its own acceptance criteria and verification. These phases are proposed ordering, not permission to change gameplay in the documentation commit.

T0. Baseline and source audit: reconcile branches without losing changes, record local smoke tests and verified baseline commit/tag, inventory stage-dependent call sites, existing aim/input/frame order and stats. Identify affected APIs, proposed decisions, dependencies, and focused regression tests. Present the plan to Anthony for approval before major code changes.

T1. State and orientation: implement approved lock-toggle binding, one-shot input and explicit lock/unlock identity and loss lifecycle; separate candidate targeting and physical tracking; route automatic yaw/pitch through existing orientation/limits; prove manual control and collision unaffected. Start with general targeting. Add state and deterministic tracking tests.

T2. Context-sensitive controls: implement confirmed weapon corner defaults and versioned binding migration; preserve recentering and update accessible help. Reuse rebindable aim actions for locked subsystem navigation; preserve fire/movement and release; select general by default; handle invalid nodes and state transitions. Test repeated/held events, Num Lock, keyboard focus, pause, binding changes and lock failure.

T3. Weapon solution and component damage: audit existing spread/compensation and make continuous quality authoritative across modes; remove stage thresholds, gates and obsolete stage-based compensation; integrate selected component intent into actual shared hit/damage routing. Keep missile and melee-specific behavior correct. Use deterministic/seeded and statistical tests where appropriate.

T4. Audio, information, and garage: replace stale stage cues with actionable targeting feedback and help/diagnostics; keep environmental and threat cues understandable; expose relevant existing resolved stats through existing garage UI and assess any genuinely necessary new stats. Do not gratuitously change catalog/saves. Test NVDA and audio-only.

T5. Balance and integrated playtest: test transitions and builds with weak, armored, agile, elevated, obstructed and multiple enemies. Tune quality and response using existing developer paths, remove obsolete reachable stage/UI/code paths when safe, validate no duplicate combat engines or legacy options, document results and unresolved issues before demo promotion.

## 8. Acceptance criteria and accessibility regression matrix

Automated tests and manual verification complement each other. Record pass/fail/uncertain, exact commit, loadout, scenario, browser, audio setup and assistive technology; never equate compilation with a gameplay pass.

| Area | Acceptance criteria |
|---|---|
| State | Valid lock selects exactly one enemy; pressing again immediately releases; no unexpected auto-switch; loss/destruction/streaming/reset obey approved policy and leave no stale selection or audio. |
| Orientation | Manual yaw/pitch are available unlocked; locked tracks actual target center, respects mechanical turn/pitch limits, dt and collision; no snapping; fast target can outpace slow mech; unlock immediately returns control without stuck input. |
| Input | Approved keypad weapon positions and lock binding work in both states; old stored defaults migrate without duplicate bindings, customizations are preserved where possible, and manual pitch recentering remains accessible. Rebound direction actions navigate parts only while locked and rotate only while unlocked; one selection per intended action; movement, fire, mobility and weapon selection remain accessible; Num Lock/debug conflicts, key repeats, focus loss, menu and editable controls are tested. |
| Component routing | General selection works without navigating components. Directional selection works on supported layouts without tier gates; selected and destroyed/inaccessible parts follow agreed policy. Unlocked manual fire cannot intentionally select components. Existing direct, AOE, missile and melee paths preserve damage and resource constraints. |
| Accuracy | Same weapon/platform mechanics in both states; alignment and range/relative speed produce meaningful differences; accuracy stays bounded and stable across frame rates; equipment and damage materially affect lawful assistance; no guaranteed hit solely for locking. |
| Audio only | Without visuals, identify whether manual or locked, target acquisition/release/loss, direction/elevation/alignment, selected part, weapon readiness or degraded solution and relevant component destruction. Acquire, strafe, engage, switch parts, unlock, and aim manually using sound and keyboard. |
| NVDA and keyboard | All bindings, help, status, relevant garage and tuning controls are keyboard-operable with meaningful names and state. Semantic text exposes the same information without relying on color or visual meter; status is requestable; no speech spam, focus loss/trap, or hotkeys in editable controls. |
| Audio overlap | Existing movement, spatial audio, obstruction, impacts and incoming-threat cues remain perceptible; no obsolete Bronze/Silver/Gold/Platinum announcements, duplicate chirps or stuck loops. Cue volume/priority and interruption behavior are checked during actual combat. |
| Integration | Existing saves, loadouts, stats, damage, ammo, energy, heat, recharge/reload and enemy AI do not regress; verify existing network consumers as applicable. No player-facing legacy system toggle. |

Suggested integrated scenarios: low-armor enemy where general targeting is sufficient; durable enemy with a meaningful component disable; fast lateral target against slow and quick mechs; moving and elevated target; line-of-sight break behind cover; easy multi-enemy disengage/switch; retreat from melee range; use a ranged/AOE weapon at distance; compare direct-fire and guided weapons. Include manual-only segments without visual cues, acquisition failures, and intentional alternate targeting behavior.

Playtest observations: time spent operating targeting controls versus maneuvering, voluntary locks/unlocks and why, component selections and useful disables, aim quality/hit rates by build and weapon, deaths/damage, fatigue, perceived control and enjoyment. Compare representative pilot-oriented, machine-oriented and hybrid builds within the same integrated game. Do not create separate maintained experiences for the sake of comparison.

## 9. Verification and local Codex handoff

Before touching code, read `AGENTS.md`, `SESSION_NOTES.md`, this document, the roadmap and architecture/ownership documents. Resolve local branch and baseline state; preserve pre-redesign code with a named Git tag or equivalent recorded reference after verification. Use a short-lived task branch from up-to-date `dev`; do not modify `main` as ordinary development.

Use the existing commands from root `package.json`: `npm ci` when dependencies need installation, `npm run verify:quick` during changes, `npm run verify` as the clean gate, `npm run dev:playtest` for local gameplay. Run targeted tests and record failures separately. Follow the repository's closing-brace comment convention and read-only catalog validation. Update the roadmap and current state only with actual evidence. Keep gameplay implementation separate from this documentation change.

Out of scope for this redesign: multiple automation profiles or legacy gameplay modes, new targeting doctrines, autonomous firing, broad AI framework replacement, speculative equipment schema redesign, lock-memory extension, electronic warfare expansion, future networking rewrite, unrelated demo/UI work. Revisit if evidence justifies a later explicit task.
