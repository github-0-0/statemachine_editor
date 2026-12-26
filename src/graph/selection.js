import { changed } from "../core/changes.js";
import * as store from "../core/store.js";
import { graphObjects, isNode } from "./board.js";
import { IS_MAC } from "./viewport.js";
import { cancelConnecting } from "./waiting.js";

export const selection = new Set();
let offBoardId = null; // the state or trigger chosen in the sidebar that has no node to select

export function isSelectable(object) {
    return object.kind !== "arrow";
}

// Shift (or Cmd on Mac / Ctrl elsewhere) adds to or toggles the selection
export function isAdditiveEvent(e) {
    return e.shiftKey || (IS_MAC ? e.metaKey : e.ctrlKey);
}

export function setSelected(item, selected) {
    changed();
    offBoardId = null;
    if (selected) selection.add(item);
    else selection.delete(item);
    item.el.classList.toggle("selected", selected);
}

export function clearSelection() {
    changed();
    offBoardId = null;
    for (const item of [...selection]) {
        setSelected(item, false);
    }
}

// Selects exactly these again, except for any that were deleted.
export function restoreSelection(items) {
    clearSelection();
    for (const { id } of items) if (graphObjects.has(id)) setSelected(graphObjects.get(id), true);
}

// Also cancels an arrow waiting for its next node. Clicking another node must not
// use this, because that click finishes the arrow.
export function deselectAll() {
    cancelConnecting();
    clearSelection();
}

// Selects these nodes and nothing else.
export function selectNodes(nodes) {
    deselectAll();
    for (const node of nodes) setSelected(node, true);
}

// Selects a new node, so that its settings are open. An arrow that waits goes on waiting.
export function selectAdded(node) {
    clearSelection();
    setSelected(node, true);
}

// Selects a state or trigger that is not on the board.
export function selectOffBoard(id) {
    deselectAll();
    offBoardId = id;
}

// The one selected state or trigger, or null. `node` is its place on the board, or null if it has none or if
// several copies are selected.
export function selectedEntity() {
    const [first] = selection;
    if (!first) return store.get(offBoardId) ? { entity: store.get(offBoardId), node: null } : null;
    if (!isNode(first) || [...selection].some(({ entityId }) => entityId !== first.entityId)) return null;
    return { entity: first.data, node: selection.size === 1 ? first : null };
}
