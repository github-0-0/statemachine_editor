# Monophonic FSM editor

A browser editor for robot finite state machines: states, triggers, subsystems, sensors, and the decisions and requests that the driver or the auto routine makes.
It uses native ES modules, with no build step or runtime dependencies. It does not generate robot code.

## Run

Serve the folder over HTTP (opening `idx.html` as a file will not load the modules):

```
python3 -m http.server 8000
```

Then open http://localhost:8000/idx.html.

## Guide

The guide has a tutorial, how-tos and a reference: http://localhost:8000/guide/index.html, or press **Guide** at the bottom left of **FSM Editor**. Its pages are Markdown files in [guide/](guide/README.md), so you can also read them on GitHub.

## Use

1. In **Hardware & Subsystems**, add subsystems and sensors. For each subsystem, set up motors and substates. Add [decisions and requests](#decisions-and-requests) here too.
2. In **FSM Editor**, add states and triggers: type a name and press Enter, then type the next one. A trigger without a name is called like its preset. Each lands in a free place, states in every other column and triggers in the ones between.
3. Connect nodes with the dot at the bottom of each one: click it, then click the next nodes one by one. For a single arrow, you can also drag from the dot to another node. Between two states there must be a trigger.
4. In **Substates**, choose what each subsystem does in each state. To make a state do the same as another one, press **Copy from…** in its row and choose that one. You can also select a single state in **FSM Editor** and set its substates there.
5. In **FSM Editor**, select a trigger to set its parameters.
6. Type the project's name at the top and press Enter to save it in the browser. After that, Ctrl/Cmd+S saves from any tab. In **Saves & Export**, start a new project, open a saved one, or export a `.mono.json` file.
7. In **3D Preview**, choose a state to see how the robot stands in it.

| Action | How |
|---|---|
| Add | Type a name and press Enter, or press the button next to it |
| Add a copy of a trigger | Press `==>` in its row, or select it on the board and press Ctrl/Cmd+D |
| Connect a path | Click the dot of the first node, then each next node. Press Escape or click the empty board to stop |
| Connect two nodes | Drag from the dot of one to the other |
| Connect with the keyboard | Tab to a dot and press Enter, then do the same on the next one |
| Select several | Drag on empty board, or Shift-click or Ctrl-click (Cmd on Mac) |
| Rename | Double-click a state, or select a state or trigger and press F2 |
| Toggle NOT | Double-click a trigger, or drag a NOT block onto it |
| Remove NOT | Double-click or right-click the NOT tab |
| Add a waypoint | Click an edge to select it, then click it again |
| Remove from board | Delete or Backspace, or right-click a node, edge or waypoint |
| Cancel a drag, box selection or waiting arrow | Escape |
| Save | Ctrl/Cmd+S, or press **Save** at the top. Text you are still typing is saved too |
| Undo / redo | Ctrl/Cmd+Z, and Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z |
| Zoom | Zoom buttons, or Ctrl/Cmd + mouse wheel |
| See the whole graph | F, or press **Fit** next to the zoom buttons |
| Close an error | Escape, or press × in it |
| Hide or show both side panels | H. For one of them, press « or » |

When two nodes are connected both ways, one of the arrows is drawn around them, so both can be seen. If you give that arrow a waypoint, it keeps its route and gets the corners as waypoints too.

A name that is too long for its row scrolls sideways. Rest the pointer on it to see all of it.

Removing a node keeps the state or trigger in the sidebar. Use `==>` to put it back, or `×` to delete it, with all its copies.
A state and a trigger can have the same name. Two states cannot, and neither can two triggers.

## Problems

When something does not fit, such as two devices with the same CAN ID or a state that uses a deleted substate, a red **⚠ problems** button appears at the top of the board. Press it to see the list, and press a problem to go to the field where you can fix it. If a trigger has copies on the board, all of them are selected. The **Hardware & Subsystems** tab shows the same list in a red bar.

An error message, such as for a name that is already taken, stays at the bottom until you close it or the next try works.

## One trigger in several paths

Say the states L1, L2 and L3 all wait for the same SCORE trigger, and each goes on to its own state. With one SCORE node, any way in could take any way out. So give each path its own copy:

1. Add the trigger SCORE, then press `==>` in its row twice. It is now on the board three times.
2. Connect L1 → SCORE → SCORE L1, L2 → SCORE → SCORE L2 and L3 → SCORE → SCORE L3, each through its own copy.

The copies are one trigger: a new name or setting applies to all of them. Arrows and NOT belong to each copy. A state is on the board only once.

## Decisions and requests

They let one graph work in both auto and teleop. The graph says what it waits for. Robot code sets it, from a button in teleop or from the routine in auto.

- A **decision** is a choice that stays until it is changed, such as TARGET LEVEL with the options L3 and L4.
- A **request** is a one-time "go", such as CONFIRM SCORE.

For example, to score on L3 or L4 with one confirm button:

1. In **Hardware & Subsystems**, under **Driver & Auto Inputs**, add a decision called TARGET LEVEL. Add the options L3 and L4. If the robot should start with one of them chosen, set it as **Starting option**.
2. Add a request called CONFIRM SCORE. **Remember early press** matters only if a path also waits for something else, such as a sensor: the press is then kept until that is true.
3. In **FSM Editor**, add the states READY, SCORE L3 and SCORE L4.
4. Add two triggers with the preset **Decision is**, called WANT L3 and WANT L4. Select each one, and choose TARGET LEVEL and its option.
5. Add a trigger with the preset **Requested**, called CONFIRM. Select it and choose CONFIRM SCORE. Press `==>` in its row, so that each path has [its own copy](#one-trigger-in-several-paths).
6. Connect READY → WANT L3 → CONFIRM → SCORE L3, and READY → WANT L4 → the other CONFIRM → SCORE L4.

In READY, the driver picks a level and then presses confirm, and the robot scores there. A press before READY is ignored, and changing the level clears an earlier press. In auto, the routine does the same two things. The editor does not store which button does what: that is set in robot code.

## 3D preview

The **3D Preview** tab shows every subsystem in the pose of the chosen state, and sets how each joint moves. The same view appears in the inspector when a state is selected, and in the subsystem editor. Without a robot model it uses simple shapes.

To use your own robot:

1. Export it as one `.glb`, and write a `robot-model.json` that says which parts move and how. See [the format](docs/ARCHITECTURE.md#robot-model-format).
2. In the **3D Preview** tab, press **Load .glb + .json** and choose both files together.
3. Under **How each joint moves**, choose a joint for each subsystem.

The model is kept in this browser, not in the project file.

## Saving

The project's name is at the top of every tab, with an **Unsaved** mark when there are changes. Saving under the name of another saved project asks before replacing it. **Saves & Export** marks the project that is open.

Browser saves live in this browser's `localStorage`, so export a file for backups or to move machines.

## Test

On Windows, use `py` instead of `python3`.

```
npm test                        # store, validation, history (Node)
python3 tests/guide_pictures.py # follows the tutorial and renews the guide's pictures (needs Playwright and Chromium)
python3 tests/browser_test.py   # undo and the main features (needs Playwright and Chromium)
python3 tests/editing_test.py   # fields, clicks and shortcuts (needs the same)
python3 tests/saves_test.py     # saves, files and other tabs (needs the same)
python3 tests/board_test.py     # dragging, selecting and connecting on the board (needs the same)
python3 tests/files_test.py     # odd and damaged project files (needs the same)
python3 tests/access_test.py    # contrast, keyboard use and names for screen readers (needs the same)
python3 tests/model_test.py     # robot models in the 3D preview (needs the same)
```

Add `firefox` to a browser test to run it in Firefox. For `board_test.py`, this covers one fix that Chromium cannot. The commands do not depend on each other, so they can run at the same time.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PLAN.md](docs/PLAN.md).
