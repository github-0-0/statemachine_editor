# Monophonic FSM editor: refactor and architecture plan

Merged from the original refactor plan, its amendments and the implementation review.

`[x]` means implemented. Tests: `npm test` for the core, `python3 tests/machines_test.py` for several state machines, `python3 tests/browser_test.py` for undo and the main features, `python3 tests/editing_test.py` for fields, clicks and shortcuts, `python3 tests/saves_test.py` for saves, `python3 tests/board_test.py` for gestures on the board, `python3 tests/files_test.py` for odd project files, `python3 tests/access_test.py` for contrast, keyboard use and names, `python3 tests/model_test.py` for robot models.

## Decisions

- Zero build: native ES modules, no bundler and no TypeScript.
- **Code export is planned as Phase 6.** Saving writes the project and the generated Java into the robot code project, like PathPlanner. The Java builds the state machine with the robot library. `.mono.json` project import/export stays.
- Trigger-to-trigger chaining stays. A chain means that all of its triggers must be true.
- **Auto control uses a higher-level state machine** (Phase 7), whose states choose what the state machine below it does. The same nesting gives sub-state machines, such as an "armlevator".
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

The app has four tabs: FSM Editor, Hardware & Subsystems, Saves & Export, and 3D Preview. The hardware tab lists subsystems and sensors, and edits the selected one. State machines have their settings in the inspector of the FSM Editor. The store holds states, triggers, subsystems, sensors and state machines by stable ID. Board nodes and references use IDs, never names.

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
- [x] Sensors: DIO, CANrange, CANcoder, Pigeon 2, vision camera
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

## Decisions in the graph

One graph for auto and teleop: some paths wait for a decision, which is on or off. The rules are in `ARCHITECTURE.md`.

- [x] A decision is a trigger preset, as in the robot library, where `SmDecision` is an `SmTrigger`. Older files, which had decisions as a list of their own, are converted.

## Quality of life

The aim is ergonomics: fewer clicks, less travel, and nothing changed by accident. The numbers were measured before the work.

- [x] **1. Connecting nodes:** a click only selects. Arrows start from a small handle and can be chained from node to node. Two-way arrows are drawn apart, which changes how existing drawings look. Double-clicking a trigger while an arrow waits must not create an arrow. Before: 4 clicks per transition, and clicking two nodes just to look at them connected them. After: 3 clicks, or 2 per transition in a longer path, or 2 drags.
- [x] **2. Adding nodes:** Enter adds, new nodes land in free space, and an empty board shows how to start. Before: 40 clicks and 10 drags for a five-state graph. After: 13 clicks and no drags.
- [x] **3. Saving:** Ctrl+S anywhere, the project name and an unsaved mark in the header, "New project", and the open project marked in the list. Before: 3 clicks and 2 tab changes. After: no clicks with Ctrl+S, or 1 with the button.
- [x] **4. Room to work:** narrower side panels, one key that hides both, and "fit to screen". Before: the board had 731 of 1366 px. After: 846 px, or 1290 px with both panels hidden.
- [x] **5. Assigning substates:** one table of states against subsystems, with copying from another state. Before: 55 clicks for 5 states and 5 subsystems. After: 51 clicks, or 25 if the states are similar.
- [x] **6. Finding problems:** warnings on the FSM tab, a click goes to the problem, and errors stay until closed.

If time runs short, drop step 6 first, then step 5. Not included: Java export (Phase 6), simulation, touch support. Automatic layout came later: the **Organize** button.

Asked for during this work:
- [x] **State and trigger names:** a state and a trigger can have the same name.
- [x] **Trigger copies:** presets number themselves, and one trigger can be on the board several times, so that parallel paths (L1, L2, L3, each through SCORE to its own state) share one trigger.

## Phase 5: versioning

- [x] Every project has a format name and version (`monophonic-project`, version 5 since decisions are triggers; earlier drafts without one load unless they hold values outside today's limits, and the message names the value)
- [x] Files from a newer version are refused with a clear message

The editor was never released before this rewrite, so there are no old saves to convert.

## Phase 6: robot project and code export

Target: the robot library at [github-0-0/states](https://github.com/github-0-0/states), package `org.redtierobotics.lib.subsystem`. Checked against commit `57b55ab`; the library is still changing, so check it again before starting. Its `Superstructure` was converted to a project by hand: 11 states and 14 paths, all of which fit.

The editor works inside the robot code project, like PathPlanner, so the state machine is versioned in git with the code that uses it.

- [ ] **Open robot project:** choose the project's folder once. The editor recognizes it by `.wpilib/wpilib_preferences.json`, lists the state machines in it, and remembers it for the next visit.
- [ ] **Save writes both files**, with Ctrl+S or the save button:
  - the project, as `monophonic/<name>.mono.json` in the root of the robot project. Not in `src/main/deploy`, because the robot does not read it.
  - one generated Java class that builds a `StateMachine`, in a `generated` package. It is never edited by hand, and says so at the top.
- [ ] **Nothing is lost:** the editor writes only its own files, and asks before replacing one that changed since it was opened, for example through `git pull`. If the project cannot be turned into Java yet, it is still saved, and the old Java file stays.
- [ ] **Without folder access:** browsers can open a folder only in Chromium (Chrome, Edge), and only on `https` or `localhost`. Firefox and Safari keep saving in the browser, and download the two files instead.
- [x] **Starting state:** the default state of each machine, for `setDefault`.
- [ ] **Checks before generating:** the editor lists what is missing, with links to it, instead of writing code that fails on the robot.
- [ ] **Test:** the generated code of an example project compiles against the library.

How the project maps to the library:

| Editor | Java |
|---|---|
| Subsystem | `TalonFxSubsystem`, with its motor, followers and changed TalonFX settings |
| Substate from a template | `getControlModeState(mode, value, name)`. The 14 templates match the 14 `ControlMode` values |
| Custom substate or trigger | The symbol, which robot code must provide |
| Subsystem and all its substates | `registerSubsystem(subsystem, Set.of(...))` |
| State | `machine.createSuperstate(Substates.of(...), name)` |
| Path from state to state | `registerTransition(from, trigger, to)`, one for each path |
| Decision | `SmDecision.named(name)` |
| Triggers in a row, NOT | `a.and(b)`, `a.not()` |
| Default state | `setDefault(state)`, then `start()` when the mode begins |

To settle, because the editor and the library differ today:
- **"Unchanged" subsystems:** the library needs a substate for every subsystem in every superstate. Either the library learns to leave one alone, or the export refuses.
- **Gain slot, FOC and feedforward:** substates have them, `getControlModeState` does not take them.
- **Linear subsystems:** setpoints in meters, but positions in the library are angles. A drum or sprocket size is needed.
- **TalonFX settings:** the robot code sets current limits and peak voltages, which the editor does not have.
- **Finished:** the library has no way to ask whether a state is finished. The robot code checks each motor with its own tolerance, which the editor does not have either.
- **Order:** the first true trigger wins, in the order of registration. The editor does not show or set an order.
- **Triggers with a memory** (timer, debounce, edges): the library reads a trigger only while its state is active, so an old value can be left over from the last visit. A debounce then lets a single bad reading through at the first moment of a state. They need a reset when the state is entered.

## Phase 7: nested state machines

The library's owner makes a state machine a kind of subsystem, and a superstate a kind of state. A state of the upper machine then chooses a superstate of the lower one, the way it chooses a substate of a motor.

- **One machine on top for each auto routine, and one for teleop.** Only the one for the current mode runs. All of them share the machine below, and tell it which state to go to. An auto machine steps through its routine, with triggers such as "arrived" and timers. The teleop machine changes state on the driver's buttons.
- **Decisions belong to the lower machine.** The state chosen from above is its target. The decisions on the way to it turn on, and all others turn off. Nobody sets a decision by hand.
- **When the mode changes,** for example from auto to teleop, the shared machine gets its default state as the new target. It finishes the state it is in, and goes there along its own paths.
- **Sub-state machines:** an "armlevator" combines arm and elevator, with its own states and safe paths between them. The machine above sees one subsystem.
- **Choosing a state of a lower machine sets a goal.** The lower machine never jumps: it goes there along its own paths, so an armlevator does not collide. The upper machine can wait for it with an "arrived" trigger.
- **The path to a goal is the one with the fewest states.** If two are equally short, the state names decide for now: at the first state where the paths differ, the one that comes first in the alphabet wins.
- **A state is finished when its chosen subsystems have reached their substates.** The user chooses them for each state. By default, all of them count.
- **If the goal changes on the way,** the lower machine first finishes the state it is in, then takes the path to the new goal.

In the editor:
- [x] A project holds several state machines, each with its own board. Files with one machine still open (`VERSION` goes up, and old files are converted).
- [x] A state machine is listed with the subsystems, and its states are offered as its substates, also in the substates table.
- [x] Opening a machine from the one above and going back, with the path shown.
- [x] A trigger preset "arrived": a chosen lower machine has reached its goal, and that state is finished.
- [x] The inspector of a state lists its subsystems with a checkbox each: which ones must be finished. All are checked by default.
- [x] Checks: no machine contains itself, each subsystem belongs to one machine (machines on top take turns, so they can share one), and every state chosen from above can be reached along the lower machine's paths.
- [x] The 3D preview shows a chosen state through all levels.
- [x] A default state for each machine.
- [ ] Export writes the lower machines first.

Settled in the library: a superstate knows its machine (`createSuperstate`), a machine runs the ones below it (`periodic`), and nothing moves before `start()`.

## Work order

1. Phase 0 hardening and tests
2. Phase 1 gaps
3. Phase 2 verification
4. Phase 3
5. Interface polish
6. Phase 5
7. Phase 4
8. Decisions in the graph
9. Quality of life
10. Phase 6 (robot project and code export)
11. Phase 7 (nested state machines)
