# Architecture

## Layout

| Path | Contents |
|---|---|
| `src/main.js` | Startup and event wiring |
| `src/core/store.js` | Entities by ID, the source of truth |
| `src/core/validate.js`, `references.js` | Checking loaded projects, finding links to deleted entities or unfit sensors |
| `src/core/project.js` | Board to JSON and back |
| `src/core/history.js`, `changes.js` | Undo/redo and change notification |
| `src/core/registry.js`, `talonfx-config.js` | Trigger and substate templates, TalonFX settings |
| `src/core/devices.js`, `storage.js` | CAN/DIO addresses, limits and conflicts, safe `localStorage` |
| `src/core/saved-projects.js` | Projects saved in this browser, and backups of unreadable ones |
| `src/graph/` | Nodes, arrows, NOT blocks, dragging, selection, viewport |
| `src/preview/pose.js` | Works out joint positions from setpoints, no graphics |
| `src/preview/robot-model.js` | Checks and reads `robot-model.json`, no graphics |
| `src/preview/model-loader.js` | Reads a `.glb` and moves its parts, works without WebGL |
| `src/preview/model-storage.js` | Keeps the robot model in IndexedDB |
| `src/preview/scene.js` | Draws the robot model or the placeholder in Three.js, loaded when a preview is first shown |
| `src/views/` | Sidebar lists, inspector, hardware editor, saves, preview placement |
| `src/ui/redraw.js` | Redraws an area and keeps the controls that stay |
| `src/ui/press.js` | Holds drawing back while the mouse button is down |
| `src/ui/` | Form controls, modal, banner, rename, tabs and toggles |
| `vendor/three/` | Copy of Three.js, its orbit controls and its glTF loader, so the editor works offline |

## Data flow

1. An edit goes through the store or a graph object.
2. It calls `changed()`. Calls made in the same task are merged.
3. `main.js` commits a history snapshot at once, and redraws the lists and inspector, after the click if the mouse button is down.

Entities are frozen. Change them with `store.update(id, fields)`. A node keeps only an entity ID.
Code that adds a new kind of edit must call `changed()`, or it cannot be undone.

### Redrawing

`redraw(area, subject, draw)` compares what `draw` returns with what is on the page, and changes only the differences. Controls that stay keep focus, scroll position and clicks. It first saves text still being typed, which Firefox would drop.

- Mark each element in a list that can change with `keyed(key, element)`. Buttons are keyed by their title.
- Add handlers with `on()`, and use `event.currentTarget` in them: a kept control gets the new handlers.
- A control can outlive what it shows. Write with `store.edit()` or `store.editItem()`, which build the change from the entity as it is now, and skip one that is gone.
- Anything that can move controls goes through `afterPress()`, or the click on a control that moved is lost.

## Project format

```json
{
  "format": "monophonic-project",
  "version": 2,
  "items": [{ "id": "…", "kind": "state", "name": "IDLE", "assignments": {} }],
  "nodes": [{ "id": "…", "itemId": "…", "position": [0, 0], "notSide": null }],
  "arrows": [{ "id": "…", "startNodeId": "…", "endNodeId": "…", "waypoints": [] }],
  "notBlocks": [{ "id": "…", "position": [0, 0] }]
}
```

| Kind | Main fields besides `id`, `kind`, `name` |
|---|---|
| `state` | `assignments`: subsystem ID to substate ID |
| `trigger` | `source`, then `templateId` and `params`, or `symbol` and `description` |
| `subsystem` | `port`, `canBus`, `unitBasis`, `followers`, `substates`, `config`, `visualization` |
| `sensor` | `deviceType`, `port`, `canBus`, `inverted` |

`config` stores only values that differ from the default, keyed like `Slot0.kP`. Loading corrects values that older editors accepted (`upgradeConfig`).
`visualization` sets how a joint moves in the 3D preview: `motion`, `axis`, `scale`, `offset`, `jointName`. All are optional.
`jointName` links the subsystem to a robot model joint. The model is not part of the project, so the name is not checked against it.
Early drafts have no `format` or `version`. They load unless they hold values outside today's limits, such as a duty cycle of 12. The message names the value. Only the corrections described here are made silently.
Raise `VERSION` in `validate.js` when old files need converting.

A project is validated in full before the board is replaced. Links to deleted entities, and to sensors that do not fit the trigger, are kept and shown as warnings.
Loading corrects what cannot matter: optional lists and settings that are `null` or belong to another kind are dropped, as are empty assignments, an unknown `unitBasis` becomes `rot`, and anything off the board moves to its nearest edge. Undo and redo use `restoreGraph(json, { exact: true })`, which moves nothing.
Files with more than 100 nested levels are refused, because copying them would overflow the stack.
Triggers and substates have a `source`: `"template"` (with `templateId` and `params`) or `"custom"` (with `symbol`).

### Saves in this browser

`localStorage` holds one object under `monophonic_graph_projects`: project name to `{ json, savedAt }`. The oldest entries are only the text.

- Other tabs can change it, so read it again before each use. Saving asks if the open project's copy was changed elsewhere.
- A damaged entry is shown as "Unreadable" and kept as it is.
- If all of it is unreadable, it is copied to `monophonic_graph_projects_backup` (then `_backup_2`, and so on) before the first write.

## Robot model format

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

`parseRobotModel` returns axes of length 1 and limits in meters or radians, the units `pose.js` works in.
A linked joint's motion, axis and limits override the subsystem's `motion` and `axis`. `scale` and `offset` still apply.
Each joint moves with one subsystem: the first one linked to it.

### Loading and storage

The 3D tab loads a `.glb` and its `robot-model.json` together. `preview-view.js` holds the loaded model.

1. Both files are checked in full before the current model is replaced. Each `node` must be in the displayed scene exactly once, by its name in the file (the Three.js loader renames parts).
2. The `.glb` must contain everything. Files that refer to other files, or use Draco, Meshopt or KTX2 compression, are refused.
3. The model is stored in IndexedDB (`monophonic_robot_model`): one per browser, shared by all projects. If that fails, it lasts until the page closes.

Loading and removing run one at a time, so the last one wins. They never change the project, so they do not call `changed()`.
The stored model is read when a preview or the 3D tab is first shown. If it cannot be read, the placeholder is used.
Lights in the `.glb` are left out, because the 3D view has its own.
The camera moves back when a pose does not fit the usual view. That check uses one stored box per moving part (`posedCorners`), because measuring every mesh is slow.
Each frame computes parts from their rest positions, so errors do not add up. The subsystem editor tints copies of the materials, because parts can share them.

## Extending

- **Trigger template:** add an entry to `TRIGGER_TEMPLATES`. The inspector and validation read it. A `sensor` parameter lists the device types that fit.
- **Substate template:** add an entry to `SUBSTATE_TEMPLATES`. Its `params` become fields, with limits.
- **TalonFX setting:** add `[name, default, options or limits]` to `TALON_FX_CONFIG_SCHEMA`.
