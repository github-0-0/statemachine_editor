# Monophonic FSM editor

A browser editor for robot finite state machines: states, triggers, subsystems and sensors.
It is written in TypeScript and built with Vite. The finished editor is static files, so it needs no server of its own. It does not generate robot code.

## Run

You need [Node](https://nodejs.org) 22.18 or newer.

```
npm install     # once, and again when package.json changes
npm run dev
```

This opens http://localhost:8000/idx.html. When you change a file, the page reloads.

To put the editor on a website, run `npm run build` and copy the folder `dist/` there. `npm run preview` shows what is in it, at the same address.

On [Cloudflare Pages](https://developers.cloudflare.com/pages/), connect this repository with the build command `npm run build` and the output directory `dist`. Every push to `main` then updates the website.

## Guide

The guide has a tutorial, how-tos and a reference: http://localhost:8000/guide/index.html, or press **Guide** at the bottom left of **FSM Editor**. Its pages are Markdown files in [guide/](guide/README.md), so you can also read them on GitHub.

## AI assistants

`mcp/server.ts` is an MCP server. With it, an assistant such as Claude can read and change the projects in the folder of a robot project. For Claude Code, run this in that folder, with the full paths:

```
claude mcp add monophonic -- node /path/to/statemachine_editor/mcp/server.ts /path/to/robot
```

See [the guide](guide/guides/ai-assistant.md) for Claude Desktop, and for what you can ask.

## Use

1. In **Hardware**, add your motors and sensors. Each has a card with its address and settings. In **Subsystems**, add the subsystems, and choose the motors and substates of each. For a [swerve drive](guide/guides/swerve-drive.md), you can load the `TunerConstants.java` of CTRE's Tuner X. In **Paths**, change the paths of PathPlanner and the points that the drive goes to, on a drawing of the field.
2. In **FSM Editor**, add states and triggers in the left panel. For a state, press **+ State**, type a name and press Enter. Press Enter again for the next one. For a trigger, press **+ Trigger** and choose a preset. It suggests a name. Each lands in a free place, states in every other column and triggers in the ones between.
3. Connect nodes by clicking one and then the other. Click an empty place instead to add there what comes next. The robot leaves a state only when it is finished. Between two states, a menu offers what else it waits for, or an arrow without a trigger.
4. In **Substates**, choose what each subsystem does in each state. If a substate is missing, press **+** next to the subsystem's name, which goes to the Subsystems tab to add it. Type a name in the last row to add a state. To make a state do the same as another one, press **Copy from…** in its row and choose that one. The 3D preview beside the table shows the state whose row you used last. You can also select a single state in **FSM Editor** and set its substates there.
5. In **FSM Editor**, select a trigger to set its parameters.
6. Type the project's name at the top and press Enter to save it in the browser. After that, Ctrl/Cmd+S saves from any tab. In **Saves & Export**, start a new project, open a saved one, or export a `.mono` file. Older files that end in `.mono.json` still open.
7. In **3D Preview**, choose a state to see how the robot stands in it. If the state machine runs a swerve drive, the robot is on the field.

| Action | How |
|---|---|
| Add on the board | Double-click an empty place for a state, or right-click it for a state or trigger |
| Add what comes next | Right-click a node, click it and then an empty place, or select it and press N |
| Add from the sidebar | Use **+ State** or **+ Trigger**. NOT blocks are under **+ Trigger** |
| Add a copy of a trigger | Press **==>** in its row in the sidebar, right-click it on the board, or select it there and press Ctrl/Cmd+D |
| Connect two nodes | Click one, which then pulses, and click the other. Press Escape, or click the first one again, to stop |
| Connect with the keyboard | Tab to a node and press Enter, then do the same on the next one |
| Select several | Drag on empty board, or Shift-click or Ctrl-click (Cmd on Mac) |
| Show in the inspector | Right-click a node or arrow and choose **Inspect**, or click a state or trigger in the sidebar. A click on a node shows it too |
| Rename | Right-click a state or trigger, select it and press F2, or press ✎ in its row |
| Add or remove NOT | Right-click a trigger, or drag a NOT block onto it |
| Add a waypoint | Click an edge to select it, then click it again |
| Remove from board | Double-click or right-click a node, NOT block or waypoint, or select it and press Delete or Backspace. For an edge, right-click it or select it and press Delete, because a second click adds a waypoint |
| Cancel a drag, box selection or waiting arrow | Escape |
| Save | Ctrl/Cmd+S, or press **Save** at the top. Text you are still typing is saved too |
| Undo / redo | Ctrl/Cmd+Z, and Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z |
| Zoom | Zoom buttons, or Ctrl/Cmd + mouse wheel |
| See the whole graph | F, or press **Fit** next to the zoom buttons |
| Tidy up the graph | O, or press **Organize** there. It goes from top to bottom, starting with the state DEFAULT. Undo brings the old places back |
| Close an error | Escape, or press × in it |
| Go straight to a tab | Each tab has its own address, such as `idx.html#hardware`. A reload stays on the open tab |
| Hide or show both side panels | H. For one of them, press « or » |

When two nodes are connected both ways, one of the arrows is drawn around them, so both can be seen. If you give that arrow a waypoint, it keeps its route and gets the corners as waypoints too.

A name that is too long for its row scrolls sideways. Rest the pointer on it to see all of it.

Removing a node keeps the state or trigger in the sidebar. Press **==>** in its row to put it back, or **×** to delete it. Deleting a trigger also deletes all its copies.
A state and a trigger can have the same name. Two states of one state machine cannot, and neither can two of its triggers.

## Problems and unfinished things

The **Problems** tab lists what is wrong or missing. Its number is in the top bar on every tab, or a ✓ if there is nothing. Red problems contradict something, such as two devices with the same CAN ID. Orange things are not there yet, such as a trigger without a sensor or a state that leads nowhere. Press a line to go to the place where you can fix it. If a trigger has copies on the board, all of them are selected. Dark yellow warnings name motors with a kP of 0, and motion limits at 0 that a substate uses. A 0 can be right, so warnings are not in the number and do not stop the Java export. The states, triggers and motors in the list also have a **!** on the board, in the sidebar and on their card.

An error message, such as for a name that is already taken, stays at the bottom until you close it or the next try works.

## One trigger in several paths

Say the states L1, L2 and L3 all wait for the same SCORE trigger, and each goes on to its own state. With one SCORE node, any way in could take any way out. So give each path its own copy:

1. Add the trigger SCORE, then press **==>** in its row in the sidebar, twice. It is now on the board three times.
2. Connect L1 → SCORE → SCORE L1, L2 → SCORE → SCORE L2 and L3 → SCORE → SCORE L3, each through its own copy.

The copies are one trigger: a new name or setting applies to all of them. Arrows and NOT belong to each copy. A state is on the board only once.

## Decisions

A decision marks a path that the robot should take only on purpose. It is a trigger, like `SmDecision` in the robot library: the state machine turns it on when the way to its target leads through it.

For example, to score on L3 or L4:

1. In **FSM Editor**, add the states READY, SCORE L3 and SCORE L4.
2. Add two triggers with the preset **Decision**, called WANT L3 and WANT L4.
3. Connect READY → WANT L3 → SCORE L3, and READY → WANT L4 → SCORE L4.

A [state machine on top](#several-state-machines) chooses the target, or robot code does with `setTarget`. So one graph works in both teleop and auto.

## Several state machines

A project can hold several state machines, each with its own board. A state of one can choose a state of another, the way it chooses a substate of a motor. So TELEOP, and a machine for each auto routine, can all tell ROBOT where to go. ROBOT gets there along its own paths.

1. Press **+** next to the machine's name, at the top left of **FSM Editor**. Choose whether the new machine goes above the open one, below it, or is not linked yet. It opens. The dropdown goes from one to another.
2. Add its states. In the inspector, choose the state of the machine below for each one. The **Machine tree** at the top left then shows it below. Click a machine there to open it. The line below the tabs shows the open one and those above it, such as AUTO › ROBOT.
3. To wait until the machine below is there, add a trigger with the preset **Arrived**.
4. Press **⚙** next to the name to rename, duplicate or delete a machine, or **×** in the tree to delete one. The inspector also shows this while nothing is selected.
5. Every machine starts in its state **DEFAULT**. It is always on the board and cannot be renamed or deleted.

A state is finished when all its subsystems are. No way out of it is taken before that. Uncheck those that do not matter under **Must be finished** in the inspector.
The problems list shows subsystems that several machines use at once. If the machine below has no path to a state chosen from above, it stays where it is.
Projects from before this have one machine, called MAIN.

## 3D preview

Unfinished: see [what is missing](docs/PLAN.md#phase-4-3d-preview).

The **3D Preview** tab shows every subsystem in the pose of the chosen state, and sets which part of the robot each one moves. The same view appears in **Substates**, in the inspector when a state is selected, and in the subsystem editor. There, choose a substate for each other subsystem under **Other subsystems** to see them all together. If a line below it says that a subsystem is not linked to a part, click it to choose the part. Without a robot model it uses simple shapes.

If the open state machine, or one below it, runs a swerve drive, the robot is on the field: at the point of **Go to point**, or driving along the path of **Follow path**. Under **Show**, choose the whole field, the robot on it, or only the robot. The other previews are smaller, so they look at the robot. The drive's own substates are shown on the whole field in **Subsystems**.

To use your own robot:

1. Export it from Onshape with FRCShaper, which gives a `.zip`. If it has a `mates.json`, elevator stages (cascade and continuous) and linkages, such as a 4-bar, move as in the CAD. Any other AdvantageScope robot folder works too.
2. In the **3D Preview** tab, press **Load robot** and choose the `.zip`.
3. Under **What each subsystem moves**, choose a part for each subsystem. While you use its settings, its part is red.
4. If a part stays behind when another one moves, choose what it is attached to under **What each part sits on**.

Without FRCShaper, you can load one `.glb` together with a `robot-model.json` that says which parts move and how. See [the format](docs/ARCHITECTURE.md#robot-models).

The model is kept in this browser, not in the project file.

## Field simulation

The **Simulation** tab puts the robot on the 2023 field. Everything moves by forces: the arm has weight and hits things, and the rollers of the intake pull cones and cubes in by friction only. There are human players, a match clock and a score. The state machines of the project run by themselves, or you connect the real robot code. Drive with a gamepad or the keyboard. See [the guide](guide/guides/simulation.md).

## Saving

The project's name is at the top of every tab, with an **Unsaved** mark when there are changes. Saving under the name of another saved project asks before replacing it. An imported file is saved at once, and gets a number if its name is taken. **Saves & Export** marks the project that is open.

Browser saves live in this browser's `localStorage`, so export a file for backups or to move machines.

## Test

Run `npm install` first. On Windows, use `py` instead of `python3`.

```
npm test                        # store, validation, history (Node)
npm run check                   # the types
python3 tests/guide_pictures.py # follows the tutorial and renews the guide's pictures (needs Playwright and Chromium)
python3 tests/browser_test.py   # undo and the main features (needs Playwright and Chromium)
python3 tests/editing_test.py   # fields, clicks and shortcuts (needs the same)
python3 tests/saves_test.py     # saves, files and other tabs (needs the same)
python3 tests/robot_project_test.py  # saving into a robot project (needs the same)
python3 tests/paths_test.py          # the paths of a robot project, and points on the field (needs the same)
python3 tests/machines_test.py  # several state machines (needs the same)
python3 tests/board_test.py     # dragging, selecting and connecting on the board (needs the same)
python3 tests/files_test.py     # odd and damaged project files (needs the same)
python3 tests/access_test.py    # contrast, keyboard use and names for screen readers (needs the same)
python3 tests/model_test.py     # robot models in the 3D preview (needs the same)
python3 tests/simulation_test.py  # the Simulation tab (needs the same)
python3 tests/build_test.py     # the types and the finished build (needs the same)
```

Add `firefox` to a browser test to run it in Firefox. The commands do not depend on each other, so they can run at the same time.

`bash .claude/skills/supervise/test.sh` runs them all in Chromium, three at a time. While you work, `npm test` and the suites for what you changed are enough. Before a merge into `main`, add `--with-firefox` to run them in both browsers.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PLAN.md](docs/PLAN.md).
