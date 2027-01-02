# Architecture

## Layout

| Path | Contents |
|---|---|
| `src/main.ts` | Startup and event wiring |
| `src/core/types.ts` | The shapes of the project's data, only types |
| `src/core/store.ts` | Entities by ID, the source of truth |
| `src/core/boards.ts` | Nodes, arrows and NOT blocks of all state machines, the source of truth for the boards |
| `src/core/grid.ts` | Size of the board and its grid |
| `src/core/validate.ts`, `references.ts` | Checking loaded projects, finding links to deleted entities or unfit sensors |
| `src/core/problems.ts` | The one list of problems, and where to fix each |
| `src/core/unfinished.ts` | The one list of what is still missing, and where to add it |
| `src/core/machines.ts` | State machines: which is open, which is below which |
| `src/core/default-state.ts` | The state DEFAULT that each state machine has |
| `src/core/project.ts` | The project to JSON and back, opening and deleting a state machine |
| `src/core/old-formats.ts` | Converts older projects |
| `src/core/history.ts`, `changes.ts` | Undo/redo and change notification |
| `src/core/registry.ts`, `talonfx-config.ts` | Trigger and substate templates, TalonFX settings |
| `src/core/devices.ts`, `storage.ts` | CAN/DIO addresses, limits and conflicts, safe `localStorage` |
| `src/core/swerve.ts`, `swerve-devices.ts` | The settings and device slots of a swerve drive, creating and updating its devices |
| `src/core/cameras.ts` | The settings of vision cameras, and what is wrong or missing in them |
| `src/core/simulation.ts` | The constants to simulate a subsystem, and what is wrong or missing in them |
| `src/core/tuner-constants.ts` | Reads the `TunerConstants.java` of CTRE's Tuner X |
| `src/core/java-numbers.ts` | Works out numbers in Java code, for that file |
| `src/core/java/` | Writes the project as Java for the robot library, see [below](#java-export) |
| `src/core/folder-files.ts` | Reads and writes files in a folder that the user opened |
| `src/core/path-file.ts` | Reads, changes and writes a `.path` file of PathPlanner |
| `src/core/path-drive.ts` | Where the robot is on a path after some time |
| `src/core/robot-paths.ts` | The paths of the open robot project and their unsaved changes, see [below](#paths) |
| `src/core/robot-project.ts` | The editor's files in the folder of a robot project, see [below](#robot-project) |
| `src/core/database.ts` | Safe access to one value in IndexedDB |
| `src/core/motors.ts` | Models of motors, and which color a motor gets |
| `src/core/saved-projects.ts` | Projects saved in this browser, and backups of unreadable ones |
| `src/graph/draw-board.ts` | Draws the data of the open board |
| `src/graph/edit-board.ts`, `placement.ts` | Adding to the board, free places for new nodes, deleting |
| `src/graph/route.ts` | Works out the path of an arrow, no graphics |
| `src/graph/connect.ts`, `waiting.ts`, `add-menu.ts` | Connecting nodes, the arrow that waits, the menu for what comes next |
| `src/graph/` | Nodes, arrows and NOT blocks on the page, dragging, selection, viewport |
| `src/layout/` | Works out a tidy board for the Organize button, no graphics |
| `src/preview/types.ts` | The shapes of robot models, joints and poses, only types |
| `src/preview/pose.ts` | Works out joint positions from setpoints, no graphics |
| `src/preview/robot-files.ts`, `zip.ts` | Finds a robot model in the chosen files, unpacks a `.zip` |
| `src/preview/robot-folder.ts` | Reads the description of an AdvantageScope or FRCShaper robot folder, no graphics |
| `src/preview/mates.ts` | Reads the mates of the CAD from a robot folder's `mates.json`, no graphics |
| `src/preview/linkages.ts` | Moves the parts of a linkage together, works without WebGL |
| `src/preview/continuous.ts` | Finds continuous elevators, and which stage is where, no graphics |
| `src/preview/attachments.ts` | Changes which part of a robot folder sits on which, no graphics |
| `src/preview/part-masses.ts` | The constants of a simulation that the masses in `mates.json` give, no graphics |
| `src/preview/robot-model.ts` | Checks and reads `robot-model.json`, no graphics |
| `src/preview/model-loader.ts` | Reads `.glb` files and moves their parts, works without WebGL |
| `src/preview/project-model.ts` | Which robot model the open project has, and saving it |
| `src/preview/robot-assets.ts` | A project's robot model in the folder of a robot project |
| `src/preview/project-file.ts` | The file of an exported project, with its robot model |
| `src/preview/model-storage.ts` | Keeps robot models in IndexedDB |
| `src/preview/field-place.ts` | Where a substate of the swerve drive puts the robot on the field, no graphics |
| `src/preview/field.ts` | Draws the field and the path, and moves the robot on it, see [below](#the-field-in-3d) |
| `src/preview/live-world.ts`, `intake-marker.ts`, `field-model.ts` | Draws the field simulation and the rollers of the intake, and loads the 3D fields |
| `src/preview/scene.ts` | Draws the robot model or the placeholder in Three.js, loaded when a preview is first shown |
| `src/preview/physical-robot.ts`, `round-part.ts`, `solid-mesh.ts` | The robot model as the physics needs it, the roller in a mesh that was clicked, and the solids of a game as meshes |
| `src/games/` | The games of the field simulation, one folder for each year, see [below](#add-a-game) |
| `src/simulation/` | The simulated world and the link to the robot code, see [below](#field-simulation) |
| `src/views/` | Sidebar lists, inspector, table of substates, cards of motors and sensors, subsystem editor, problems, saves, preview placement |
| `src/pictures/` | Pictures of motors and sensors. The SVG drawings were made for this editor, so they are free to publish. The Kraken PNGs are renders of the real motors. The makers do not allow copies of their photos. `tab-icon.svg` is the logo for the browser's tab; the one in the header is in `idx.html`, because it follows the theme switch |
| `src/core/fields.ts` | The size of a playing field, from its picture |
| `src/core/season-fields.ts` | The fields of past games, and their default points |
| `src/core/point-offset.ts` | Moves and turns several points together |
| `src/core/path-substates.ts` | Gives each path a substate of the swerve drive |
| `src/views/field-simulation-view.ts`, `field-simulation-settings.ts` | The Simulation tab and its settings |
| `src/views/match-view.ts`, `intake-view.ts`, `intake-choice.ts`, `drive-keys-view.ts` | Its score and human players, the intake, and the keys |
| `src/views/paths-view.ts`, `field-view.ts`, `field-choice.ts` | The Paths tab, the field on it, and which field that is |
| `mcp/` | The MCP server for AI assistants, see [below](#mcp-server) |
| `src/ui/redraw.ts` | Redraws an area and keeps the controls that stay |
| `src/ui/press.ts` | Holds drawing back while the mouse button is down |
| `src/ui/by-id.ts` | Finds an element of `idx.html` |
| `src/ui/` | Form controls, modal, banner, rename, tabs and toggles |
| `vendor/advantagescope/` | The 3D fields from AdvantageScope, and the script that makes them small |
| `vendor/pathplanner/` | The drawing of the field from PathPlanner |
| `vendor/three/` | Copy of Three.js, its orbit controls and its glTF loader, so the editor works offline |
| `vite.config.ts`, `tsconfig.json` | How the editor is served, built and checked |

## Build and types

Vite serves the files in `src/` one by one while you work (`npm run dev`), and bundles them into `dist/` (`npm run build`). `dist/` works in any folder of a website, and is not in git.
Vite only removes the types. TypeScript checks them (`npm run check`, which is also a part of the build).

- Node runs the same files without a build, so tests import them directly. So use only types that can be removed: no `enum`, no `namespace` and no `private` in a constructor's parameters. The check refuses these.
- Imports name the real file, with `.ts`. Import a type with `import type` or `type`.
- What comes from a file or from storage is `Unchecked` until it was validated.
- `store.get(id)` gives any kind of entity. `store.getAs("motor", id)` gives a motor, or undefined if it is something else.
- Three.js is a file of its own in the build, loaded when a preview is first shown. The `.d.ts` files in `vendor/three/` take its types from the package `@types/three`.
- Rapier, the physics engine of the field simulation, is the only package that the finished editor contains. It is in the file of the worker, which is loaded when a simulation starts.
- The guide is copied into the build as it is.
- The browser tests start Vite with `tests/server.py`, so they use the source files. `build_test.py` checks the finished build.

## The guide

`guide/` is a page of its own and shares no code with the editor, only the light or dark setting.

- The pages are Markdown in GitBook's format, and `SUMMARY.md` lists them in order. To add a page, add its file and a line there.
- `index.html`, `guide.js` and `guide.css` show them in the browser. `markdown.js` knows only the Markdown that the guide uses, so add to it before you use something new.
- To publish on gitbook.com instead, connect the repository to a space there. `.gitbook.yaml` tells it where the pages are.
- The example in the guide is the robot juan, whose project is in the robot code. The tutorial builds a small version of it.
- `tests/guide_pictures.py` follows the tutorial in the editor and takes the pictures. When you change the tutorial or the look of the editor, change it too and run it.

## Data flow

1. An edit goes to the data: `store.ts` for entities, `boards.ts` for what is on the boards.
2. A change in `boards.ts` draws the open board at once. Every edit calls `changed()`. Calls made in the same task are merged.
3. `main.ts` commits a history snapshot at once, and redraws the lists and inspector, after the click if the mouse button is down.

Entities are frozen. Change them with `store.update(id, fields)`. A node keeps only an entity ID.
Code that adds a new kind of edit must call `changed()`, or it cannot be undone.
`src/core/` never imports from `src/graph/` or `src/views/`, and no modules import each other in a circle. A check in `boards.test.js` finds circles. `import type` does not count, because it is gone when the page runs.

### The board

`boards.ts` has the nodes, arrows and NOT blocks of all state machines, with the fields of the project file. They are frozen too. Nothing about them is ever read back from the page, so logic about them can be tested in Node.

- `boards.add()`, `update()` and `remove()` are edits. `move()` is not one yet: a drag calls it many times, and `changed()` once at its end.
- `drawBoard()` in `draw-board.ts` compares the data with `graphObjects`, the objects on the page. It creates and erases what differs, and calls `draw()` on the rest. So an undo keeps the elements that stay, with their focus and selection.
- A `Node`, `Arrow` or `NotBlock` holds elements and handlers, and reads its data with `item`. Its methods change the data, never its own element alone.
- Only the page knows how wide a name is. So a node has a `size`, measured by `Node.refreshLabels()`, and `box` puts it together with the position.

### Copies of a trigger

Arrows into and out of one node combine freely: any way in can take any way out. So parallel paths that wait for the same trigger each go through their own copy of it.
`nodesOf(entityId)` lists the places of an entity on the board. Never assume that there is only one.

### Adding nodes

`findPlace()` in `placement.ts` finds a free place for something new and changes nothing. It tries fixed places on the board: every other column for states, the ones between for triggers, and outward from the middle of the view for NOT blocks. It takes the first free one in view, with the other kind's columns last, or else the one that needs the least scrolling. It keeps off the zoom buttons and the problems button with its list. The same board and view always give the same place.
A node or NOT block made without a position uses it, and is then scrolled into view. Loading, undo and redo always give a position.
The guide on an empty board is shown by CSS alone (`.board-guide`).

### Organizing

`organizeBoard()` in `graph/organize.ts` moves everything on the open board and replaces all waypoints, as one edit. `planLayout()` works out the places, in squares of the grid. The same board always gives the same result.

1. `grid.ts` gives each node a row and a column. Arrows lead down one row at a time, except those that lead back in a loop, so states and the triggers between them take turns. A path stays in one column as long as it can. Columns are chosen for vertical arrows, few crossings and little width.
2. `routes.ts` leaves 2 squares between nodes, and more only where several arrows run side by side. An arrow to the next row bends in the gap between the two. Any other arrow gets waypoints that lead it along a vertical lane beside the nodes.

A path that is too long for the board goes on at the top, further to the right. Nodes without arrows and loose NOT blocks go to the right of the rest.

### The view

Zoom, scroll position and hidden side panels are not part of the project, so changing them does not call `changed()`. `setupSidebar()` remembers which panels are hidden in `localStorage`. The open tab is in the address, such as `#hardware` (`data-link` in `idx.html`), so a reload stays on it.
`fitToScreen()` in `viewport.ts` measures what is drawn, so it includes NOT tabs, lanes and waypoints. It ends the slide of a side panel first, because it needs the final width.
`frameBoard()` does the same after opening and organizing, but never goes below 60%. What does not fit then is left out, and the view starts at the default state. It still shows no empty space past the edge of the graph, so a default state at the bottom is not at the top of the view.

### Problems and messages

`findProblems()` in `problems.ts` is the only list of problems, and `findUnfinished()` in `unfinished.ts` the only list of what is missing. Each item names the entity to open and the `path` to its field: the `data-key` of the field in the inspector, on a card or in the subsystem editor. So a field that can have a problem needs a key. An item about one place on the board also has a `nodeId`.
A thing is a problem when it contradicts something else, and unfinished when it only is not there yet. An item is in one list, not in both.
`findWarnings()` in `views/motor-warnings.ts` lists motor settings at 0 that may have been forgotten. A 0 can be intended, so warnings do not stop the Java export and are not in the number of the Problems tab.
`views/issues.ts` works out all three lists once for each redraw. The Problems tab, the nodes and the rows read them from there.
`problems-view.ts` draws the Problems tab and the number in its name, and goes to an item. This selects and scrolls, but changes no project data.
When copies of one trigger are selected together, the inspector shows the settings they share.

An error stays until it is closed, replaced, or `clearError()` is called because the next try worked. So call that when something succeeds without a message of its own. An error takes room below the view and covers nothing. A success lies over the view for 3.5 seconds.
An Escape that does something else calls `preventDefault()` or stops there, so that it does not also close an error.

### Connecting nodes

`waiting.ts` holds the node where an arrow waits, which pulses. This is not part of the project.
Every plain click on a node starts or finishes an arrow (`connect.ts`), and also selects the node. So using something outside the board cancels a waiting arrow: the next click on a node must not connect it.

- `add-menu.ts` is the menu for what comes next. It opens while an arrow waits, after a double-click on the empty board, with a right-click, or with **+ State** or **+ Trigger** in the left panel. `cancelConnecting()` closes it. The name is asked for in the menu, so the node, its arrow and its name are one edit. A press outside adds what was typed, or else nothing.
- Opened from the left panel, the menu has an `opener`, the button that was pressed. Then it adds without an arrow in a free place (`findPlace()`), and the button gets the focus back.
- Undo, redo, loading and opening another state machine close the menu with `dropAddMenu()`, because what the menu lists may be gone. `drawBoard()` does that. A typed name is dropped.
- An arrow can lead straight from state to state. Every way out of a state waits until the state is finished, so this needs no field in the project. `VERSION` was not raised for it, but older copies of the editor refuse such a project.
- `placeNear()` in `placement.ts` puts the new node at the place that was clicked, or at the free one closest to it.
- A double-click deletes a node, NOT block or waypoint. It counts only if both presses were plain clicks and the first one did not finish an arrow (`double-click.ts`). The browser also reports one after a drag, and for two quick clicks that finish one arrow and start the next.
- `board-menu.ts` says what a right-click on the board offers, and `ui/context-menu.ts` shows it. If what was clicked is part of a selection, the menu is for all of it.
- When A→B and B→A both exist, one of them is drawn around both nodes (`laneOf()` in `route.ts`). The lane is worked out at each drawing and never saved. An arrow with its own waypoints has no lane. Adding the first waypoint turns the lane's corners into waypoints.

### Assigning substates

`assignments-view.ts` draws the Substates tab, and also the assignments in the inspector, so both edit in the same way. Its last row adds a state. The board is hidden then, so `findUnseenPlace()` in `placement.ts` gives the state a place without measuring.
The table can be large, so it is drawn only while its tab is open, and when the tab is opened.
The preview beside it shows the state whose row was last used (`followState()` in `preview-view.ts`), or else the one selected on the board.
On the Subsystems tab, `substateIds` in `preview-view.ts` says where each subsystem is in the preview. It is not part of the project, so choosing there is not an undo step.
`copiedAssignments()` in `references.ts` leaves out broken links, and gives no change if both states already do the same. Otherwise another order of the same assignments would be an undo step.

### Redrawing

`redraw(area, subject, draw)` compares what `draw` returns with what is on the page, and changes only the differences. Controls that stay keep focus, scroll position and clicks. It first saves text still being typed, which Firefox would drop.

- Mark each element in a list that can change with `keyed(key, element)`. Buttons are keyed by their title, except `==>` in the left panel: its title changes when a trigger gets on the board, and it must keep the focus.
- Add handlers with `on()`, and use `event.currentTarget` in them: a kept control gets the new handlers.
- A control can outlive what it shows. Write with `store.edit()` or `store.editItem()`, which build the change from the entity as it is now, and skip one that is gone.
- Anything that can move controls goes through `afterPress()`, or the click on a control that moved is lost.

## Project format

```json
{
  "format": "monophonic-project",
  "version": 6,
  "items": [{ "id": "main", "kind": "machine", "name": "MAIN" }, { "id": "…", "kind": "state", "name": "DEFAULT", "machineId": "main", "assignments": {} }],
  "nodes": [{ "id": "…", "itemId": "…", "position": [0, 0], "notSide": null }],
  "arrows": [{ "id": "…", "startNodeId": "…", "endNodeId": "…", "waypoints": [] }],
  "notBlocks": [{ "id": "…", "position": [0, 0], "machineId": "main" }]
}
```

| Kind | Main fields besides `id`, `kind`, `name` |
|---|---|
| `state` | `machineId`, `assignments`: subsystem ID to substate ID, or machine ID to state ID. `notAwaited`: IDs of those that need not be finished |
| `trigger` | `machineId`, `source`, then `templateId` and `params`, or `symbol` and `description` |
| `motor` | `model`, `color`, `port`, `canBus`, `config` |
| `subsystem` | `motorId` (the leader), `followers`: each has an `id`, `motorId` and `motorAlignment`. `unitBasis`, `substates`, `visualization`, `simulation`, `intake`. A swerve drive has `swerve` instead of a leader and followers, see below |
| `sensor` | `deviceType`, `port`, `canBus`, `inverted` |

`color` is one of the names in `src/core/motors.ts`. A motor keeps it, so it looks the same on both tabs and after others are deleted. Loading gives motors of older projects a model and a color.
`positionTolerance` and `velocityTolerance` of a subsystem are in its `unitBasis`, and missing until they are entered. They say when it counts as finished.
A `motorId` that is `""` is still to be chosen. A motor that only follows keeps its own `config`, but has no use for it: a follower has the settings of its leader.
`config` stores only values that differ from the default, keyed like `Slot0.kP`. Loading corrects values that older editors accepted (`upgradeConfig`). The card shows plainer names, from `src/views/config-names.ts`. Substate templates are called like the `ControlMode` values of the robot library. Their IDs in project files keep the names of Phoenix.
`visualization` sets how a joint moves in the 3D preview: `motion`, `axis`, `scale`, `offset`, `jointName`. All are optional.
A sensor of type `VISION` has its settings in `camera`, from `CAMERA_SETTINGS` in `src/core/cameras.ts`. Older projects do not have them, so read them with `cameraSettings()`, which adds the defaults. `VERSION` was not raised for it. Its `software` is Limelight or PhotonVision. The export writes `LimelightCamera` or `PhotonVisionCamera`.

`simulation` has a `mechanism` (`elevator`, `arm` or `roller`) and its `params`, from `MECHANISMS` in `src/core/simulation.ts`. It is missing if the subsystem is not simulated. Its units are fixed and do not follow `unitBasis`. The gear ratio and the motors are not repeated there. `VERSION` was not raised for it, because nothing needs converting.
`intake` says which rollers of a subsystem take in pieces in the field simulation: `rollers`, each with `part`, `position`, `axis`, `radius`, `width` and `isReversed`, and `inward` and `sensorId`. All are optional, and `fullIntake()` in `src/core/intake.ts` fills in the rest. Lengths are in meters, in robot coordinates, with every joint at rest. Older projects have the box in which a piece was taken instead. It is not used any more.
`jointName` links the subsystem to a robot model joint. The model is saved beside the project's JSON, not in it, so the name is not checked against it.
Early drafts have no `format` or `version`. They load unless they hold values outside today's limits, such as a duty cycle of 12. The message names the value. Only the corrections described here are made silently.
Raise `VERSION` in `validate.ts` when old files need converting. In version 2, decisions had options and requests were a kind of their own: `old-formats.ts` reads both as decisions. In version 3, there was one state machine: it becomes MAIN. Up to version 4, decisions were a kind of their own, and triggers were linked to them: each linked trigger becomes a decision, and a decision without a trigger becomes one that is not on the board. Up to version 5, motors were part of their subsystem: each leader and follower becomes a motor of its own, with the name of its subsystem or follower.

A project is validated in full before the board is replaced. Links to deleted entities, and to sensors that do not fit the trigger, are kept and shown as warnings.
Loading corrects what cannot matter: optional lists and settings that are `null` or belong to another kind are dropped, as are empty assignments, an unknown `unitBasis` becomes `rot`, and anything off the board moves to its nearest edge. Undo and redo use `restoreGraph(json, { exact: true })`, which moves nothing.
Files with more than 100 nested levels are refused, because copying them would overflow the stack.
Each kind has its own set of names, and so do the states and triggers of each state machine. So a state and a trigger can both be SCORE. Anything that names an item outside its own list or node also says its kind.
Several `nodes` can have the same `itemId` if it is a trigger. Each is a copy with its own position, arrows and `notSide`, and shares everything else. A state has at most one node.
Older copies of the editor refuse files with such names or copies. `VERSION` was not raised for them, because nothing needs converting.
Triggers and substates have a `source`: `"template"` (with `templateId` and `params`) or `"custom"` (with `symbol`).

### Swerve drive

A subsystem with `swerve` is a swerve drive. Ask with `isSwerve()`, not with `classId`.

- `swerve` has `gyroId`, `params` (`SWERVE_SETTINGS`), and `modules`: for each of the four corners `driveMotorId`, `steerMotorId`, `encoderId` and `params` (`MODULE_SETTINGS`). `tunerFile` is the text of the file that was loaded last, for the Java export. `field` is the field that was chosen on the Paths tab: `{ season }`, or `{ id, name, length, width }` for one of the user's own. It is missing for that of 2026. An ID that is `""` is still to be chosen. Lengths are in inches, like in Tuner X.
- `slotsOf()` lists its 13 devices with the path to each field. Checks, dropdowns and loading all use that list.
- Gains, directions and current limits of motors are in the `config` of each motor, as for other subsystems. Phoenix replaces the stator limit of drive motors with the slip current, so the file's own is not read.
- `templatesFor(subsystem)` gives the substate templates that fit. A project with others is refused.
- It has no joint, so the 3D preview leaves it out (`movingSubsystems()`), and triggers that measure a motor do not offer it.
- `parseTunerConstants()` finds the constants by name, whatever the class is called. `java-numbers.ts` works out calculations with the file's own constants and WPILib's units, such as `kV_sysid * Constants.TAU * kWheelRadius.in(Meters) / kDriveGearRatio`. A gain or setting that it cannot work out is in `skipped`, is named to the user, and keeps its value. A CAN ID, bus or direction that is not clear refuses the file, and nothing is changed.

`VERSION` was not raised for it, because nothing needs converting. Older copies of the editor refuse such a project.

### State machines

Each machine starts in its state DEFAULT, which is known by its name alone. `withDefaultStates()` in `default-state.ts` adds it to every machine that has none on the board: for a new project, a new machine and a loaded file. Before, a machine chose any state with `defaultStateId`. Loading gives that state the name DEFAULT, unless another state already has it. What the user removes goes through `removeFromBoard()`, which keeps DEFAULT.

`machines.ts` answers what is open, and what runs what. A machine is below another if a state of that one chooses one of its states.

- Each state, trigger and NOT block belongs to one machine. Nodes and arrows belong to the machine of their item. A project has at least one machine.
- `boardOf(machineId)` in `boards.ts` gives what is on the board of a machine. Only the open one is on the page (`graphObjects`), so `nodesOf()` finds only its nodes. `placesOf()` finds those of any machine.
- `addMachine()` can put the new machine above or below another one: the DEFAULT of the upper one then chooses the DEFAULT of the lower one. `removeMachine()` takes such links along. Other choices of a deleted machine stay, and are reported as problems. `whyNotAbove()` says when nothing can go above a machine.
- `duplicateMachine()` copies a machine with its states, triggers and board. The copy keeps every choice, also of what only one machine may run. `whyNotShared()` then says so.
- `showMachine()` opens another one. This must leave `serializeGraph()` exactly the same, or it becomes an undo step.
- Undo and redo open the machine that they change.
- `offeredTo(machine)` lists what its states can use. Machines on top take turns, so they can share. All others run at the same time, so they cannot.
- `machineTree()` lists the machines from the top down, each once. A machine that several others run is at the root, after them. `shared` says between which roots its line goes, and `machine-tree.ts` draws each line in a lane of its own.
- `machine-bar.ts` draws the switcher on three tabs, with the tree from `machine-tree.ts`. On the Substates tab, the open tree is a column of its own beside the table. `machine-path.ts` draws the line below the tabs. `pathToOpen()` picks the machine that the user came from where several are above. `machine-view.ts` has the settings of a machine, which the inspector shows while nothing is selected.

### Decisions

A decision is a trigger with the template `decision`, like `SmDecision` in the robot library. It marks a path that is taken only on purpose, such as WANT L4. Paths that share one use copies of the trigger.
The editor only stores it. On the robot, the state machine turns on the decisions on the next step towards its target, and turns off all others.
A state machine on top chooses the target, or robot code does.

### Saves in this browser

`localStorage` holds one object under `monophonic_graph_projects`: project name to `{ json, savedAt, model }`. `model` is the ID of its [robot model](#loading-and-storage), or null. The oldest entries are only the text.

- Every way of saving or exporting starts with `finishedProject()` in `saves-view.ts`. It stores text still being typed (`storeTyping()`), and returns the name, the JSON, and why that text was refused, if it was. The field keeps the text as typed until it is left.
- The open project is the one this tab last saved or loaded. The name field in the header can already hold another name for the next save.
- `monophonic_last_project` holds the name of the open project if it is saved, so that loading the page opens it again (`reopenLast()`). It is in `sessionStorage` for a reload of this tab, and in `localStorage` for new tabs. A new project clears it.
- An imported file is saved at once (`importProject()`). It never replaces a saved project: if another one has the name, it gets the next free one.
- Other tabs can change it, so read it again before each use. Saving asks if the open project's copy was changed elsewhere.
- A damaged entry is shown as "Unreadable" and kept as it is.
- If all of it is unreadable, it is copied to `monophonic_graph_projects_backup` (then `_backup_2`, and so on) before the first write.

## Java export

`exportJava()` in `src/core/java/export.ts` gives either the files or a list of findings, never both. It changes nothing. `java-view.ts` has the button, packs the files with `packZip()`, and shows the list.

Like the robot project, there is one file for each subsystem, in `mechanisms`, and one class with the state machines. Each project has a package of its own, so two projects can both have an `Arm`. A file of a subsystem uses nothing of the others, except `RobotCode` for custom substates.

| File | Writes |
|---|---|
| `export.ts` | The class with the state machines: fields, constructor, machines from the lowest up |
| `subsystems.ts` | The file of a motor subsystem, with its config for `MechanismConfigs` |
| `swerve.ts` | The file of a swerve drive: its settings and substates, and what was changed since its `TunerConstants.java` was loaded |
| `tuner-file.ts` | The copy of that `TunerConstants.java` |
| `swerve-drive.ts` | Nothing. It is the Java class `SwerveDrive`, which adds to the library's `SwerveDriveSubsystem` what the editor needs. Remove from it what the library gets itself |
| `visualize.ts` | Where the parts of the 3D robot are, for AdvantageScope, see below |
| `java-file.ts` | What all files have: header, package, imports, CAN buses |
| `triggers.ts` | One method for each trigger, and the checks of "Finished" and "Arrived" |
| `paths.ts` | Nothing. It finds the ways from state to state on a board |
| `imports.ts`, `text.ts` | Imports, names and values |

- Each use of a trigger calls its method, so it is a new `SmTrigger`: a debounce or timer remembers what it has seen. A decision is one field, because `NOT` must see the same one.
- `whenFinished()` adds the check of the state to every way out of it. A state that has nothing to wait for gets no check.
- DEFAULT does not wait for a machine below without a target. That happens after a change of mode, and waiting would never end.
- "At setpoint" and "Finished" depend on the state that they lead out of. If that makes the code of one trigger differ, it gets a second method.
- Whatever cannot be written is reported with `context.report()`. The code after it can then be wrong, because it is thrown away.
- **What cannot be written yet** (color) does not stop the export. It is in `leftOut`, which the editor lists and the file has as a comment.
  - A trigger that is not connected yet is in `leftOut` too. It is on no path, so the code is right without it.
  - A path with a trigger that cannot be written stays in the machine with a condition that is never true, also behind a NOT. Leaving out the path instead would make the library take a detour to its target, or throw because there is no way at all.
  - A substate of a drive that the library cannot do yet is written as standing still (`whyNotYetDriven()`). A path is then never finished, so a state that waits for it is never left. It must not count as finished, or the robot would go on without having driven it.
- `prepareJava()` reads the project at once and returns a function that finishes the export, because reading the 3D robot takes a moment and the project could change meanwhile.
- **Poses for AdvantageScope:** `visualize.ts` writes one `visualize()` of the library for each subsystem that is linked to a part. Its `getComponents()` then has a pose for each part that the subsystem moves. The class gets a method `logComponents()` that publishes them all as one list, `Components`.
  - AdvantageScope gives the first pose to `model_0.glb`, the next one to `model_1.glb`, and so on. So every part needs one: a part that nothing moves gets a fixed pose, unless it comes after all others. The library's own `logComponents()` takes only subsystems, so the method uses it only if there is no such part.
  - A pose replaces `zeroedPosition`, so the place of a part at rest is `position - zeroedPosition` (`origins`).
  - The library turns everything on a joint about its last part, and moves everything on a sliding joint by the same distance. It has no offset for a joint that turns. What does not fit stands still and is in `leftOut`: linkages, continuous elevators, some orders of the parts.
  - `readExportRobot()` works without the `.glb` files. `tests/visualize.test.js` does with the calls what the library does, and compares the poses with the 3D preview.
- `tests/java-expected/` is the export of `tests/java-project.js` with the robot of `tests/java-robot.js`, and was compiled with the library. After a change on purpose, compile the new files before you replace them.

## Robot project

`robot-project.ts` reads and writes the files in the folder of a robot project: `monophonic/<name>.mono` and the generated Java. It works with any folder object, so its tests use one in memory. `robot-project-view.ts` draws the section on Saves & Export and asks the questions.

- Saving always stores the project in the browser first. `saveProject()` then calls `saveToFolder()`, which writes the files one save after the other.
- `known` holds what the editor last read or wrote, by path. It is stored with the folder in IndexedDB. A file is replaced or deleted without a question only if it is still that, or already what the editor would write.
- The robot project's build formats all Java, and git can change line breaks, so files are compared by their `essence`: Java without spaces, stars and slashes, JSON as data. A file with the same essence is not written again.
- A generated file that is no longer needed, for example of a deleted subsystem, is deleted. It is recognized by its first line (`GENERATED`), so no other file is.
- If something is missing for the Java, only the project and its robot are written.
- `src/preview/robot-assets.ts` keeps the project's robot model there too: its files in `assets/Robot_<robot>/`, which is what AdvantageScope expects in a folder of custom assets. FRCShaper mixes two ways to store positions in one `.glb`, and AdvantageScope 27.0.0-beta-2 then shows nothing. So `plain-glb.ts` writes them all in one way. The browser and exported projects keep the files as they were loaded. `monophonic/<name>.robot.json` says which robot the project has, and what its parts sit on.
  - Its files are compared by hash. `known` also has their size and date, so that a file that nobody touched is not read again at each save.
  - Several projects can use the same robot, so what is known of it is kept for each project. If another project wrote a newer version, saving asks before it replaces that.
  - A file is only deleted if the note listed it and a new version of the same robot does not have it. If a project has no robot any more, only its note goes.
- The browser can ask for access again after a reload. It allows that only after a click or key press.
- `tests/robot_project_test.py` uses a folder in the browser's own storage, because a test cannot answer the browser's dialog.

## MCP server

`mcp/server.ts` is a program of its own that an AI assistant starts with the folder of a robot project. It talks over stdin and stdout, so nothing else may write to stdout. Node runs it without a build, from the same files in `src/core/`.

| File | Contents |
|---|---|
| `server.ts` | The tools, and what the assistant is told about projects |
| `files.ts` | Opens, saves and exports, with `robot-project.ts` |
| `node-folder.ts` | A folder on the disk with the methods of a browser's folder |
| `describe.ts` | The project with names instead of IDs, and the lists of the Problems tab |
| `changes.ts` | The kinds of changes of `edit_project`, and making them |
| `board.ts` | Paths instead of nodes and arrows, and places for new nodes |
| `settings.ts`, `find.ts` | Checks settings of presets, finds items by name |

- Each call reads the file again and keeps nothing from the call before. Calls run one after the other (`inTurn()`), because the store holds one project.
- The changes of one call are saved together or not at all. The result goes through `parseProject()` first, so the server never writes a file that the editor cannot open.
- A new preset or setting in `registry.ts` or `talonfx-config.ts` is offered by itself. A new field of an entity must be added in `describe.ts` and `changes.ts`.
- Names cannot be measured in Node, so the widths of nodes are guesses. New nodes go to a free place. The rest of the board stays, unless it had only DEFAULT.
- The editor sees a change like one from `git pull`: the project is marked as changed, and **Load** opens it.
- `mcp/` has its own `tsconfig.json` with the types of Node. `tests/mcp.test.js` uses the server through a real client.

## Paths

The paths of PathPlanner belong to the robot project, not to the project of the editor, so they are not in its JSON. They are read when the folder is opened and each time the window gets the focus.

- `path-file.ts` changes a path the way PathPlanner does, for example what happens to headings and markers when a waypoint is added. A field that the editor does not know stays. `formatPath()` writes numbers like PathPlanner does, so that git shows only what changed.
- `robot-paths.ts` holds what the files have (`folder`), each path as it was before its first edit (`beforeEdits`), and the edits (`edits`). A path is unsaved if it differs from its file. A step for undo is the project and the edits (`main.ts`), so undo also works after saving.
- The file of an unsaved path stays known as it was before the changes. So saving asks if PathPlanner wrote it meanwhile.
- `saveToFolder()` writes the changed paths after the project, also if the project itself is not kept in the folder.
- `path-substates.ts` gives each path a substate. `main.ts` calls it after every change, because a path can come from the folder, the user, or a project that is opened. What it adds is made a part of the step before (`history.amend()`), or else undo would only take away what comes back at once. The drive remembers these paths (`loadedPaths`), so a deleted substate stays deleted. `WHY_PATHS_WAIT` there is the reason why the robot cannot follow paths yet. The Paths tab, the warnings and the Java export show it.
- `field-view.ts` knows only places in meters and handles with a key. `paths-view.ts` says what they mean. While something is dragged, it is in `draggedPath` or `draggedPoint`, and becomes an edit when it is dropped.
- `field-choice.ts` has the fields to choose from: those of the seasons (`season-fields.ts` and their pictures) and the user's own. Those are in IndexedDB, with their pictures. The choice is a setting of the swerve drive (`swerve.field`), with the size of an own field, because the Java export and the link to the robot code convert places with it (`shapeOf()`). The picture is not in the project. Without a swerve drive, and for a new one, the field that was chosen last in this browser counts. The background behind the picture is a setting of this browser too. What is drawn on the field has light and dark edges, so it can be seen on any picture.
- `season-fields.ts` also has the default points of each season, as the place that the robot faces. `paramsOf()` works out where the middle of this robot is then, from its size with bumpers. They become points only when the user adds them, because each one is a substate, which the Java export writes too. A new season needs an entry there, its picture in `vendor/pathplanner/`, and that picture in `SEASON_PICTURES` of `field-choice.ts`.

## Robot models

There are two kinds: a robot folder, and one `.glb` with a `robot-model.json`. Both become the same `joints`, so only loading differs.

### Robot folders

FRCShaper exports an AdvantageScope robot folder as a `.zip`, for example:

| File | Contents |
|---|---|
| `model.glb` | What does not move |
| `model_0.glb`, `model_1.glb`, … | One moving part each, called a component. Drawn where it is in the CAD |
| `config.json` | [AdvantageScope's format](https://github.com/Mechanical-Advantage/AdvantageScope/blob/main/docs/docs/more-features/custom-assets/index.md): `rotations` and `position` bring the files into robot coordinates. `zeroedPosition` brings the pivot of a component to the robot's origin |
| `mates.json` | Only in newer exports: the mates of the CAD, with directions, limits and relations. Used instead of the notes |
| `FRCShaper.md` | Notes for people: the name of each component, its joint, its pivot, and which one it moves with |

- Robot coordinates are X forward, Y left, Z up. The 3D view has Y up and shows the robot facing right, so `toView()` converts. The files themselves have Z up, unlike normal glTF.
- `config.json` does not say how a part moves. That is in `mates.json`, or else only in the notes, which `parseRobotFolder()` reads line by line and leaves out what it does not know. Checked with real exports that have joints that turn and one that slides.
- A component without a joint has `motion: null`. Then the subsystem's own `motion` and `axis` are used, as for the placeholder. If its pivot is not known either, it turns about its middle.
- A component that moves with another one is attached to it, so it follows by itself.
- FRCShaper writes one connection for each component, which can be the wrong way round or miss a joint. In a real export, the last stage of an arm hung on the end effector, which was "fastened" to the frame. So the user can change it: `attachParts()` applies the changes, and `arrangeParts()` rebuilds the loaded robot with them. If a part is put on one that sat on it, the joint between them now moves the other one.
- A part with `isStage` slides together with the one it sits on, by the same distance again. Its `leader` has the joint and the value, so one subsystem moves all stages.
- A subsystem can be linked to any stage. `leadOf()` finds the part that leads and the `reach`: how far the chosen stage gets for each meter of that part, with the stages that carry it. Setpoint and limits are then the chosen stage's whole distance, and the pose is that of the leading part.
- These rules are for `mates.json`:
  - It is in robot coordinates, meters and radians. Quaternions are `[x, y, z, w]`. A mate moves its second body along or about an axis of its frame.
  - The preview calls the exported pose zero, so `parseMates()` works out where each mate was then, and shifts its limits.
  - A linear relation gives a part `follows`: it moves in its own joint, `ratio` times as far as the part that leads. That is the one closest to the frame. It stops when a follower reaches its limit.
  - The second mate of a relation moves `ratio` times as far as the first, in its own direction. That is a guess: the only real export seen has a ratio of 1.
  - A mate that holds no part closes a loop of parts, so they are a linkage. See below.
  - Relations that are not supported are named to the user. So is a loop with a mate that moves in several ways.
  - A damaged file, or one of a newer format, is refused with the reason.
  - A body can have `inertial`: its mass, its center of mass in robot coordinates, and its inertia about that center along the robot's axes. `partsWithoutMass` names what it leaves out. Only the Robot exporter mod writes them, from version 0.5.0.
- `measureConstants()` turns these masses into the constants of a simulation. A part counts with all that sits on it, in the exported pose. A stage of an elevator that moves half as far as the linked one counts with half of its mass. In a continuous elevator, only the linked stage and what sits on it count. A part of a linkage gives nothing, because its inertia changes while it moves.
- These changes describe the robot, not the project, so they are not part of the project's JSON or of undo. They are in localStorage (`monophonic_robot_parts`), by the names of the robot and its parts, and are used again for later exports. An exported project has them in its file, and importing it replaces the ones in the browser.

#### Linkages

The parts of a 4-bar depend on each other. The export gives a chain of joints and one more mate, a `Loop`, that has to keep fitting. `findLinkages()` groups loops that share a joint, and `pose()` says where all parts are if one of them is at a value.

- There is no formula for every linkage, so it is solved in steps: from the exported pose, the driving part moves a little, and the others are corrected with Newton's method until the mate fits again. This also keeps the linkage on the side that it is assembled on.
- The whole travel is worked out once, when the model is loaded, for each part as the driving one. A frame then needs only a small correction, far below a millisecond.
- The travel ends where the linkage locks or where any of its parts is at its limit. That becomes the `limits` of the driving part. A crank that can turn all the way has none.
- Any part can drive, but only one at a time: the first subsystem that is linked to one gets the whole linkage.
- Mates may be up to 0.1 mm off, because exports are rounded.

#### Continuous elevators

In a cascade elevator, a relation moves all stages at once. In a continuous one, a single rope pulls the last stage, and every stage sits as low as the hardstops allow.

- `findContinuousElevators()` takes parts that slide along the same line, sit on each other, and have no relation or loop. The upper one needs an upper limit. Without it, it never lifts the next.
- The value of a driving stage is its whole distance. `spread()` gives the lowest stage only what the stages above it cannot reach.
- "Up" is Y in the view. A telescope that lies flat extends toward its farther limit.
- It uses the same `Linkage` as a 4-bar, so one subsystem gets all stages. Two motors for two stages on one line are not supported.

### robot-model.json

`robot-model.json` says how the parts of a `.glb` move in the 3D preview:

```json
{
  "format": "monophonic-robot-model",
  "version": 1,
  "joints": [
    { "name": "elevator", "node": "Elevator_Carriage", "motion": "linear", "axis": [0, 1, 0], "limits": [0, 1.2] },
    { "name": "arm", "node": "Arm", "motion": "rotational", "axis": [0, 0, 1], "pivot": [0, 0.8, 0], "limits": [-90, 90] }
  ]
}
```

- `name` is what `jointName` refers to. `node` is the part's name in the `.glb`. Both must be unique.
- `axis` and `pivot` use the `.glb`'s own coordinates (Y up, meters) with every joint at zero. Zero is the part as exported.
- `pivot` is required for `rotational` joints. `axis` can have any length except zero.
- `limits` is `[min, max]` in meters or degrees. Without it the joint is unlimited.
- Positive rotation follows the right-hand rule: with the thumb along the axis, the fingers curl in the positive direction. For `[0, 0, 1]` that is counterclockwise when seen from +Z. The placeholder turns the same way.
- Other keys are ignored, and named in a message after loading.

The editor does not list the parts of a `.glb` or convert units, so check these before exporting:

- **Part names:** `node` is the name of a node in the `.glb`, with the same capitals. A 3D tool such as Blender shows these names when it opens the file.
- **Pivot:** measure a point on the joint's axis in the exported file, in meters. A pivot in millimeters turns the part about the wrong point.
- **Up and size:** the file is read as Y up and in meters, as glTF defines it. There is no check, so a model exported with Z up lies on its side.

`parseRobotModel` returns axes of length 1 and limits in meters or radians, the units `pose.ts` works in.
A linked joint's motion, axis and limits, if it has them, override the subsystem's `motion` and `axis`. `scale` and `offset` still apply.
Each joint moves with one subsystem: the first one linked to it.

### Loading and storage

The 3D tab loads all files of a model together. `preview-view.ts` holds the loaded model.

1. All files are checked in full before the current model is replaced. Each `node` must be in the displayed scene exactly once, by its name in the file (the Three.js loader renames parts).
2. A `.glb` must contain everything. Files that refer to other files, or use Draco, Meshopt or KTX2 compression, are refused.
3. The model belongs to the open project. Until it is saved, the project counts as unsaved.

`project-model.ts` knows the project's model by its ID, a hash of the files. The JSON and undo do not have it.

- Saving writes the project first, at once, and then its model into IndexedDB (`monophonic_robot_model`), by ID. Projects with the same model share it. The project counts as unsaved until both are stored. Models that no project has any more are deleted.
- A save without `model` is from before projects had their own. It uses the one model that the browser kept for all of them, under the key `current`. Saving gives the project its ID. That model is only deleted if the user removes it.
- An exported project with a model is a `.zip`, whatever its name ends in: `project.json`, `robot.json` (the robot's name and the changes to its parts) and the files in `robot/`. Without a model it is only the JSON. Importing looks at the first bytes. A file with only JSON does not say if there is a model, so the one that is loaded stays.

Loading and removing run one at a time, so the last one wins. They never change the project's JSON, so they do not call `changed()`.
The stored model is read when a preview or the 3D tab is first shown. If it cannot be read, the placeholder is used. Opening another project replaces it.
Lights in the `.glb` are left out, because the 3D view has its own.
The camera moves back when a pose does not fit the usual view. That check uses one stored box per moving part (`posedCorners`), because measuring every mesh is slow.
Each frame computes parts from their rest positions, so errors do not add up. The subsystem editor tints copies of the materials, because parts can share them. So does the 3D tab while a subsystem's settings have the focus. The tinted part is drawn once more over everything else, because it can be inside the robot.

### The field in 3D

The field is shown if the open state machine, or one below it, runs a swerve drive. The machines below usually do not, so they show only the robot, as before.

- `field-place.ts` turns a substate of the drive into a place: a point, the drive along a path, or "unknown" with a text. A robot without a known place stands in front of the blue wall.
- `scene.ts` has a group `standing` that holds the robot. `field.ts` moves this group, so nothing about the parts of a robot changes. `arrangeParts()` takes the robot out of it for a moment, because it measures in the view's coordinates.
- The camera looks at a point that `scene.ts` works out (`aimedAt`). How far the user moved the view from there is kept for each kind of view, until the page closes or a double-click.
- The view's origin is the middle of the field. Places are measured from the blue corner, as in PathPlanner. Only the blue alliance is shown.
- `path-drive.ts` works out the speed from the limits of the path, its bends and how fast the robot has to turn. It leaves out constraint zones and "point towards" zones, and knows nothing about the motors.
- The 3D preview only has the field of 2026. Every other field is its picture, on the floor.
- `field26.glb` has no normals, to be small. So its surfaces are drawn flat.
- The camera is a setting of this browser. While a part is being set up in the 3D tab, it shows only the robot.

## Field simulation

The Simulation tab runs the robot on the field of a game. `session.ts` starts a Web Worker (`worker.ts`), so that drawing does not slow the world down. The worker sends the state of the world about 60 times a second, and `scene.ts` draws it.

Everything moves by forces only. Nothing is ever put into the intake or onto a node.

- `world.ts` has the field, the pieces and the robot as bodies of [Rapier](https://rapier.rs), and makes steps of 4 ms at most. It uses the coordinates of the 3D view. What the field is and what the rules are comes from `src/games`.
- `robot-bodies.ts` has the robot: the frame, and a body with a joint for each part of the model that a subsystem moves. A motor behind a gearbox pushes with a torque that falls in a straight line with its speed. Rapier calls that a motor with a target speed and a damping, and solves it without overshoot. Parts that Rapier cannot move, such as those of a linkage, are put where the 3D view draws them. `robot-masses.ts` shares the weight, from the simulation cards.
- `physical-robot.ts` gets the meshes of all parts out of the robot model, and `mesh-solids.ts` makes a hull of each. A large part with a hollow becomes several hulls. Parts of the robot do not touch each other. **Show colliders** draws all of them.
- `rollers.ts` is the intake. A roller is a row of soft wheels: a spring pushes what they squeeze away, and friction pulls it along with their surface. Their friction is a spring too, which bends until the piece slips, so a piece that is held does not creep out. `outlines.ts` says how deep a wheel is in a piece. A cone is exactly round there. In Rapier it has ten sides, and a held one would roll from side to side.
- `cameras.ts` says which AprilTags a camera sees. A ray to each corner of a tag finds what hides it: the field and the pieces, but not the robot itself. Without robot code, the size of the picture is that of the simulators in the robot library.
- `drive.ts` has the swerve wheels. Each one is a ray to the ground with a spring, and pushes with as much grip as its load gives.
- The wheels and rollers push before Rapier makes its step, so they cannot know what it will do. `expectation.ts` learns that from the steps before. Without it, a robot with a raised arm creeps while it stands.
- `match.ts` is the clock. A few times a second, the referee of the game looks at where the pieces and the robot are, and counts.
- `robot-description.ts` turns the project into numbers in SI units, and names what is missing. `mechanism.ts` has the rollers, and elevators and arms whose part of the model is not known. `motors.ts` has the motors and the battery.
- Without robot code, `project-runner.ts` runs the state machines of the project, as the robot library does (`state-machines.ts`), with the gains and current limits of each motor (`motor-control.ts`). `project-code.ts` makes plain data of them for the worker. What no state machine uses, and everything if the user wants that, is moved by the gamepad.

The sensor of the intake is a beam along the middle between the rollers. Which rollers there are is in the project. A click on one in the 3D view finds its axis, radius and width (`round-part.ts`), and those with the same shape on the same part come along.

Everything in `src/simulation` but `session.ts` and `worker.ts` runs in Node, and so do the tests: `simulation`, `intake`, `games`, `project-code` and `physical-robot`. `tests/simulated-robot.js` has their robots, which are made of boxes.

### Add a game

A game is a folder in `src/games` that exports a `Game`, and an entry in `registry.ts`. Nothing else knows the year. `game.ts` explains all of it, and `2023/` is an example. `2024/` to `2026/` are only fields so far: `driving-only.ts` makes a game of a model and its AprilTags. To add the pieces and rules of one of them, write out what `drivingOnly()` leaves empty. The last test in `tests/games.test.js` makes up a small game.

1. **The field.** Run `vendor/advantagescope/shrink-field.mjs` on AdvantageScope's model of the field, and put the result into `vendor/advantagescope/`. It is drawn, and is what things hit, from both sides of each triangle, since the models do not say which side is outside. Tape on the carpet is only drawn. Measure your places in it. If the model is too rough somewhere, such as the poles of 2023, name the box in `leftOut` and add exact `solids` there. `symmetry` says how the red side follows from the blue one.
2. **The pieces.** Each kind has `solids` for the physics, which may be hollow together, `outlines` for the rollers, and `looks` for the eye. `staged` says where they are at the start, and `stock` how many the human players have.
3. **Moving parts**, if the field has any. `charge-station.ts` is a seesaw.
4. **Human stations.** Each says where a piece starts, and how fast. A shelf can be filled beforehand.
5. **The referee.** It gets the places of everything, and returns the points. It should only look at where things are, not at what the robot did. Without one (`createReferee: null`), the tab shows only the clock.

Also give the field its `tags`, where WPILib's JSON file of that year has them, because the robot library uses that file. `tag-list.ts` takes them as measured from the blue corner. WPILib's files for 2027 measure from the middle, with X to the blue alliance, so turn them around.

The dropdown of the Simulation tab lists all games. Its choice is a setting of this browser, and not `swerve.field` of the project, which is for the Paths tab and the robot code. So it is easy to look at another field, and the exported code does not change by that. The two only matter to each other with real robot code for the red alliance. `otherFieldHint()` in `field-simulation-view.ts` says so if they differ, and can set the one of the project.

### The link to the robot code

The robot code runs in WPILib's simulation, whose extension `halsim_ws_server` is a websocket server at `ws://localhost:3300/wpilibws`. The editor is its one client. `robot-link.ts` has all messages.

- Phoenix's own devices are updated only once in a robot loop (20 ms), too slow for the gains. So the library's class `OutsideWorld` has a device of its own, `Monophonic World`, and exchanges its values every 4 ms.
- The robot code gives the time: after all voltages of a round, it sends `<time`. The world then makes a step that long and answers. So both stay together, also at a breakpoint.
- Values are named after the subsystem, such as `ELEVATOR/voltage`, and the modules `DRIVE/0/...` in the order front left, front right, back left, back right. Motors are in turns of the rotor, the gyro in degrees. Positions of the robot are measured from the red corner, as in Phoenix.
- The driver station, gamepad, DIO, CANrange and battery voltage use the messages that WPILib and Phoenix already have.
- The sensor at the intake is the other way around while a piece is between the rollers. The worker adds that to what the page sends.
- While the editor is connected, triggers with `tunableInSim()` also fire by their own condition, so exported beam breaks and current spikes see the simulated pieces.
- Cameras: the editor sends the season, where the robot is (`robot/...`), and which AprilTags nothing hides from each camera (`camera/FRONT/unblocked`, a number with one binary digit for each ID). The library knows the tags of each season from WPILib. It gives all that to the simulator of LimelightLib or PhotonLib, which makes the same results as the real camera, with noise and delay. So the robot code finds its place as on the real field. Back come the tags in the picture (`camera/FRONT/seen`) and where the robot code thinks it is (`DRIVE/estimateX`).
- The exported `SwerveDrive.java` stops its own simulation while the editor is connected.

## Extending

- **Trigger template:** add an entry to `TRIGGER_TEMPLATES`. The inspector and validation read it. An optional `hint` is shown above its settings. A `sensor` parameter lists the device types that fit. A `subsystem` or `machine` parameter becomes a dropdown of those entities.
- **Substate template:** add an entry to `SUBSTATE_TEMPLATES`. Its `params` become fields, with limits.
- **TalonFX setting:** add `[name, default, options or limits]` to `TALON_FX_CONFIG_SCHEMA`.
