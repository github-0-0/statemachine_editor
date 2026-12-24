# Monophonic FSM editor

A browser editor for robot finite state machines: states, triggers, subsystems and sensors.
It uses native ES modules, with no build step or runtime dependencies. It does not generate robot code.

## Run

Serve the folder over HTTP (opening `idx.html` as a file will not load the modules):

```
python3 -m http.server 8000
```

Then open http://localhost:8000/idx.html.

## Use

1. In **Hardware & Subsystems**, add subsystems and sensors. For each subsystem, set up motors and substates.
2. In **FSM Editor**, add states and triggers.
3. Connect two nodes by clicking one, then the other. One of them must be a trigger.
4. Select a state to assign substates, or a trigger to set its parameters.
5. In **Saves & Export**, save in the browser or export a `.mono.json` file.
6. In **3D Preview**, choose a state to see how the robot stands in it.

| Action | How |
|---|---|
| Select several | Drag on empty board, or Shift-click or Ctrl-click (Cmd on Mac) |
| Rename | Double-click a state, or select a state or trigger and press F2 |
| Toggle NOT | Double-click a trigger, or drag a NOT block onto it |
| Remove NOT | Double-click or right-click the NOT tab |
| Add a waypoint | Click an edge to select it, then click it again |
| Remove from board | Delete or Backspace, or right-click a node, edge or waypoint |
| Cancel a drag or box selection | Escape |
| Undo / redo | Ctrl/Cmd+Z, and Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z |
| Zoom | Zoom buttons, or Ctrl/Cmd + mouse wheel |

Removing a node keeps the state or trigger in the sidebar. Use `==>` to put it back, or `×` to delete it.

## 3D preview

The **3D Preview** tab shows every subsystem in the pose of the chosen state, and sets how each joint moves. The same view appears in the inspector when a state is selected, and in the subsystem editor. Without a robot model it uses simple shapes.

To use your own robot:

1. Export it as one `.glb`, and write a `robot-model.json` that says which parts move and how. See [the format](docs/ARCHITECTURE.md#robot-model-format).
2. In the **3D Preview** tab, press **Load .glb + .json** and choose both files together.
3. Under **How each joint moves**, choose a joint for each subsystem.

The model is kept in this browser, not in the project file.

## Saving

Browser saves live in this browser's `localStorage`, so export a file for backups or to move machines.

## Test

On Windows, use `py` instead of `python3`.

```
npm test                        # store, validation, history (Node)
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
