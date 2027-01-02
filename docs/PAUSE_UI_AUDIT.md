# D1.1 Pause UI audit

2027-01-02 against dev ffce9bf and [Windows baseline](CURRENT_STATE.md#11-return-to-development-smoke-test) 6764201. Source inspection unless specified in the baseline. No UI moved.

## Ownership

Under packages/client, test-map.html owns pauseOverlay, pauseMenuTitle and the tab buttons and panels. In src/test-map/main.ts the click listeners select via setPauseDebugActiveTab. For each key below substitute the key into pauseDebugTab{key}Button and pauseDebug{key}Panel. Selection, aria-selected, visibility and focus must agree.

| Key | Audience and controls | Owner in main.ts and delegates | Intended entry focus |
| --- | --- | --- | --- |
| Runtime | Developer live telemetry | updatePauseDebugTabs → getRuntimeDebugOverlayLines, shared with F3 | pauseMenuTitle |
| Events | Developer event history | devEventLog, nextEventTag | pauseMenuTitle |
| Diagnostics | Developer status, log and export via diagnostics.export | getDiagnosticsStatusLines, pushDiagnosticLogEntry, clearDiagnosticsLog, diagnostic-report.ts | pauseDebugDiagnosticsContent, focusable |
| Tuning | Developer numeric inputs for heat, regen, cooling, movement, stagger, traction, drift, melee dash, pitch, volume and pickup range/interval | syncPauseTuningInputs and applyPauseDebugTuningValues | pauseMenuTitle |
| Inventory | Player supplies, resources, parts, use, drop, equip and container transfer | renderPauseInventoryTab populates pauseInventoryCategoryTabs, CardList, Summary and ActionStatus with the same prefix. useInventoryItem, dropInventoryItem, equipInventoryPart and pickupSystem | pauseInventoryAnchor or pauseCargoAnchor |
| Loadout | Player Garage slots, comparisons, equip, remove, chips and confirmation. Separate developer catalog controls | renderPauseLoadoutTab → garageView.render(). createGarageView binds pauseLoadoutSlotList, Title, Content and Summary. src/ui/garage/index.ts owns slot buttons and dialog, store.ts holds state, PartCard.ts renders parts | pauseLoadoutTitle then garageModalTitle-* in dialog |
| Controls | Player bindings and reassignment | renderPauseControlsTab and key capture with controls.ts defaults | pauseMenuTitle |

Inventory opens independently of Garage. Garage confirmation should restore the triggering control. B1 currently pulls focus back to the tab anchor. Keep getFinalPartStats, syncGarageLoadoutToDevParts, applySubsystemIntegrityState and syncAuthoritativeMechStats in the existing equip path. For D1.4 inspect getDevMechStatsSnapshot for health, heat, energy, regeneration, weight, mobility, ammo and targeting. Resolve B2 and B3 before reusing preview or overlay values.

## Transitions and keys

- Escape toggles pause. enterPausedState clears input and pauses audio. setPauseOverlayVisible handles HUD visibility and accessibility. pauseResumeButton calls resumeGame to restore clock, audio, queued spawn handling and gameCanvas. pauseExitButton navigates to ./index.html. Keep isPaused authoritative for simulation and preserve accessibility-mode-manager.ts focus stack.
- Enter near a container runs openContainerTransferOverlay, sets activeContainerTransferId and pauseOverlayMode, pushes pause focus and selects Inventory. closeContainerTransferOverlay pops and resumes. Check Escape through togglePause for stale transfer state.
- Backquote opens developer console at devConsoleInput. consoleResumeOnClose distinguishes hidden pause during gameplay from returning to paused Resume. Developer enemyEditorModal (spawn dummy) and weaponEditorModal (weapon edit on) need independent focus containment.
- Preserve binding capture and editable guards for input, textarea, select and contenteditable. Check map and typing guards before Escape handling for Garage modal, console, enemy editor, weapon editor, navigation and pause. Keep gameplayKeyboardInputEnabled gated by active surfaces. F2 map handling in input.ts precedes normal gameplay gating. M opens navigation at Cities during play. F5 saves, F3 toggles developer overlay, F4 dumps and F6 speaks overlay information.
- Defaults in controls.ts include WASD movement, Space jump, Q boost, F flight, E sonar, Z/X/C/V scans, G/H/T/N energy, health, coordinates and destination, R melee and Tab reload. Keypad 0 fires, 5 locks, 4/6 turn and 8/2 pitch or navigate subsystems while locked. Top-row 5 or unlocked 8+2 recenters. Keypad 1/3/7/9 select left hand, right hand, left shoulder and right shoulder respectively.

## Regression checklist for D1.2

1. Fix B1 first. Each paused frame calls updatePauseDebugTabs → setPauseDebugActiveTab → enterUiMode even when selection is unchanged. Focus only on entry or deliberate transition. Wait several frames after every Tab and Shift+Tab on all seven tabs. Assert focus stays on the control, including after a dialog closes.
2. Exercise every editable field with M, F2, Backquote, Escape and movement keys. Verify no unintended gameplay, reload or overlay. Rebind a control, cancel another and check conflicts.
3. Open console from game and pause. Exercise both editors, close topmost first, verify return focus, then check navigation and world map. Preserve developer access to logs, tuning, diagnostics export and overlays after separation.
4. Use inventory without Garage. Test crate Take All, cancellation and reopening normal pause. Confirm and cancel a swap, unequip, reload and compare ground load and flight capacity independently.
5. Check Resume, Escape and Exit separately. Verify simulation, input and audio resume once. Listen with NVDA for title, selected tab, dialog, action result and restored focus. Repeat live targeting and nearby explosion checks from the baseline.

## D1.2 results

Escape opens player tabs, initially Inventory. Choose Developer Tools before Resume to switch groups. Escape or Back to Pause restores the previous player section and focuses Developer Tools. Resume from either group restores gameplay. Live updates no longer reselect the current tab.

Muted isolated Chrome checks passed for B1 forward and reverse traversal, Enter on Developer Tools, traversal of all four developer tabs, Live Tuning input retention through M and F2, Diagnostics focus, Escape twice to canvas, and Resume followed by reopening player pause. F4 produced a console dump. Fresh plasma shots showed Last Heat Gain 6.60 at 1x and 52.80 at 8x. Repeat with NVDA, Garage dialogs, container transfers and editors before release.

## D1.3 results

Escape opens Mech Status at the pause heading. Tab and Shift+Tab traverse controls. Left and Right, Home and End select sections on the tab row. Player sections are Mech Status, read-only Loadout, Inventory and Cargo, Map and Objectives, Controls and Accessibility, and Options. Options toggles larger pause text for this page session. Map shows coordinates and the selected destination. Full status detail belongs to D1.4. Garage is now under Developer Tools only. Player inventory retains Use and Drop where applicable.

Muted Chrome checks covered six sections, navigation keys, M and F2 during pause, the larger text toggle, Developer Tools and Garage return, cancellation of F2 binding capture, Parts category focus, crate-only actions, Escape to canvas and reopening after a crate. Restore context visibility before focusing the heading. Verify announcements with NVDA separately.

## D1.4 results

Mech Status groups condition, resources, mobility, defense and combat under headings. main.ts supplies the runtime values to mech-status.ts on opening or selecting the section. The status list has live announcements off. Garage state loads on initialization, changes and reset. Rebuilding it on every stats refresh previously cleared offline and damaged parts.

Muted Chrome checks on isolated profiles included a 360 px viewport without horizontal status overflow, firing plasma, locking a dummy and selecting its left arm, and firing a pistol with 9 of 10 rounds remaining. After part.set LeftHand integrity 20 and part.set Generator offline, opening pause twice across a resume and F3 retained both faults. Garage preview, status and F3 matched after Basic Wheels at 2008 kg total, 1600 kg ground and 1680 kg flight (B2 and B3). Repeat navigation with NVDA and magnification.

## D1.5 results

On Loadout, Enter jumps to the first slot. Tab and Shift+Tab navigate slots. Enter or Space expands a summary. main.ts reads the ten managed slots and four weapon mounts from the Garage store. loadout-inspection.ts combines live subsystem integrity and readiness with separately labeled Garage-resolved stats, effects and chip support. Standby identifies an unselected weapon and does not promise immediate firing. Only Developer Tools exposes Garage editing.

Muted Chrome checks covered Enter, reverse traversal, resume to canvas, an offline generator, Left Hand at 20 of 130 integrity, selected minigun and a swap to Basic Wheels with 1600 kg rated load. All 14 slots expanded at a 360 px viewport with no horizontal list overflow or editing controls. Repeat with NVDA for disclosure announcements.

## D1.6 results

Map and Objectives hosts the existing world map canvas. Choose destination opens the same Navigation menu as M while simulation stays paused. Escape or M closes that layer and restores focus to Choose destination. The Objectives heading holds the shared destination and a mission empty state until missions exist. Options links to Controls and Accessibility and exposes text size and four audio categories through the existing audio controller. Key capture explains swaps and reserves fixed interface shortcuts. Inventory keeps the existing cargo manager. Only Energy Cells currently implement Use. After the final item leaves a stack, focus returns to its category.

Muted Chrome checks covered selecting NovaCity at 264 world units, clearing it, returning to gameplay and reopening the fullscreen map, toggling navigation cues in Options and with V, swapping W and F2 both ways, canceling with Escape and rejecting M and Backquote. Using the last Energy Cell restored 30 EP and focused Supplies. Dropping the last scrap focused Resources. Listening, NVDA and the separate B4 reload issue remain open.
