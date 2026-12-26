// What a right-click on the board offers.
import { isDefaultState } from "../core/default-state.js";
import { openContextMenu } from "../ui/context-menu.js";
import { besidePointer, openAddMenu } from "./add-menu.js";
import { board, graphObjects, isNode } from "./board.js";
import { copySelectedTriggers, removeFromBoard } from "./edit-board.js";
import { deselectAll, selection, setSelected } from "./selection.js";
import { clientToBoard } from "./viewport.js";

const NAMES = { state: "State", trigger: "Trigger", arrow: "Arrow", not: "NOT block" };

// The node, arrow or NOT block at an element, with the index of the waypoint if it is one. Null on the empty board.
function findObject(target) {
    for (const object of graphObjects.values()) {
        if (object.el.contains(target)) return { object };
        const waypoint = object.circles?.indexOf(target) ?? -1;
        if (waypoint >= 0) return { object, waypoint };
    }
    return null;
}

function emptyBoardItems(event) {
    const add = (kind) => () => openAddMenu({ kind, point: clientToBoard(event.clientX, event.clientY), corner: besidePointer(event) });
    return [["New state…", add("state")], ["New trigger…", add("trigger")]];
}

function nodeItems(node, inspect) {
    const stays = isDefaultState(node.data);
    return [
        ["Inspect", inspect],
        ...(stays ? [] : [["Rename", () => node.rename()]]),
        ...(node.kind === "trigger" ? [
            [node.isInverted ? "Remove NOT" : "Add NOT", () => node.setNot(node.isInverted ? null : "left")],
            ["Add a copy", copySelectedTriggers],
        ] : []),
        ...(stays ? [] : [["Delete from board", () => node.remove()]]),
    ];
}

function itemsFor({ object, waypoint }, inspect) {
    if (selection.size > 1) return [[`Delete these ${selection.size} from board`, () => removeFromBoard([...selection])]];
    if (isNode(object)) return nodeItems(object, inspect);
    const remove = [`Delete ${object.kind === "arrow" ? "arrow" : "NOT block"}`, () => object.remove()];
    if (waypoint !== undefined) return [["Delete waypoint", () => object.removeWaypoint(waypoint)], remove];
    return object.kind === "arrow" ? [["Inspect", inspect], remove] : [remove];
}

// `inspect` shows the settings of what is selected.
export function setupBoardMenu(inspect) {
    board.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const found = findObject(event.target);
        // The menu is for all that is selected, if this is a part of it.
        if (!found || !selection.has(found.object)) deselectAll();
        if (found) setSelected(found.object, true);
        openContextMenu(found ? NAMES[found.object.kind] : "Board", found ? itemsFor(found, inspect) : emptyBoardItems(event), event);
    });
}
