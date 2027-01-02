# Mech Audio current state

2027-01-02 Windows baseline. Sections 3–10 retain the historical source audit. Prefer the new observations below where they differ.

## 1. Status Vocabulary

Use only these status labels.

### Verified Working

The behavior was manually tested on the recorded commit and met its acceptance criteria.

### Automated Checks Passed

Relevant automated checks passed, but the feature may still require gameplay verification.

### Implemented, Needs Verification

The code exists and appears integrated, but a current focused playtest has not confirmed behavior.

### Partially Implemented

Some required behavior exists, but the feature is incomplete.

### Broken

The behavior was reproduced and does not meet its requirements.

### Not Implemented

No complete implementation exists.

### Deferred

The work is intentionally postponed.

### Unknown

The current repository audit did not provide enough evidence.

---

## 2. Baseline Record

Started clean on dev ffce9bf48be6832d101e31cf81a422484fb42576. Local audit/d0-d1-ui dependency fix c70ccd6. Windows NT 10.0.26300.0, Node 22.18.0, npm 10.9.3, Chrome 159.0.8154.113 headless, muted, isolated profiles, no NVDA. [Checklist](D0_BASELINE.md).

Clean clone npm ci passed but npm run verify exited nonzero naming component-damage and targeting-integration. Running the emitted component test reported ERR_MODULE_NOT_FOUND for bitecs from combat-ecs.js. Root .test-dist could not resolve the client-only installation. Reproduced once, blocking verification. Pinned the same 0.3.40 at root for tests in package.json and package-lock.json.

Retested both manifests in the clone with npm ci --offline --no-audit --no-fund, npm run verify and npm run scenario -- all. All passed, 27 test files and 12 scenarios. Primary checkout passed npm run typecheck and npm run verify with no authored data changes. Browser-free verification includes forced workspace build, 101 runtime modules, 41 parts and tests for authored items, loot references and quantities, seeded generation, part resolution, rated load, inventory, heat, energy and chunk coordinates.

## 3. Repository Architecture

| Area | Current status | Notes |
|---|---|---|
| TypeScript monorepo | Implemented, Needs Verification | npm workspaces with client, server, and shared packages |
| Test-map runtime | Implemented, Needs Verification | Primary gameplay runtime under `packages/client/src/test-map` |
| Three.js renderer | Implemented, Needs Verification | Active test-map rendering path |
| Web Audio, Tone.js, Resonance Audio | Implemented, Needs Verification | Major audio systems are present |
| WebSocket server scaffold | Implemented, Needs Verification | Not required for the first local demo |
| Colyseus server scaffold | Implemented, Needs Verification | Deferred for current demo work |
| Shared types and schemas | Implemented, Needs Verification | Used by client and server paths |
| Repository map | Partially Implemented | `docs/repo-map.md` exists but should be regenerated and checked |
| Generated dependency summary | Broken or stale | Previous generated summary reported no source files |

---

## 4. Gameplay Systems

### Player movement and mobility

| Behavior | Status | Return-audit test |
|---|---|---|
| Ground movement | Implemented, Needs Verification | Move, reverse, strafe, and turn |
| Collision blocking | Implemented, Needs Verification | Test walls, obstacles, and boundaries |
| Multiple mobility archetypes | Implemented, Needs Verification | Equip or force representative movement parts |
| Weight effects | Implemented, Needs Verification | Compare light, normal, and overloaded states |
| Ground `ratedLoad` ownership | Implemented, Needs Verification | Confirm equipped movement part controls ground capacity |
| Flight and lift restriction | Implemented, Needs Verification | Test valid and overweight takeoff |
| Melee homing dash | Implemented, Needs Verification | Test target and no-target flows |

### Resources and subsystem state

| Behavior | Status | Return-audit test |
|---|---|---|
| Heat generation | Implemented, Needs Verification | Fire repeatedly and take damage |
| Passive cooling | Implemented, Needs Verification | Confirm thermal subsystem dependency |
| Heat states | Implemented, Needs Verification | Cross each threshold |
| Overheat shutdown | Implemented, Needs Verification | Confirm weapons, boost, and flight restrictions |
| Energy consumption | Implemented, Needs Verification | Test active drains |
| Regeneration delay and calculation | Implemented, Needs Verification | Stop energy use and observe recovery |
| Energy starvation | Implemented, Needs Verification | Reach zero energy and test allowed actions |
| Subsystem integrity | Implemented, Needs Verification | Damage a part to zero |
| Offline subsystem effects | Implemented, Needs Verification | Confirm functionality and bonuses are removed |

### Combat

| Behavior | Status | Return-audit test |
|---|---|---|
| Direct-fire weapons | Implemented, Needs Verification | Test each equipped weapon |
| Melee | Implemented, Needs Verification | Test hit, miss, dash, and recovery |
| Enemy combat ECS | Implemented, Needs Verification | Spawn several enemy types |
| Player damage | Implemented, Needs Verification | Confirm core and subsystem effects |
| Explosions | Implemented, Needs Verification | Test center and edge falloff |
| Explosion terrain shielding | Implemented, Needs Verification | Test wall, pillar, tree, and rock |
| Missile guidance | Implemented, Needs Verification | Test player and hostile missiles |
| Incoming missile warnings | Implemented, Needs Verification | Test priority, escalation, loss, and handoff |
| Friendly-fire policy | Incomplete for open world | Current generic explosion path does not yet use faction relationships |

### Targeting

Design update (2026-12-30): the integrated manual/locked system in [Targeting System](TARGETING_SYSTEM.md) is accepted but Not Implemented. The following table and smoke-test entries describe the legacy code and are retained for baseline evidence, not acceptance criteria for the redesign. No new local test outcome is claimed.

| Behavior | Status | Return-audit test |
|---|---|---|
| Target acquisition | Implemented, Needs Verification | Multiple targets and hysteresis |
| Continuous lock progression | Implemented, Needs Verification | Stationary and moving targets |
| Lock audio guidance | Implemented, Needs Verification | Presence, alignment, milestones, and full lock |
| Target layouts | Implemented, Needs Verification | Mech, tank, helicopter, APC, and drone layouts |
| Directional subsystem selection | Implemented, Needs Verification | Bronze block and Silver-or-higher navigation |
| Lock memory bandwidth | Deferred | See `docs/backlog/advanced-targeting.md` |
| Internal exposure after armor destruction | Deferred | See targeting backlog |
| Lock-stage combat compensation | Deferred | See targeting backlog |
| Retarget penalty | Deferred | See targeting backlog |
| Removal of all legacy random routing | Deferred | See targeting backlog |

---

## 5. Audio and Accessibility Systems

| Behavior | Status | Return-audit test |
|---|---|---|
| Spatial positioning | Implemented, Needs Verification | Front, rear, left, right, near, and far |
| Elevation communication | Implemented, Needs Verification | Ground and airborne emitters |
| Audio occlusion | Implemented, Needs Verification | Compare clear and blocked sources |
| Movement audio | Implemented, Needs Verification | Start, loop, turn, stop, and mobility variation |
| Weapon audio | Implemented, Needs Verification | Test each weapon |
| Missile audio | Implemented, Needs Verification | Launch, flight, flyby, and explosion |
| Navigation audio | Implemented, Needs Verification | Select and approach points of interest |
| Accessibility mode manager | Implemented, Needs Verification | Confirm intended mode behavior |
| Keyboard focus protection | Implemented, Needs Verification | Type in every editable control |
| Screen-reader-friendly HTML UI | Partially Implemented | Existing UI needs a structured player-facing redesign |
| Player-requested status summary | Unknown | Confirm current commands and speech paths |
| Developer speech/debug dump | Implemented, Needs Verification | Test F-key or console actions |

---

## 6. Inventory, Loot, Garage, and Persistence

| Behavior | Status | Return-audit test |
|---|---|---|
| Item definitions | Implemented, Needs Verification | Validate representative items |
| Inventory manager | Implemented, Needs Verification | Add, remove, stack, and capacity behavior |
| Loot tables | Implemented, Needs Verification | Generate deterministic or repeatable samples |
| Pickups | Implemented, Needs Verification | Detect, collect, and remove |
| Loot containers | Implemented or partially integrated, Needs Verification | Open, collect, and persist |
| World-item persistence | Implemented, Needs Verification | Leave chunk, return, and reload |
| Parts catalog | Implemented, Needs Verification | Confirm source catalog loads |
| Garage store | Reported working, Needs Verification | Equip, unequip, compare, and save |
| Garage UI | Reported working, Needs Verification | Full keyboard and screen-reader pass |
| Garage location restriction | Not Implemented | Garage currently lives in pause/developer UI |
| Buy and sell | Not Implemented | Required for demo |
| Currency | Not Implemented or Unknown | Establish during shop ticket |

---

## 7. World and Content

| Behavior | Status | Notes |
|---|---|---|
| Static scene layout | Implemented, Needs Verification | Current test world and points of interest |
| World streaming | Implemented, Needs Verification | Chunk lifecycle and diagnostics |
| Frame-budgeted scheduler | Implemented, Needs Verification | Check performance telemetry |
| World map overlay | Implemented, Needs Verification | F2 behavior was previously awaiting approval |
| Enemy archetypes | Implemented, Needs Verification | Brute, Bruiser, Striker, Tank, Helicopter, and test dummy files exist |
| Friendly entities | Not Implemented as a complete world system | |
| Neutral entities | Not Implemented as a complete world system | |
| Faction relationships | Not Implemented | Required before broader population |
| Facility access points | Not Implemented | Garage is first target |
| Shops | Not Implemented | |
| Mission system | Not Implemented | |
| Mission objectives | Not Implemented | |
| Data-driven spawn zones | Not Implemented or Unknown | |
| Demo outpost | Not Implemented | |
| Enemy base objective area | Not Implemented as a complete demo location | |
| Complete playable demo loop | Not Implemented | |

---

## 8. UI State

### Current condition

The current pause interface mixes player-facing and developer-only functions.

Existing or previously described pause areas include:

- Runtime statistics
- Event log
- Diagnostics
- Live tuning
- Inventory
- Garage
- Controls

### Required separation

#### Player pause menu

- Mech Status
- Loadout
- Inventory and Cargo
- Map and Objectives
- Controls and Accessibility
- Options

#### Contextual facilities

- Garage
- Shop
- Mission terminal
- Repair point

#### Developer tools

- Runtime statistics
- Event log
- Diagnostics
- Live tuning
- Editors
- Spawn and state mutation
- Trace export
- Developer console

### Current UI blockers

| Blocker | Status |
|---|---|
| No dedicated player-facing pause shell | Not Implemented |
| No organized authoritative Mech Status view | Not Implemented |
| Developer tabs appear as ordinary pause content | Needs redesign |
| Garage is globally available through pause | Needs relocation |
| Objectives do not have a player-facing home | Not Implemented |
| Facility interaction pattern does not exist | Not Implemented |

---

## 9. Developer Experience

| Tool | Status | Notes |
|---|---|---|
| Developer console | Implemented, Needs Verification | Many inspection and mutation commands |
| Runtime debug overlay | Implemented, Needs Verification | Includes performance and gameplay values |
| Event log | Implemented, Needs Verification | |
| Live tuning | Implemented, Needs Verification | |
| Frame scheduler diagnostics | Implemented, Needs Verification | |
| Fixed-seed debug scenarios | Not Implemented | High value for reducing setup time |
| One-command `npm run verify` | Not Implemented | Current baseline is separate typecheck and build |
| Automated gameplay-system tests | Not Implemented or minimal | Begin with pure systems |
| Exportable diagnostic report | Not Implemented | High value for AI-assisted debugging |
| Current repository dependency map | Partially Implemented | Regeneration tooling should be fixed |
| GitHub Copilot repository instructions | Added by documentation package | Verify Copilot references the file |
| Reusable Copilot prompt files | Added by documentation package | Prompt files may need to be enabled in VS Code |

---

## 10. Demo Blockers

These are the current high-level blockers to a playable demo.

1. A fresh local baseline has not been recorded.
2. The pause interface is not yet a player-facing product interface.
3. The player lacks a clear, authoritative Mech Status screen.
4. Garage access is not connected to a world location.
5. No common world interaction or facility-access system exists.
6. No faction relationship system exists.
7. No minimal mission state and objective loop exists.
8. No shop and currency loop exists.
9. No intentionally scoped demo region connects all systems.
10. Automated verification is too limited to support rapid safe iteration.
11. Runtime orchestration remains concentrated in `main.ts`.

---

## 11. Return-to-Development Smoke Test

| Area | Result | Observation |
| --- | --- | --- |
| Clean install, typecheck, build and tests | Pass | After fix in section 2. |
| Cold startup | Uncertain | run.bat duplicate guard exited 1. Preserved existing stack on 3000 and 8080. |
| Test map, pause, resume and overlays | Pass | localhost:3000/test-map.html loaded without blocking exception. Escape focused pauseMenuTitle then gameCanvas. F3 runtime, Backquote console and F2 map opened. Map width 0 → 764 → 0. |
| Audio initialization, guidance and NVDA | Uncertain | Needs listening session. |
| Movement | Pass | W then S changed X 0 → 0.3 → 0.1. A moved Y to 0.2. Numpad6 turned 22.1 degrees. |
| Collision and continuous streaming | Uncertain | Edge attempt interrupted by pause. Teleport changed observer 6,15 → 10,12 and return worked. |
| Navigation | Pass | M focused Cities. Selected NovaCity by button, HUD distance 263.9. Escape restored canvas. |
| Mobility and flight | Pass | Wheels changed stability 1 → 0.82 and speed modifier 1 → 1.22. Default 2038 kg stayed grounded with F. Weightless override allowed ascent to 3.25. |
| Sample fire and melee | Pass | Pistol clip 10 → 9, minigun 300 → 280, plasma left 70.8 EP. R dashed to 6.17, -2.51. |
| Full weapon catalog and melee contact | Uncertain | Sample only. |
| Heat, energy and shutdown | Pass | Heat rose to 2.6 and 3.4. EP recovered 92 → 93. Forced heat 100, fire blocked at 80.3 Overheated without EP spend, cooled to 38.9. Forced zero EP during shutdown. |
| Independent starvation and intermediate restrictions | Uncertain | Repeat zero EP while cool. |
| Multiple enemy types, attacks, player damage, enemy damage and kills | Uncertain | Automated coverage and prior dummy damage only. Repeat live. |
| Acquisition, switching and subsystem choice | Uncertain | Prior T4 dummy lock, arm selection and release. Repeat across moving targets. |
| Staged lock progression | Not Implemented | Replaced by explicit lock and directional subsystem selection. |
| Hostile warnings, missile guidance both ways, explosions and terrain | Uncertain | Automated threat and splash checks. Listen for escalation and clearance and compare exposed and shielded targets live. |
| Pickup, inventory and container | Pass | Loose ammo added 40. Enter opened crate at pauseCargoAnchor with 69 ammo and one repair. Take All returned to game with 1309 ammo. |
| Cargo reload | Broken | B4 against persistent cargo expectation. |
| Garage, equip, unequip and persistence | Pass | Escape then Garage by button. Confirmed Wheels, reload retained them, unequip emptied slot. Runtime rated load 2000 → 1600 kg independent of jetpack. |
| Preview and lift display | Broken | B2 and B3. |
| Editable hotkeys | Uncertain | Console retained focus for M and F2. Backquote closed it. Escape restored canvas. B1 prevents full field and gameplay leakage checks. |
| Tab, Shift+Tab and modal focus return | Broken | B1. |

## 12. Audit Findings

Browser observations in packages/client/src/test-map/main.ts. No corresponding exception observed or diagnostic export captured.

- **B1. Pause keyboard blocker.** Escape then Tab and Shift+Tab should leave focus on navigable controls. Runtime button briefly received focus before pauseMenuTitle reclaimed it. Repeated across seven tabs including Tuning input and Garage dialog return. Inspect updatePauseDebugTabs calling setPauseDebugActiveTab every paused frame.
- **B2. Incorrect swap warning.** Garage → Ground Mobility → Basic Wheels from Legs. Expected proposed 2008 / 1600 kg. Preview showed 2008 / 2000, confirmed runtime 1600. Reverse also used old limit. getGarageEquipValidation reads current Movement. Equip still possible.
- **B3. Developer display, nonblocking.** F3 with Basic Jetpack showed Lift Capacity 3.00 instead of 1680 kg on default build. getRuntimeDebugOverlayLines uses getSharedFlightHeight. Compare getFlightRuntimeProfile.
- **B4. Possible progression blocker.** Run `pickup.spawn loose ammo_resource 40 auto` then F5. Expected retained pickup if cargo persists. Ammo 1200 → 1240 → 1200 in one reload. Check savePlayerRuntimeSnapshot and inventory initialization against intended save scope.

First implementation ticket for D1.2 is B1. Separate refresh from focus transitions before moving developer tools.

## 13. Update Rules

Update this document when:

- A feature is manually verified.
- A defect is reproduced.
- A roadmap ticket is completed.
- A source-of-truth location changes.
- A system moves between Implemented, Broken, Deferred, and Verified Working.
- A baseline commit changes.

Do not turn this file into a chronological diary. Keep only the current truth and link to commits or archived notes when historical detail matters.

---

# End of CURRENT_STATE.md
