# Architecture

## Layout

| Path | Contents |
|---|---|
| `src/main.js` | Startup and event wiring |
| `src/core/store.js` | Entities by ID, the source of truth |
| `src/core/validate.js`, `references.js` | Checking loaded projects, finding links to deleted entities |
| `src/core/convert-v1.js` | Converting saves from the old editor (version 1) |
| `src/core/project.js` | Board to JSON and back |
| `src/core/history.js`, `changes.js` | Undo/redo and change notification |
| `src/core/registry.js`, `talonfx-config.js` | Trigger and substate templates, TalonFX settings |
| `src/core/devices.js`, `storage.js` | CAN/DIO addresses, limits and conflicts, safe `localStorage` |
| `src/graph/` | Nodes, arrows, NOT blocks, dragging, selection, viewport |
| `src/views/` | Sidebar lists, inspector, hardware editor, saves |
| `src/ui/` | Form controls, modal, banner, rename, tabs and toggles |

## Data flow

1. An edit goes through the store or a graph object.
2. It calls `changed()`. Calls made in the same task are merged.
3. `main.js` commits a history snapshot and redraws the lists and inspector.

Entities are frozen. Change them with `store.update(id, fields)`. A node keeps only an entity ID.
Code that adds a new kind of edit must call `changed()`, or it cannot be undone.

## Project format

```json
{
  "format": "monophonic-project",
  "version": 2,
  "templates": [],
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
| `subsystem` | `port`, `canBus`, `unitBasis`, `followers`, `substates`, `config` |
| `sensor` | `deviceType`, `port`, `canBus`, `inverted` |

`config` stores only values that differ from the default, keyed like `Slot0.kP`.
`templates` holds subsystem templates saved in the old editor. Any item can also have a `description`.
Early drafts have no `format` or `version` and still load. Raise `VERSION` in `validate.js` when old files need converting.

A project is validated in full before the board is replaced. Links to deleted entities are kept and shown as warnings.
Triggers and substates have a `source`: `"template"` (with `templateId` and `params`) or `"custom"` (with `symbol`).

## Extending

- **Trigger template:** add an entry to `TRIGGER_TEMPLATES`. The inspector and validation read it.
- **Substate template:** add an entry to `SUBSTATE_TEMPLATES`. Its `params` become fields, with limits.
- **TalonFX setting:** add `[name, default, options or limits]` to `TALON_FX_CONFIG_SCHEMA`.
