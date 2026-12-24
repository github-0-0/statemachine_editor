# Monophonic FSM editor: refactor and architecture plan

Merged from the original refactor plan, its amendments and the implementation review.

`[x]` means implemented. Tests: `npm test` for the core, `python3 tests/browser_test.py` for undo and the main features, `python3 tests/editing_test.py` for fields, clicks and shortcuts, `python3 tests/saves_test.py` for saves, `python3 tests/board_test.py` for gestures on the board, `python3 tests/files_test.py` for odd project files, `python3 tests/access_test.py` for contrast, keyboard use and names, `python3 tests/model_test.py` for robot models.

## Decisions

- Zero build: native ES modules, no bundler and no TypeScript.
- **Code generation is out of scope.** No `exportJava()`, Code JSON preview or `export.js`. `.mono.json` project import/export stays.
- Trigger-to-trigger chaining stays. How chains compile to code is decided when export is designed again.
- The right sidebar is an inspector for the selected state, trigger or edge.
- TalonFX configuration covers only the subset listed under Phase 2.
- Per-follower overrides are deferred. Remote sensor selection is out of scope unless the schema grows.

## Architecture

| Folder | Responsibility |
|---|---|
| `src/core/` | Store, history, project persistence, registry, hardware schema, device addresses |
| `src/graph/` | Viewport, dragging, selection, arrows, nodes, NOT blocks |
| `src/views/` | Sidebar lists, inspector, hardware, saves, preview placement |
| `src/preview/` | Joint poses, robot models, 3D scene |
| `src/ui/` | Shared controls, modals, banner, inline rename, app shell |

The app has four tabs: FSM Editor, Hardware & Subsystems, Saves & Export, and 3D Preview. The hardware tab lists subsystems, sensors, decisions and requests, and edits the selected one. The store holds states, triggers, subsystems, sensors, decisions and requests by stable ID. Board nodes and references use IDs, never names.

## Phase 0: core reliability

Done:
- [x] Module split and the original HTML, CSS and graph fixes
- [x] ID-keyed store, snapshot undo/redo
- [x] Board is validated before it is replaced on load

Hardening:
- [x] Store rejects duplicate IDs, unknown kinds, missing fields and updates to missing entities
- [x] Callers cannot change entities except through the store
- [x] Validate nested IDs (substates, followers), entity fields, and references (trigger parameters, state assignments)
- [x] Reject two nodes pointing at one entity
- [x] Check that every mutation is one undo step (20 edit types checked in the browser test)
- [x] Automated tests: Node's test runner for store, serialization and history; browser tests for the graph

Done when invalid projects cannot partly replace the workspace, invalid edits fail predictably and every edit can be undone and redone.

## Phase 1: application views

- [x] Tabs, state and custom-trigger inspector, NOT toggle
- [x] Save, load, delete, import, export, unsaved badge
- [x] Edge selection and inspector (endpoints, delete)
- [x] Project rename and duplicate, with a rule for duplicate names
- [x] Last-saved time and state, trigger, subsystem and sensor counts
- [x] Check the unsaved badge and undo history across save, load and import

## Phase 2: hardware and TalonFX

Implemented:
- [x] Subsystems with unit basis, leader CAN ID and bus, followers (aligned or opposed)
- [x] Sensors: DIO, CANcoder, Pigeon 2, vision camera
- [x] Duplicate CAN ID (per bus and device type) and DIO port warnings
- [x] TalonFX editor with per-field and per-group reset, copy and paste

Supported Phoenix 6 subset (target Java 26.3.1):

| Group | Fields |
|---|---|
| MotorOutput | `Inverted`, `NeutralMode` |
| Feedback | `SensorToMechanismRatio` |
| MotionMagic | `MotionMagicCruiseVelocity`, `MotionMagicAcceleration`, `MotionMagicJerk`, `MotionMagicExpo_kV`, `MotionMagicExpo_kA` |
| Slot0 | `kP`, `kI`, `kD`, `kS`, `kV`, `kA`, `kG`, `GravityType`, `StaticFeedforwardSign`, `GravityArmPositionOffset`, `GainSchedBehavior` |

Followers inherit the leader's configuration. `configOverrides` is stored but has no editor.

Verified:
- [x] Test conflicts across leaders, followers and CAN sensors, and DIO ports
- [x] Reject invalid or missing addresses, including in imported files (CAN IDs 0-62, DIO ports 0-25)
- [x] Test that pasted configurations are independent copies
- [x] Check setting names and defaults against 26.3.1 (CTRE's Java docs and source)

## Phase 3: templates and custom entries

- [x] Trigger templates: button, beam break, at setpoint, current spike, timer, vision aligned
- [x] Substate templates: neutral, duty cycle, voltage, velocity voltage, Motion Magic position, custom
- [x] Explicit `source: "template" | "custom"` on triggers and substates (`kind` is the entity type)
- [x] Validate parameters against the registry, and TalonFX settings against CTRE's limits
- [x] Detect and show references to deleted sensors, subsystems and substates
- [x] More substate templates: torque-current FOC, velocity Motion Magic, position voltage, position torque-current FOC, Motion Magic Expo
- [x] Template parameters `slot`, `enableFOC` and `feedforward`

The registry keeps the shape of a future `manifest.json`, generated by the robot library, so it can be swapped in later.

Done when every template has a parameter schema, invalid values cannot enter a project, renames keep references and missing references are reported.

## Interface polish

- [x] Subsystem editor: narrower layout, so controls do not stretch across the page
- [x] Everywhere else: larger line height
- [x] Subsystem editor split: a list, then motors and TalonFX settings beside substates
- [x] Same height for inputs, dropdowns and buttons (`--control-height` in `g.css`)

## Phase 4: 3D preview

The preview appears where you work, using one shared Three.js view that moves between places:

- [x] **States:** selecting a state shows a preview in the inspector, with every subsystem posed at its assigned substate. Unassigned subsystems stay at rest and are marked "Unchanged".
- [x] **Subsystems:** the subsystem editor shows a preview above the substates, with that subsystem highlighted. Clicking a substate moves it to that setpoint, and editing the setpoint updates it live.
- [x] The 3D Preview tab becomes the full-size view and the place to set up the model.

Model and data:

- [x] Placeholder model from basic shapes, so the preview works without CAD
- [x] Optional `visualization` on each subsystem: `motion` (`linear` or `rotational`), `axis`, `scale`, `offset`
- [x] Load a binary glTF (`.glb`) plus `robot-model.json` for joint pivot, axis, motion type and limits. Adds `jointName` to `visualization`. Tested with a generated model only, not yet with a real CAD export.

Rules:

- Only position setpoints give a pose. Velocity setpoints spin the joint. Voltage, current, duty cycle, neutral and custom substates have no known position, so the preview says so instead of guessing.
- Setpoints use the subsystem's unit basis. Joint limits clamp the preview and show a warning.
- Three.js is copied into the project (no internet needed) and loaded only when a preview is first shown.
- The preview never changes the project and adds no undo steps.

Done when selecting any state shows its pose, editing a position setpoint moves the joint, and the editor still works without WebGL.

## Decisions and requests

One graph for auto and teleop: the graph waits for a decision or a request, and robot code sets them. The rules are in `ARCHITECTURE.md`.

- [x] Data: `decision` and `request` entities, the trigger templates "Decision is" and "Requested", file checks and deleted-link warnings
- [x] Interface: lists and editors for both, and dropdowns in the trigger inspector

## Quality of life

The aim is ergonomics: fewer clicks, less travel, and nothing changed by accident. The numbers were measured before the work.

- [ ] **1. Connecting nodes:** a click only selects. Arrows start from a small handle and can be chained from node to node. Two-way arrows are drawn apart, which changes how existing drawings look. Double-clicking a trigger while an arrow waits must not create an arrow. Before: 4 clicks per transition, and clicking two nodes just to look at them connected them.
- [ ] **2. Adding nodes:** Enter adds, new nodes land in free space, and an empty board shows how to start. Before: 40 clicks and 10 drags for a five-state graph.
- [ ] **3. Saving:** Ctrl+S anywhere, the project name and an unsaved mark in the header, "New project", and the open project marked in the list. Before: 3 clicks and 2 tab changes.
- [ ] **4. Room to work:** narrower side panels, one key that hides both, and "fit to screen". Before: the board had 731 of 1366 px.
- [ ] **5. Assigning substates:** one table of states against subsystems, with copying from another state. Before: 55 clicks for 5 states and 5 subsystems.
- [ ] **6. Finding problems:** warnings on the FSM tab, a click goes to the problem, and errors stay until closed.

If time runs short, drop step 6 first, then step 5. Not included: Java export, simulation, automatic layout, touch support.

## Phase 5: versioning

- [x] Every project has a format name and version (`monophonic-project`, version 2; earlier drafts without one load unless they hold values outside today's limits, and the message names the value)
- [x] Files from a newer version are refused with a clear message

The editor was never released before this rewrite, so there are no old saves to convert.

## Work order

1. Phase 0 hardening and tests
2. Phase 1 gaps
3. Phase 2 verification
4. Phase 3
5. Interface polish
6. Phase 5
7. Phase 4
8. Decisions and requests
9. Quality of life
