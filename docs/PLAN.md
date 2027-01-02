# Monophonic FSM editor: refactor and architecture plan

Merged from the original refactor plan, its amendments and the implementation review.

`[x]` means implemented. Tests: `npm test` for the core, `python3 tests/machines_test.py` for several state machines, `python3 tests/building_test.py` for building on the board, `python3 tests/browser_test.py` for undo and the main features, `python3 tests/editing_test.py` for fields, clicks and shortcuts, `python3 tests/saves_test.py` for saves, `python3 tests/robot_project_test.py` for the robot project's folder, `python3 tests/board_test.py` for gestures on the board, `python3 tests/files_test.py` for odd project files, `python3 tests/access_test.py` for contrast, keyboard use and names, `python3 tests/model_test.py` for robot models, `python3 tests/build_test.py` for the types and the finished build.

## Decisions

- **Vite and TypeScript** serve, check and bundle the editor. They are needed only for development: the finished editor is static files, and still has no runtime packages besides the copy of Three.js. Until step C of [the framework trial](#look-back-then-try-a-framework), there was no build step.
- **Code export is planned as Phase 6.** Saving writes the project and the generated Java into the robot code project, like PathPlanner. The Java builds the state machine with the robot library. `.mono` project import/export stays.
- Trigger-to-trigger chaining stays. A chain means that all of its triggers must be true.
- **Auto control uses a higher-level state machine** (Phase 7), whose states choose what the state machine below it does. The same nesting gives sub-state machines, such as an "armlevator".
- The right sidebar is an inspector for the selected state, trigger or edge.
- TalonFX configuration covers only the subset listed under Phase 2.
- Settings of its own for a follower are deferred. Remote sensor selection is out of scope unless the schema grows.

## Architecture

| Folder | Responsibility |
|---|---|
| `src/core/` | Store, history, project persistence, registry, hardware schema, device addresses |
| `src/graph/` | Viewport, dragging, selection, arrows, nodes, NOT blocks |
| `src/views/` | Sidebar lists, inspector, hardware, saves, preview placement |
| `src/preview/` | Joint poses, robot models, 3D scene |
| `src/ui/` | Shared controls, modals, banner, inline rename, app shell |

The app has seven tabs: FSM Editor, Substates, Hardware, Subsystems, Saves & Export, 3D Preview and Problems. The Hardware tab has a card for each motor and sensor. The Subsystems tab lists the subsystems, and edits the selected one. State machines have their settings in the inspector of the FSM Editor. The store holds states, triggers, subsystems, sensors and state machines by stable ID. Board nodes and references use IDs, never names.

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
- [x] Motors with CAN ID and bus, subsystems with unit basis, a leader and followers (aligned or opposed)
- [x] Sensors: DIO, CANrange, Canandcolor, CANcoder, Pigeon 2 and 3, vision camera
- [x] Duplicate CAN ID (per bus and device type) and DIO port warnings
- [x] TalonFX editor with per-field and per-group reset, copy and paste

Supported Phoenix 6 subset (target Java 26.3.1):

| Group | Fields |
|---|---|
| MotorOutput | `Inverted`, `NeutralMode` |
| Feedback | `SensorToMechanismRatio` |
| MotionMagic | `MotionMagicCruiseVelocity`, `MotionMagicAcceleration`, `MotionMagicJerk`, `MotionMagicExpo_kV`, `MotionMagicExpo_kA` |
| Slot0 | `kP`, `kI`, `kD`, `kS`, `kV`, `kA`, `kG`, `GravityType`, `StaticFeedforwardSign`, `GravityArmPositionOffset`, `GainSchedBehavior` |
| CurrentLimits | `StatorCurrentLimit`, `StatorCurrentLimitEnable`, `SupplyCurrentLimit`, `SupplyCurrentLimitEnable` |

The card shows plainer names for them, such as "Gear ratio" (`src/views/config-names.ts`).

Followers inherit the leader's configuration.

Verified:
- [x] Test conflicts across leaders, followers and CAN sensors, and DIO ports
- [x] Reject invalid or missing addresses, including in imported files (CAN IDs 0-62, DIO ports 0-25)
- [x] Test that pasted configurations are independent copies
- [x] Check setting names and defaults against 26.3.1 (CTRE's Java docs and source)

## Phase 3: templates and custom entries

- [x] Trigger templates: button, beam break, object near, color seen, at setpoint, current spike, timer, target seen, drive aligned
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

This was on hold until an export kept the mates of the CAD. Newer exports have them in a `mates.json`, so work goes on. What real robots need:

- [x] **Slanted linear mechanisms:** they slide in the direction of their mate, whatever it is. Tested only with a made-up robot.
- [x] **Stages of an elevator:** a linear relation moves them in proportion to each other. Tested with a real robot that has two stages at 1:1, a pivot and a wrist.
- [x] **Linkages,** such as a 4-bar intake: one motor moves several parts that depend on each other. Tested with a real 4-bar intake. A linkage that needs two motors, such as a 5-bar, is still moved by one subsystem only.
- [x] **Continuous elevators:** without a relation, every stage sits as low as its hardstops allow. Tested only with made-up robots.
- [ ] **Order of a ratio:** which of the two mates it multiplies is a guess, because the only real export has 1:1. Other ratios are very rare, so this can stay.
- [ ] **Gears, racks and screws:** these relations are named as not supported.

The preview appears where you work, using one shared Three.js view that moves between places:

- [x] **States:** selecting a state shows a preview in the inspector, with every subsystem posed at its assigned substate. Unassigned subsystems stay at rest and are marked "Unchanged".
- [x] **Subsystems:** the subsystem editor shows a preview above the substates, with that subsystem highlighted. Clicking a substate moves it to that setpoint, and editing the setpoint updates it live.
- [x] The 3D Preview tab becomes the full-size view and the place to set up the model.

- [x] **The field:** if a state machine runs a swerve drive, the robot is on the 3D field, at its point or driving along its path. Not shown: the red alliance, constraint zones, and where a robot is that a person drives.

Model and data:

- [x] Placeholder model from basic shapes, so the preview works without CAD
- [x] Optional `visualization` on each subsystem: `motion` (`linear` or `rotational`), `axis`, `scale`, `offset`
- [x] Load a binary glTF (`.glb`) plus `robot-model.json` for joint pivot, axis, motion type and limits. Adds `jointName` to `visualization`.
- [x] Load the `.zip` that FRCShaper exports, or any AdvantageScope robot folder. Tested with two real robots, one with a sliding joint.
- [x] Save the model with its project, in the browser and in the exported file.
- [x] Read the mass and inertia of each part from `mates.json`, and fill in the simulation of a subsystem with them. Tested only with made-up robots.
- [x] Let the user correct which part sits on which, and move the stages of a telescope or elevator together.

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

## More intuitive

Goal: someone who has never seen the editor can build a working state machine without reading the guide, and nobody who knows it gets slower.

### What is wrong today

Found by using the editor like a newcomer, on an empty project and on the mock robot (11 states), in a window of 1366 x 768.

| # | What happens | Why it matters |
|---|---|---|
| 1 | A trigger without a sensor, a misspelt button, an arrow that leads nowhere and a missing default state: the editor reports none of them | A project can look done and not work |
| 2 | An arrow dropped on the empty board disappears. A state dropped on a state gives an error. A double-click on the empty board does nothing | These are the first things people try |
| 3 | The settings of a new trigger do not open, so each one takes another click to find | Easy to forget, and see 1 |
| 4 | With 11 states, the form that adds a trigger is 1012 px down and the link to the guide 1724 px | Both are out of sight when they are needed |
| 5 | Nothing on the board or in the list shows which state is the default one | You cannot see where the robot starts |
| 6 | Words from the code: `==>`, FSM, TalonFxSubsystem, DIO_DIGITAL_INPUT, "non-subsystem", "Edge" | They have to be explained |
| 7 | The tabs are not in the order of the work: the tutorial starts with the third one. Empty tabs say what to add elsewhere, without a way there | It is unclear what comes next |
| 8 | The Substates table cannot add a substate or show its value, and 6 subsystems do not fit into the window | Many trips to the Hardware tab |
| 9 | The Hardware tab lists problems of state machines too | It should hold only hardware |
| 10 | After Organize, the mock robot is shown at 32%, with letters 4.5 px high | It cannot be read |

### Ways to do it

1. **Polish:** better words, hints and links. Little work, but it leaves 1 to 4, which cost the most.
2. **Build on the board, and say what is missing** (recommended): the board is where things are made, the left panel becomes a short list, and the editor names what is unfinished. It keeps the look, the tabs and the shortcuts.
3. **A guided mode** that asks one question after another. Good for the first ten minutes, then in the way, and a second interface to maintain.

### Steps

Each step works by itself, and is tried by hand before the next one starts.

- [x] **1. Build on the board.** (The dots are gone since the redesign below.) Clicks for the tutorial's path with all triggers opened: 24 before, 14 after. Also the N key, which adds what comes next without the mouse.
  - Drop an arrow on the empty board, or click there while one waits: a menu opens at that place. After a state it offers the trigger presets and the triggers that exist. After a trigger it offers a new state, the states that are not on the board, and another trigger.
  - The menu then asks for the name. Enter adds the node there, connected, and the arrow then waits at it. So a whole path needs no trip to the side panel.
  - Drop a state on a state: the same menu, and the trigger goes between the two.
  - Double-click the empty board: a new state, ready to be named.
  - Something new is selected, so its settings are open. Typing several names in a row still works.
  - Adding a node, its arrow and its name is one undo step. Escape closes the menu and adds nothing.
- [x] **2. Say what is missing.**
  - A second, orange list next to the red problems: "2 to finish". A click goes to the field, as for problems.
  - It names: a trigger without its sensor, subsystem or state machine; a trigger that nothing leads to, or that leads nowhere; a state that cannot be reached from the default state, or has no way out; a NOT block that is on no trigger.
  - An orange mark on the node and its row. Red stays for what contradicts itself.
  - The controller button is chosen from a list. A name in an old file that is not on it stays, and is named in the list.
  - The default state has a START mark on the board and in the list. Every state machine has it from the start: it is called DEFAULT, is always on the board, and cannot be renamed or deleted.
  - One button in the header for both lists, on every tab. The bar on the Hardware tab goes away.
  - A trigger that is on no board is only kept for later, so it is not named. Neither is the only node on a board.
  - The mock robot (apart from its known problem) and the finished tutorial must have nothing to finish. Phase 6 needs the same checks before it writes code.
- [x] **3. A short left panel.** (The rows were later changed back, see the redesign below.)
  - **+ State** and **+ Trigger** stay at the top while the list scrolls. A trigger is chosen from the same menu as in step 1, which also has custom code and NOT.
  - One slim row for each state and trigger. Its buttons appear on the row that is pointed at, focused or selected: **Place** (put on the board) or **Copy** (add a copy of a trigger), ✎ and ×. What is not on the board has a faded row.
  - The guide, dark mode and flat style move to the header.
  - Opening and organizing never zoom below 60%, and then start at the default state. **Fit** still shows everything.
- [ ] **4. Plain words.**
  - Tabs in the order of the work: Hardware, State Machine, Substates, 3D Preview, Projects. The editor still opens on State Machine.
  - Edge becomes Arrow. DIO_DIGITAL_INPUT becomes "Digital input (beam break, switch)", and so on. The dropdown with one kind of subsystem goes away. What the user must type into code stays as it is there.
  - A short explanation on settings that need one: debounce, tolerance, gain slot, FOC, feedforward, "must be finished", "unchanged".
  - Each empty tab says what it is for, and has a button that goes to the missing part.
- [ ] **5. Fewer trips between tabs.**
  - The Substates table shows values, such as "HOME (0 deg)", and each dropdown ends with "New substate…".
  - The name of a state goes to it on the board, and the name of a subsystem to its settings.
  - Narrower columns, so that 6 subsystems fit into 1366 px.
- [ ] **6. Start from an example.** The empty board offers the finished robot of the tutorial, to look at and take apart.

### Rules

- The file format, the shortcuts and the look stay. No new dependencies.
- One edit is one undo step. Everything works with the keyboard and has a name for screen readers.
- The tutorial and its pictures change with each step. Clicks for the tutorial's robot are counted before step 1 and after each step, and must never go up.

Not included: saving by itself (Phase 6 changes how saving works), touch support, simulation.

## Redesign after trying it with users

Asked for by users who tried steps 1 to 3. This takes back parts of them: the dots, the START label and the slim rows.

- [x] **1. The board.** Connecting by clicking one node and then the other, without dots. A right-click opens a menu with Inspect, what comes next, Rename, NOT, a copy and Delete. The Delete key and a double-click delete. No START label, because there is always a state DEFAULT. The state and trigger rows look as they did at first, and the card that adds a state is back. No line follows the pointer, and only several selected nodes have a border. Problems have a tab of their own, with their number in its name.
- [x] **2. A Hardware page.** One card for each motor, edited there: name, CAN ID, bus and settings. Sensors have cards there too. A subsystem chooses its leader and followers from dropdowns, on a tab of its own. Project format 6 has motors as items of their own, and older files are converted.
- [ ] **3. Subsystems and 3D Preview on one page.** Waited while the 3D preview was on hold, which is [over](#phase-4-3d-preview).

## Look back, then try a framework

Done after step 3 of "More intuitive". Steps 4 to 6 wait until the trial below is decided.

### Answers

**Was working without a build step the right choice?** Yes at the start, not any more. The code can be bundled as it is, in 0.2 seconds, so nothing about it has to be undone.

| | Now | Bundled |
|---|---|---|
| Files loaded at the start | 55 | 5 |
| Time to start, on the same computer (Chromium, Firefox) | 0.49 s, 0.56 s | 0.14 s, 0.20 s |

What it cost was not speed, but code of our own: 372 lines in `src/ui` for redrawing, presses, controls and renaming, with rules that 15 files follow. There are also no types, so a wrong name is only found by running the page.

**Did the system get too complicated for the coder?** In one place. 9 of the 54 modules import each other in a circle: the project file, the menu, the board and the lists. The reason is that the board has no data of its own. The place of a node is read back from the style of its element on the page. So saving, undo and Organize all need a page, and a change to the board often touches many files (21 for the state DEFAULT, 20 for nested state machines). A framework alone does not solve this.

The coders were not the largest cost. Of all tokens, 61% went into the long main chat, 27% into coders and 12% into reviewers. A new chat for each step saves more than any change to the code.

**Is testing in a virtual browser the right choice?** Yes, but not for everything, and not all of it each time.
- It found what nothing else would, such as a focus ring missing only in Firefox.
- Firefox takes 58% of the time of a full run. Chromium alone would need about 3 minutes instead of 8.
- 19 of 114 measured checks take 55% of their time.
- Much of what is checked is logic, such as undo, copies and free places. It runs in a browser only because the board has no data of its own.
- Which checks ever caught a real bug cannot be told from the logs: they also hold checks that had to fail first, and runs without a screen for 3D.

### Steps

- [x] **A. Give the board its own data.** Nodes, arrows, NOT blocks and their places live in plain data like states and triggers. The page only shows them. The circle of imports goes, and checks of logic move from the browser to Node. Needed with or without a framework.
- [x] **B. A shorter test run.** While working: Node, and Chromium for what changed. Before a push: everything in Chromium. Firefox: once before a merge into `main`. 66 of 253 browser checks are gone: those that Node also covers, rare mouse gestures, and rare cases of the 3D camera. Six slow ones try fewer cases.
- [x] **C. A build step with types:** Vite and TypeScript, file by file, with no change to what the editor does. The types cover all of `src/`. The tests and the guide stay plain JavaScript and Python.
- [ ] **D. Trial: the Substates table in React.** First the same table with the same tests. Then step 5 of "More intuitive" is built on it, which shows how much work a change is. Nothing is done twice.
- [ ] **E. Decide** with the numbers of D: port all panels and tabs, or stop there. The board comes last, if at all: React Flow could replace part of its 1866 lines, but NOT blocks, waypoints and two-way arrows are our own.

React, because most people and coding agents know it, and because React Flow exists for the board. The project format, undo as whole snapshots, the shortcuts and the look stay.

## Phase 5: versioning

- [x] Every project has a format name and version (`monophonic-project`, version 5 since decisions are triggers; earlier drafts without one load unless they hold values outside today's limits, and the message names the value)
- [x] Files from a newer version are refused with a clear message

The editor was never released before this rewrite, so there are no old saves to convert.

## Phase 6: robot project and code export

Target: the robot library at [github-0-0/states](https://github.com/github-0-0/states), package `org.redtierobotics.lib.subsystem`. Checked against commit `be5886c`; the library is still changing, so check it again before starting. It uses Phoenix 26.70.0-alpha-2, and the settings of the editor were checked against 26.3.1, so check their names and limits again too. Its `Superstructure` was converted to a project by hand: 11 states and 14 paths, all of which fit.

The editor works inside the robot code project, like PathPlanner, so the state machine is versioned in git with the code that uses it.

- [x] **Open robot project:** choose the project's folder once. The editor recognizes it by `.wpilib/wpilib_preferences.json`, lists the state machines in it, and remembers it for the next visit.
- [x] **Save writes the project and its Java**, with Ctrl+S or the save button:
  - the project, as `monophonic/<name>.mono` in the root of the robot project. Not in `src/main/deploy`, because the robot does not read it.
  - the generated Java, in a `generated` package: one file per subsystem, like `mechanisms/Arm.java` of the robot project, and one class that builds the `StateMachine`s. They are never edited by hand, and say so at the top.
  - the 3D robot, in `assets/Robot_<robot>/`, only when it changed. AdvantageScope can open the `assets` folder. Not in `src/main/deploy`, which is copied to the robot.
- [x] **Nothing is lost:** the editor writes only its own files, and asks before replacing one that changed since it was opened, for example through `git pull`. If the project cannot be turned into Java yet, it is still saved, and the old Java files stay.
- [x] **Java as a download:** **Export Java** in Saves & Export writes the files for the package `org.redtierobotics.generated` as a `.zip`. This is also what Firefox and Safari keep.
- [x] **Without folder access:** browsers can open a folder only in Chromium (Chrome, Edge), and only on `https` or `localhost`. Firefox and Safari keep saving in the browser, and download the files instead.
- [x] **Starting state:** the state DEFAULT of each machine, for `setDefault`.
- [x] **Checks before generating:** the editor lists what is missing, with links to it, instead of writing code that fails on the robot.
- [x] **Test:** the generated code of an example project compiles against the library. Done by hand on 2026-12-26 for `tests/java-expected/`, with the sources of WPILib 2027 alpha 7 and DogLog and a stand-in for Phoenix, whose downloads were blocked. On 2026-12-27, the export of a real project was built in the robot project with the real Phoenix.
- [x] **Poses for AdvantageScope:** the class publishes where the parts of the 3D robot are, with `visualize()` and one list `Components` of the library (monophonic_robot c4c7cdc, 2026-12-28).
- [ ] **Try it with a mock robot,** once the export works: the generated state machine runs in a simulated robot project.

How the project maps to the library:

| Editor | Java |
|---|---|
| Subsystem | `ElevatorConfig`, `ArmConfig` or `RollerConfig` with a `SubsystemConfig`: motor, followers, changed TalonFX settings, units and substates. It is the `CONFIG` of a class of its own, and `createSubsystem()` builds it |
| Substate from a template | `SubstateConfig.of(name, mode, setpoint)`, with `withFoc` and `withFeedforward`. The 14 templates match the 14 `ControlMode` values |
| Custom substate or trigger | A method with the name of the symbol, in the interface `RobotCode` of the generated class. Robot code implements it, so Java itself says what is missing |
| Subsystem and all its substates | `registerSubsystem(subsystem, subsystem.getSubstates())` |
| State | `machine.createSuperstate(Substates.of(...), name)` |
| Path from state to state | `registerTransition(from, trigger, to)`, where the trigger also waits until `from` is finished. The library takes only one for each pair of states, so several paths between the same two are joined with `or` |
| Decision | `SmDecision.named(name)` |
| Other trigger presets | `SmTrigger` with a condition on the button, sensor or motor. "Color seen" is never true for now, because the robot project does not have ReduxLib. The export says so |
| Camera | The library's `LimelightCamera`, which reads it with LimelightLib, or `PhotonVisionCamera`. Both are a `VisionCamera`. `drive.addCamera()` lets it correct the pose of the drive |
| Finished state, Arrived | `SmTrigger` with the generated checks of the state, see below |
| Triggers in a row, NOT | `a.and(b)`, `a.not()` |
| Default state | `setDefault(state)`, then `start()` when the mode begins |

Where the editor and the library differ, settled on 2026-12-26.

In the library, first, because the generated code relies on it:
- [x] **"Unchanged" subsystems:** a superstate may leave a subsystem out, which then keeps its last substate. The machine remembers that substate, so a custom one keeps running and the log stays right. `setDefault` throws if the default state leaves one out.
- [x] **Triggers with a memory** (timer, debounce, edges): the machine resets all ways out of the state it enters, and combined triggers pass the reset on. `and` and `or` always read both sides. `SmTrigger.timer(duration)` counts from the moment its state is entered.
- [x] **A target that cannot be reached:** that a state has no way to another is intentional, so asking for it is a mistake and throws.
- [x] **Change of mode:** when a machine on top starts, it first asks a machine below that already runs whether it can reach the chosen state (`canReach`). If not, it clears the target there instead of throwing (see [Phase 7](#phase-7-nested-state-machines)).
- [ ] **Gravity of a simulated arm:** `SingleJointedArmSimulation` gives the distance to the center of gravity to `SingleJointedArmSim`, which expects the length of the arm (checked on 2026-12-26). WPILib takes the arm as an even rod, so the simulated gravity is twice as strong as it should be for one. Passing twice the distance fixes that.

In the editor:
- [x] **Simulation:** a card of each subsystem has the constants of an elevator, arm or roller, see below. The library stays as it is.
- [x] **Travel per rotation:** not needed. The sprocket radius of an elevator converts lengths to angles, and only an elevator can use `m`, `cm` or `in`.
- [x] **Current limits:** `CurrentLimits` with `StatorCurrentLimit`, `StatorCurrentLimitEnable`, `SupplyCurrentLimit` and `SupplyCurrentLimitEnable`. They start with the defaults of Phoenix. The export also writes them to followers.
- [ ] **Voltage limits:** `Voltage` with `PeakForwardVoltage` and `PeakReverseVoltage`, in the same way.
- [ ] **Order:** (the export already uses the order that applies until it is changed) the inspector of a state with several ways out has a numbered list of them, which can be reordered. The first true one wins. Until it is changed, paths with a decision come first, then the others in the order in which they were drawn.
- [x] **Finished is a kind of trigger:** the editor writes the check into the generated class, and the library does not change for it. The check of a state is `positionIsNear` or `velocityIsNear` for each subsystem that must be finished.
  - A new preset "Finished" is true when the state it leads out of is finished. "Arrived" uses the same checks for the machine below.
  - Since 2026-12-29, every way out of a state waits until it is finished, also one with a trigger or decision. An arrow straight from state to state waits for nothing else. The preset is only for older projects. To let a trigger interrupt a state, uncheck its subsystems under "Must be finished".
  - Each subsystem has a tolerance for position and one for velocity. "At setpoint" uses them while its own is 0.
  - Subsystems that are unchanged, or have no setpoint to reach (neutral, duty cycle, voltage, current), count as finished. So do custom substates: a custom trigger can check those.

The export refuses, and names the place:
- [x] A gain slot other than 0. The library can use the others, but the editor has only the gains of slot 0.
- [x] A state DEFAULT that leaves a subsystem unchanged, because nothing came before it.
- [x] An arm or roller in `m`, `cm` or `in`.
- [x] A swerve drive with a steer motor without kP, or a point with a limit of 0.
- [x] A subsystem without a simulation, because the library cannot create a motor without one in a simulated robot.

The simulation of a subsystem maps to `MechanismConfigs`. The gear ratio is the leader's `SensorToMechanismRatio`, and `DCMotor.getKrakenX60(count)` or `getKrakenX44(count)` comes from the leader's model and the number of motors:

| Editor | Java |
|---|---|
| Elevator | `new ElevatorConfig(gearRatio, sprocketRadius, minHeight, maxHeight, carriageMass)`, starts at `minHeight` |
| Arm | `new ArmConfig(gearRatio, minAngle, maxAngle, cogDistance, moi)`, starts at `minAngle` |
| Roller | `new RollerConfig(gearRatio, moi)` |

Lengths are `Inches`, angles `Degrees`, the mass is `Pounds` and the moment of inertia `PoundSquareInches`, as in the `Mechanisms` of the library.

## Phase 7: nested state machines

The library's owner makes a state machine a kind of subsystem, and a superstate a kind of state. A state of the upper machine then chooses a superstate of the lower one, the way it chooses a substate of a motor.

- **One machine on top for each auto routine, and one for teleop.** Only the one for the current mode runs. All of them share the machine below, and tell it which state to go to. An auto machine steps through its routine, with triggers such as "arrived" and timers. The teleop machine changes state on the driver's buttons.
- **Decisions belong to the lower machine.** The state chosen from above is its target. The decisions on the way to it turn on, and all others turn off. Nobody sets a decision by hand.
- **When the mode changes,** for example from auto to teleop, the shared machine goes to the state that DEFAULT of the new machine on top chooses, usually its own DEFAULT. It finishes the state it is in, and goes there along its own paths. Not every state needs such a path. Without one, the shared machine drops its old target, until the machine on top chooses its next state. Then all decisions are off, so it moves on only along paths without a decision. This is the only choice that does not throw without a path.
- **Sub-state machines:** an "armlevator" combines arm and elevator, with its own states and safe paths between them. The machine above sees one subsystem.
- **Choosing a state of a lower machine sets a goal.** The lower machine never jumps: it goes there along its own paths, so an armlevator does not collide. The upper machine can wait for it with an "arrived" trigger.
- **The path to a goal is the one with the fewest states.** If two are equally short, the state names decide for now: at the first state where the paths differ, the one that comes first in the alphabet wins.
- **A state is finished when its chosen subsystems have reached their substates.** The user chooses them for each state. By default, all of them count.
- **If the goal changes on the way,** the lower machine first finishes the state it is in, then takes the path to the new goal.

In the editor:
- [x] A project holds several state machines, each with its own board. Files with one machine still open (`VERSION` goes up, and old files are converted).
- [x] A state machine is listed with the subsystems, and its states are offered as its substates, also in the substates table.
- [x] Opening a machine from the one above and going back, in a tree of which machine runs which.
- [x] A trigger preset "arrived": a chosen lower machine has reached its goal, and that state is finished.
- [x] The inspector of a state lists its subsystems with a checkbox each: which ones must be finished. All are checked by default.
- [x] Checks: no machine contains itself, each subsystem belongs to one machine (machines on top take turns, so they can share one). The editor does not name a state chosen from above that the lower machine has no path to. That a path is missing is intentional, and the library throws when such a state is chosen (see [Phase 6](#phase-6-robot-project-and-code-export)).
- [x] The 3D preview shows a chosen state through all levels.
- [x] A default state for each machine, always called DEFAULT.
- [x] Export writes the lower machines first.

Settled in the library: a superstate knows its machine (`createSuperstate`), a machine runs the ones below it (`periodic`), and nothing moves before `start()`.

## Phase 8: swerve drive and PathPlanner

A swerve drive is a subsystem of its own kind. It is meant for the machines on top (TELEOP and each auto routine), so that the shared machine below moves only the rest of the robot. It is not forbidden below.

In the editor:
- [x] A subsystem with 8 motors, 4 CANcoders and a Pigeon 2 or 3, chosen by hand or added with one button.
- [x] Load the `TunerConstants.java` of Tuner X (2025 to 2027). Loading again updates the same devices.
- [x] Substates: drive with a controller, follow path, go to point, lock wheels, idle, custom code.
- [x] A trigger preset "Finished", to go on when a path or point is reached. It is the one that Phase 6 plans.
- [x] Checks: missing devices and settings, devices on different buses or used twice, a path without a name.
- [x] Choose a path from those in the robot project (`src/main/deploy/pathplanner/paths`).
- [x] A Paths tab with the field: change the waypoints and headings of a path, add a path, place the point of "Go to point".
- [x] Each path gets a substate by itself, such as PATH LEFT TO REEF, and a point can have a name.
- [ ] Not taken over from PathPlanner: speed limits, event markers, zones, links, renaming paths and autos. The 3D preview plays a path, but not at the exact speed.
- [x] Own fields from a picture.
- [x] The fields of 2023 to 2025, and default points for each season.
- [x] Move and turn several points together.
- [x] The Java export uses the size of the chosen field, and mirrors points for red on those of 2023 and 2024, which are not turned around.
- [ ] The field of the 2027 season, once there is a drawing of it (`src/core/season-fields.ts`, `src/views/field-choice.ts`) and a 3D model (`vendor/advantagescope/`).

- [x] Export it as Java. It builds on `SwerveDriveSubsystem` of the robot library. The class `SwerveDrive` extends it with what the editor needs besides, and each project has a file with its own wheels and substates.

The mapping:

| Editor | Java |
|---|---|
| Swerve drive | `SwerveDrive`, with a `SwerveConfig` and the `TunerSwerveDrivetrain` of the copied `TunerConstants.java` |
| Drive with a controller | `TeleopDrive` of the library |
| Follow path | Later `FollowTrajectory` of the library. The robot stands still for now |
| Go to point | `AlignToPoint` of the library, one for each alliance |
| Lock wheels, Idle | `SwerveRequest.SwerveDriveBrake`, `SwerveRequest.Idle` |
| Finished | The robot is at the point, within the tolerances. Driving, locked wheels and idle count as finished, like other substates without a setpoint |

Settled:
- **The library's class instead of our own:** the user decided this on 2026-12-28. Before, the export had its own class with PathPlanner's commands (commit 6d310bb).
- **`TunerConstants.java` is copied**, as the user asked on 2026-12-28. The project keeps its text. `Drive.java` uses its constants, and sets only what was changed in the editor since it was loaded. Of the file, only `createDrivetrain()` is left out, because it needs CTRE's `CommandSwerveDrivetrain`.
- **What the library cannot do yet:** the robot stands still in such a substate and is never finished, and the export lists it. It must not move in another way than chosen.
- **Limits and gains** belong to the drive and not to a substate, because `SwerveConfig` has them once. Older projects are upgraded.
- **Both alliances:** the editor measures from the blue corner, and Phoenix 27 from the red one. On most fields, it looks the same from both, so a mirrored point has the same numbers for red, and is turned around for blue. The fields of 2023 and 2024 are mirrored at the line in their middle instead, so Y and the heading change for red. A point that is not mirrored is always turned around.
- **How it was tried:** on 2026-12-29, both projects of `tests/java-expected/` were compiled with the robot library, the sources of WPILib 2027 beta 1, and a stand-in for Phoenix, because its download was blocked. With the same stand-in, a simulated robot drove with a controller and went to points, for blue and red. Not yet tried: a build with the real Phoenix, and a robot.

Still open:
- **Paths**, until the library can load them, which waits for PathPlannerLib on beta 1. The export then also needs the start of a path, its end for "Finished", and the red corner as origin.
- **Driving slower or robot-centric**, once the library has it.
- `SwerveDrive` can shrink once the library has locked wheels, idle, "is at the point" and simulation.
- **What the editor does not read** from `TunerConstants.java`: settings of the Pigeon and simulation.

## Phase 9: field simulation

The robot drives on the field of a year from 2023 to 2026. On that of 2023, it picks up cones and cubes by friction, and scores. Its state machines run in the editor, or its real code is connected. There is a score, a match clock and human players. See [how it works](ARCHITECTURE.md#field-simulation), and [how to add a game](ARCHITECTURE.md#add-a-game). Missing:

- **Pieces, human players and points of 2024 to 2026.** The fields are there, but only for driving.
- **More sensors that see** the pieces. Only the one at the intake does, the others are switched by hand.
- **Mass from the CAD.** The mass of the robot is entered by hand.
- **Other robots**, fouls and ranking points.
- **Parts of the robot that hit each other**, and cables that stop a wrist.
- **Linkages that weigh something.** Their parts push, but nothing pushes them back.
- **Cameras for pieces.** The cameras see only AprilTags, and the robot itself never hides one.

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
12. Phase 8 (swerve drive and PathPlanner)
13. Phase 9 (field simulation)
