import { changed } from "../core/changes.ts";
import * as store from "../core/store.ts";
import type { State, Trigger } from "../core/types.ts";
import type { Arrow } from "./arrow.ts";
import { graphObjects, isNode, type DrawnObject } from "./board.ts";
import type { Node } from "./node.ts";
import { IS_MAC } from "./viewport.ts";
import { cancelConnecting } from "./waiting.ts";

export const selection = new Set<DrawnObject>();
let offBoardId: string | null = null; // the state or trigger chosen in the sidebar that has no node to select

// What a box selects: nodes and NOT blocks. They have a place of their own.
export type Selectable = Exclude<DrawnObject, Arrow>;

export function isSelectable(object: DrawnObject): object is Selectable {
    return object.kind !== "arrow";
}

// Shift (or Cmd on Mac / Ctrl elsewhere) adds to or toggles the selection
export function isAdditiveEvent(e: MouseEvent) {
    return e.shiftKey || (IS_MAC ? e.metaKey : e.ctrlKey);
}

export function setSelected(item: DrawnObject, selected: boolean) {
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
export function restoreSelection(items: readonly DrawnObject[]) {
    clearSelection();
    for (const { id } of items) if (graphObjects.has(id)) setSelected(graphObjects.get(id)!, true);
}

// Also cancels an arrow waiting for its next node. Clicking another node must not
// use this, because that click finishes the arrow.
export function deselectAll() {
    cancelConnecting();
    clearSelection();
}

// Selects these nodes and nothing else.
export function selectNodes(nodes: readonly DrawnObject[]) {
    deselectAll();
    for (const node of nodes) setSelected(node, true);
}

// Selects a new node, so that its settings are open. An arrow that waits goes on waiting.
export function selectAdded(node: DrawnObject) {
    clearSelection();
    setSelected(node, true);
}

// Selects a state or trigger that is not on the board.
export function selectOffBoard(id: string) {
    deselectAll();
    offBoardId = id;
}

// The one selected state or trigger, or null. `node` is its place on the board, or null if it has none or if
// several copies are selected.
export function selectedEntity(): { entity: State | Trigger; node: Node | null } | null {
    const [first] = selection;
    if (!first) {
        const entity = store.get(offBoardId) as State | Trigger | undefined;
        return entity ? { entity, node: null } : null;
    }
    if (!isNode(first) || [...selection].some((other) => !isNode(other) || other.entityId !== first.entityId)) return null;
    return { entity: first.data, node: selection.size === 1 ? first : null };
}
