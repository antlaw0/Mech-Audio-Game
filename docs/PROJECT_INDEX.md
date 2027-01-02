# Mech Audio Game Project Index

Behavior lookup updated 2026-12-31

Use this index to locate the owner of a behavior before editing. Source remains the final authority for current implementation.

## Behavior lookup

Use `npm run task:context -- input` for a group. The scripts read rows beginning with @. Use root-relative paths, optional #symbol and space-separated test stems. Keep this table current when moving code. Check with `npm run docs:check`.

| Group | Owners | Integration | Tests | Diagnostic area and manual checks |
|---|---|---|---|---|
| @targeting | packages/client/src/test-map/targeting-feedback.ts#targetingCue packages/client/src/test-map/target-lock.ts#updateTargetLock packages/client/src/test-map/pilot-lock.ts#stepPilotLock packages/client/src/test-map/direct-aim.ts#resolveDirectAim packages/client/src/test-map/subsystem-navigation.ts#navigateSubsystem | packages/client/src/test-map/main.ts | targeting-integration targeting-feedback pilot-lock direct-aim subsystem-navigation input-one-shot component-damage | Combat, verify lock speech and keypad navigation |
| @weapons | packages/client/src/data/weapons/timing.ts#reloadProfiles packages/client/src/systems/weapons/reload.ts#resolveReloadDefinition packages/client/src/test-map/weapons.ts#PLAYER_WEAPON_DEFINITIONS packages/client/src/test-map/weapon-timing.ts#createMinigunSpool packages/client/src/test-map/component-damage.ts#traceBody packages/client/src/test-map/combat-ecs.ts | packages/client/src/test-map/main.ts | weapon-timing weapon-playback reload-profiles direct-aim component-damage resource-policy | Combat, listen for spin-up and reload |
| @input | packages/client/src/test-map/input.ts#bindInput packages/client/src/test-map/controls.ts packages/client/src/test-map/frame-input.ts#consumeUpdateFrameInput | packages/client/src/test-map/main.ts | frame-input input-one-shot pilot-lock subsystem-navigation | Keyboard, editable focus and NVDA |
| @movement | packages/client/src/test-map/flight-control-state.ts#applyFlightEligibilityLoss packages/client/src/test-map/resource-policy.ts packages/client/src/test-map/playtest-timing.ts packages/client/src/test-map/static-scenery.ts packages/client/src/test-map/enemy-audio-roster.ts | packages/client/src/test-map/update.ts | flight-control-state frame-input resource-policy chunk-coordinates frame-performance playtest-timing mech-weight | Movement, flight transitions and audio |
| @inventory | packages/client/src/systems/inventory/inventoryManager.ts#createInventoryManager packages/client/src/systems/loot/lootGenerator.ts | packages/client/src/test-map/main.ts | inventory-manager loot-generator authored-data mech-weight | Inventory, keyboard transfer and focus restoration |
| @parts | packages/client/src/systems/parts/statResolver.ts#getFinalPartStats packages/client/src/systems/weight/mechWeight.ts#getTotalMechWeight packages/client/src/data/parts/parts.json | packages/client/src/data/parts/catalog.ts | part-stat-resolver mech-weight parts-catalog-validation catalog-apply | Read-only validation and garage announcements |
| @data | packages/client/src/data/items/definitions.ts packages/client/src/data/lootTables/definitions.ts | scripts/validate-data.mjs | authored-data parts-catalog-validation catalog-apply | Check catalog errors and spoken item names |
| @scenarios | packages/client/src/test-map/debug-scenarios.ts#runScenario packages/client/src/test-map/diagnostic-report.ts#formatReport packages/shared/src/trace.ts | packages/client/src/test-map/main.ts | phase2 component-damage | Run scenario and diagnostics.export from developer console, verify file with NVDA |
| @tooling | scripts/task-brief.mjs scripts/benchmark-local.mjs scripts/task-tools.mjs#selectTests scripts/task.mjs | scripts/run-tests.mjs | task-tools task-brief | Read plain-text output and verify exit codes |

Run `npm run test:focus -- weapons` or pass exact test paths, including .test.mjs. TypeScript compilation still checks the test project. Only selected files execute. Changed verification uses staged, unstaged and untracked paths against HEAD. Uncertain changes fall back to verify:quick. Follow AGENTS.md for final gates.

`npm run task:status` compares branch, HEAD, Git status and changed source/document text against the handoff snapshot. It excludes the handoff itself and does not verify ignored files, binary contents or manual evidence. Use `npm run task:handoff` for the complete file list and a draft. Both commands are read-only.

### Weapon timing pilot

Use `packages/client/src/data/weapons/timing.ts` for mechanical timings. Add a sequence by existing weapon ID. Use positive integer millisecond pauses, plain .ogg filenames from the reload directory, and finite pitch values. A clip's span advances the servo clock without trimming audio. Zero is allowed only on a single clip without pitch. A nonblank authored reloadSound still overrides the profile. Unmapped weapons use reload.ogg. Do not rewrite parts.json to enable a profile. Run `npm run test:focus -- weapons` for catalog IDs, assets, alignment, thresholds and defaults. Check actual sound and responsiveness with run.bat.

### Reusable task briefs

Run `npm run task:brief -- test weapons "Preserve every existing servo window"`. Replace test with inspect, implement, diagnose, verify, handoff or format. The output describes a proposal. Narrow the file list to the approved task, supply a concrete acceptance criterion, and review the diff before applying. Keep data ownership, design, audio, accessibility and approvals with the primary reviewer. Only supply relevant excerpts. Never send full worktrees, saves or raw logs. Use existing scripts directly for checks, lookup and handoffs.

### Local model evidence

Run `npm run bench:local -- "<trusted llama-server executable>" "<local GGUF>"` with an installed llama.cpp runtime supporting offline mode. An optional third argument selects a chat template. The benchmark starts a temporary CPU server on loopback, sends three synthetic cases and stops the process. It accepts one JSON fence, compares exact arrays, retries each failure once and exits nonzero for any failed case. It never applies output. Each model's token total includes prompts, completions and retries. Timing includes startup. Counts are local, not ChatGPT usage estimates.

| Local test on 2026-12-31 | Exact passes | Retries | Tokens | Seconds |
|---|---:|---:|---:|---:|
| Qwen2.5 Coder 7B Instruct Q4_K_M, auto | 1/3 | 2 | 546 | 23.3 |
| DeepSeek Coder 6.7B Instruct Q4_K_S, auto | 0/3 | 3 | 1256 | 80.4 |
| Same DeepSeek with deepseek template | 0/3 | 3 | 738 | 71.7 |

Qwen formatted two bindings correctly. It ignored the timer offset and changed a function body and closing comment during a type edit. DeepSeek returned whitespace or repeated tokens in this runtime. Treat that as a configuration failure. Keep automatic delegation off. For an optional local formatting trial, compare elapsed time including review and corrections with direct editing. Retain the workflow only after repeated net savings without factual changes. The fixtures cannot establish real feature savings.

## Repository entry points

| Path | Responsibility |
|---|---|
| `test-map.html` | Browser shell for the active gameplay runtime. |
| `packages/client/src/test-map/main.ts` | Client composition root and current test-map runtime orchestration. |
| `packages/server/src/index.ts` | Plain WebSocket server entry point. |
| `packages/server/src/colyseus/index.ts` | Deferred Colyseus server entry point. |
| `packages/shared/src/index.ts` | Public exports for shared types and utilities. |
| `package.json` | Root build, development, validation, test, and verification commands. |
| `AGENTS.md` | Mandatory Codex operating and verification rules. |
| `docs/TARGETING_SYSTEM.md` | Accepted pilot-machine targeting design, unresolved rules, implementation phases and accessibility acceptance criteria; not an implementation status report. |

## Input, focus, and UI

| Path | Responsibility |
|---|---|
| `packages/client/src/test-map/controls.ts` | Control definitions, labels, and bindings. |
| `packages/client/src/test-map/input.ts` | Browser input-event binding and normalized input state. |
| `packages/client/src/test-map/keyboard-focus.ts` | Prevents gameplay shortcuts from firing in editable controls. |
| `packages/client/src/test-map/dev-console.ts` | Developer-console parsing and command dispatch support. |
| `packages/client/src/test-map/world-map-overlay.ts` | World-map overlay behavior. |
| `packages/client/src/ui/garage/index.ts` | Garage DOM controller and interaction flow. |
| `packages/client/src/ui/garage/store.ts` | Garage inventory, loadout, equip, and unequip mutations. |
| `packages/client/src/ui/components/PartCard.ts` | Part-card presentation. |

## Simulation, combat, and resources

| Path | Responsibility |
|---|---|
| `packages/client/src/test-map/update.ts` | Per-frame player and runtime update helpers. |
| `packages/client/src/test-map/combat-ecs.ts` | ECS entities, projectiles, hits, damage, and combat simulation. |
| `packages/client/src/test-map/target-lock.ts` | Target acquisition and lock progression. |
| `packages/client/src/test-map/target-layout.ts` | Target subsystem layout and directional selection. |
| `packages/client/src/test-map/awareness.ts` | Threat and awareness evaluation. |
| `packages/client/src/test-map/resource-policy.ts` | Pure heat-state and energy-regeneration policy. |
| `packages/client/src/test-map/weapons.ts` | Player weapon definitions and weapon-facing types. |
| `packages/client/src/test-map/enemies/` | Enemy definitions and registry. |

## World, rendering, and collision

| Path | Responsibility |
|---|---|
| `packages/client/src/test-map/scene-layout.ts` | Static world layout and points of interest. |
| `packages/client/src/test-map/map-data.ts` | Grid data and cell queries. |
| `packages/client/src/test-map/world-streaming.ts` | Chunk activation and streaming diagnostics. |
| `packages/client/src/test-map/chunk-coordinates.ts` | Pure chunk coordinate, key, and distance calculations. |
| `packages/client/src/test-map/world-collision.ts` | Collision world, ray traces, and spatial queries. |
| `packages/client/src/test-map/three-render.ts` | Three.js scene and rendering system. |
| `packages/client/src/test-map/update-scheduler.ts` | Frame-budgeted update scheduling. |

## Audio and accessibility

| Path | Responsibility |
|---|---|
| `packages/client/src/test-map/audio.ts` | Primary gameplay-audio controller. |
| `packages/client/src/test-map/audio-config.ts` | Audio configuration values. |
| `packages/client/src/test-map/audio-occlusion.ts` | Obstruction and occlusion calculations. |
| `packages/client/src/test-map/audio-utils.ts` | Shared audio math. |
| `packages/client/src/test-map/spatial-audio.ts` | Resonance Audio integration. |
| `packages/client/src/systems/audio/uiAudio.ts` | Global UI sound service. |
| `packages/client/src/test-map/accessibility-mode-manager.ts` | Accessibility-mode runtime state. |

## Parts, weight, inventory, and persistence

| Path | Responsibility |
|---|---|
| `packages/client/src/data/parts/parts.json` | Authoritative manually authored part definitions. |
| `packages/client/src/data/parts/types.ts` | Part, loadout, modifier, and resolved-stat types. |
| `packages/client/src/data/parts/catalog.ts` | Runtime catalog loading and persistence boundary. |
| `packages/client/src/systems/parts/statResolver.ts` | Integrity, instance-modifier, and chip-state resolution. |
| `packages/client/src/systems/parts/effectModifiers.ts` | Conditional part-effect evaluation. |
| `packages/client/src/systems/weight/mechWeight.ts` | Total weight and overencumbrance states. |
| `packages/client/src/data/items/` | Item definitions and types. |
| `packages/client/src/systems/inventory/` | Item lookup and inventory operations. |
| `packages/client/src/data/lootTables/` | Authored loot-table definitions and types. |
| `packages/client/src/systems/loot/lootGenerator.ts` | Injected-random loot generation. |
| `packages/client/src/systems/pickup/` | Pickup interaction and world representation. |
| `packages/client/src/systems/persistence/worldItemPersistence.ts` | World-item persistence. |

## Networking and shared code

| Path | Responsibility |
|---|---|
| `packages/client/src/net/ws-client.ts` | Client WebSocket adapter. |
| `packages/server/src/net/` | WebSocket protocol, sessions, and server transport. |
| `packages/server/src/simulation/` | Server-side input application and world ticks. |
| `packages/server/src/state/` | Server world-state construction. |
| `packages/shared/src/types/` | Shared network and world types. |
| `packages/shared/src/schemas/` | Shared runtime validation schemas. |
| `packages/shared/src/utils/rng.ts` | Seedable shared random-number support. |
| `packages/shared/src/trace.ts` | Shared decision tracing. |

## Tooling and tests

| Path | Responsibility |
|---|---|
| `scripts/check-runtime.mjs` | Check the forced build emitted every workspace runtime module. |
| `scripts/clean-generated.mjs` | Removes only known generated build and test output. |
| `scripts/validate-data.mjs` | Read-only authored-data validation entry point. |
| `scripts/lib/parts-catalog-validation.mjs` | Non-normalizing parts-catalog validator. |
| `scripts/sync-client-parts-json.mjs` | Copies the authoritative source catalog into client build output. |
| `scripts/apply-catalog-export.mjs` | Explicit, backed-up promotion of an exported catalog to source. |
| `tests/` | Automated regression tests run by `npm test`. |
| `tsconfig.tests.json` | Compiles TypeScript tests and production imports into ignored test output. |

- [D1.1 pause UI ownership and regression checklist](PAUSE_UI_AUDIT.md)
