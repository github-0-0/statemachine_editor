# Monophonic FSM editor

A browser editor for robot finite state machines: states, triggers, subsystems and sensors.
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

1. In **Hardware & Subsystems**, add subsystems and sensors. For each subsystem, set up motors and substates.
2. In **FSM Editor**, add states and triggers with **+ State** and **+ Trigger** at the top left: type a name and press Enter, then press Enter again for the next one. For a trigger, choose a preset first. It suggests a name. Each lands in a free place, states in every other column and triggers in the ones between.
3. Connect nodes with the dot at the bottom of each one: click it, then click the next nodes one by one. For a single arrow, you can also drag from the dot to another node. Between two states there must be a trigger.
4. In **Substates**, choose what each subsystem does in each state. To make a state do the same as another one, press **Copy from…** in its row and choose that one. You can also select a single state in **FSM Editor** and set its substates there.
5. In **FSM Editor**, select a trigger to set its parameters.
6. Type the project's name at the top and press Enter to save it in the browser. After that, Ctrl/Cmd+S saves from any tab. In **Saves & Export**, start a new project, open a saved one, or export a `.mono.json` file.
7. In **3D Preview**, choose a state to see how the robot stands in it.

| Action | How |
|---|---|
| Add on the board | Double-click it for a state. Drag from the dot of a node to an empty place, or select the node and press N, to choose what comes next |
| Add from the sidebar | Press **+ State** or **+ Trigger**, type a name and press Enter. NOT blocks are under **+ Trigger** |
| Add a copy of a trigger | Point at its row in the sidebar and press **Copy**, or select it on the board and press Ctrl/Cmd+D |
| Connect a path | Click the dot of the first node, then each next node, or the empty board to add one there. Press Escape to stop |
| Connect two nodes | Drag from the dot of one to the other |
| Connect with the keyboard | Tab to a dot and press Enter, then do the same on the next one |
| Select several | Drag on empty board, or Shift-click or Ctrl-click (Cmd on Mac) |
| Show in the inspector | Click a node on the board, or a state or trigger in the sidebar |
| Rename | Double-click a state, select a state or trigger and press F2, or press ✎ in its row |
| Toggle NOT | Double-click a trigger, or drag a NOT block onto it |
| Remove NOT | Double-click or right-click the NOT tab |
| Add a waypoint | Click an edge to select it, then click it again |
| Remove from board | Delete or Backspace, or right-click a node, edge or waypoint |
| Cancel a drag, box selection or waiting arrow | Escape |
| Save | Ctrl/Cmd+S, or press **Save** at the top. Text you are still typing is saved too |
| Undo / redo | Ctrl/Cmd+Z, and Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z |
| Zoom | Zoom buttons, or Ctrl/Cmd + mouse wheel |
| See the whole graph | F, or press **Fit** next to the zoom buttons |
| Tidy up the graph | O, or press **Organize** there. It goes from top to bottom, starting with the state DEFAULT. Undo brings the old places back |
| Close an error | Escape, or press × in it |
| Hide or show both side panels | H. For one of them, press « or » |

When two nodes are connected both ways, one of the arrows is drawn around them, so both can be seen. If you give that arrow a waypoint, it keeps its route and gets the corners as waypoints too.

A row in the sidebar shows its buttons when you point at it, select it or reach it with Tab. A name that is too long for its row scrolls sideways. Rest the pointer on it to see all of it.

Removing a node keeps the state or trigger in the sidebar, where its row is faded. Press **Place** in the row to put it back, or **×** to delete it. Deleting a trigger also deletes all its copies.
A state and a trigger can have the same name. Two states of one state machine cannot, and neither can two of its triggers.

## Problems and unfinished things

The button at the top right shows on every tab what is wrong or missing. Red problems contradict something, such as two devices with the same CAN ID. Orange things are not there yet, such as a trigger without a sensor or a state that leads nowhere. Press the button to see the list, and press a line to go to the place where you can fix it. If a trigger has copies on the board, all of them are selected. The states and triggers in the list also have a **!** on the board and in the sidebar.

An error message, such as for a name that is already taken, stays at the bottom until you close it or the next try works.

## One trigger in several paths

Say the states L1, L2 and L3 all wait for the same SCORE trigger, and each goes on to its own state. With one SCORE node, any way in could take any way out. So give each path its own copy:

1. Add the trigger SCORE, then point at its row in the sidebar and press **Copy**, twice. It is now on the board three times.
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

1. Press **+** next to the machine's name, at the top left of **FSM Editor**. A new machine opens. The dropdown goes from one to another.
2. Add its states. In the inspector, choose the state of the machine below for each one. The buttons at the top left go down to it (↓) and back (›).
3. To wait until the machine below is there, add a trigger with the preset **Arrived**.
4. Press **⚙** next to the name to rename or delete a machine. The inspector also shows this while nothing is selected.
5. Every machine starts in its state **DEFAULT**, which has a green **START** label. It is always on the board and cannot be renamed or deleted.

A state is finished when all its subsystems are. Uncheck those that do not matter under **Must be finished** in the inspector.
The problems list shows subsystems that several machines use at once. If the machine below has no path to a state chosen from above, it stays where it is.
Projects from before this have one machine, called MAIN.

## 3D preview

The **3D Preview** tab shows every subsystem in the pose of the chosen state, and sets which part of the robot each one moves. The same view appears in the inspector when a state is selected, and in the subsystem editor. Without a robot model it uses simple shapes.

To use your own robot:

1. Export it from Onshape with FRCShaper, which gives a `.zip`. Any other AdvantageScope robot folder works too.
2. In the **3D Preview** tab, press **Load robot** and choose the `.zip`.
3. Under **What each subsystem moves**, choose a part for each subsystem. While you use its settings, its part is red.
4. If a part stays behind when another one moves, choose what it is attached to under **What each part sits on**.

Without FRCShaper, you can load one `.glb` together with a `robot-model.json` that says which parts move and how. See [the format](docs/ARCHITECTURE.md#robot-models).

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
python3 tests/machines_test.py  # several state machines (needs the same)
python3 tests/board_test.py     # dragging, selecting and connecting on the board (needs the same)
python3 tests/files_test.py     # odd and damaged project files (needs the same)
python3 tests/access_test.py    # contrast, keyboard use and names for screen readers (needs the same)
python3 tests/model_test.py     # robot models in the 3D preview (needs the same)
```

Add `firefox` to a browser test to run it in Firefox. For `board_test.py`, this covers one fix that Chromium cannot. The commands do not depend on each other, so they can run at the same time.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PLAN.md](docs/PLAN.md).
