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

| Action | How |
|---|---|
| Select several | Drag on empty board, or Shift-click or Ctrl-click (Cmd on Mac) |
| Rename | Double-click a state, or select a state or trigger and press F2 |
| Toggle NOT | Double-click a trigger, or drag a NOT block onto it |
| Remove NOT | Double-click or right-click the NOT tab |
| Add a waypoint | Click an edge to select it, then click it again |
| Remove from board | Delete or Backspace, or right-click a node, edge or waypoint |
| Undo / redo | Ctrl/Cmd+Z, and Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z |
| Zoom | Zoom buttons, or Ctrl/Cmd + mouse wheel |

Removing a node keeps the state or trigger in the sidebar. Use `==>` to put it back, or `×` to delete it.

## Saving

Browser saves live in this browser's `localStorage`, so export a file for backups or to move machines.
Projects saved by the old `t.js` editor open as converted copies, from **Saves & Export** or by importing the exported file.
The original is left untouched, and the page lists what to check. Browser saves only show up if this page has the same address as the old one.

## Test

```
npm test                        # store, validation, history (Node)
python3 tests/browser_test.py   # undo and save behavior (needs Playwright and Chromium)
python3 tests/browser_test.py firefox   # the same in Firefox
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PLAN.md](docs/PLAN.md).
