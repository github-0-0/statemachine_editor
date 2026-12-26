// What a right-click on the board offers.
import { isDefaultState } from "../core/default-state.ts";
import { openContextMenu, type MenuItem } from "../ui/context-menu.ts";
import { besidePointer, openAddMenu } from "./add-menu.ts";
import { board, graphObjects, isNode, type DrawnObject } from "./board.ts";
import { chooseNextAt, chooseNextBelow } from "./connect.ts";
import { copySelectedTriggers, removeFromBoard } from "./edit-board.ts";
import type { Node } from "./node.ts";
import { deselectAll, selection, setSelected } from "./selection.ts";
import { clientToBoard } from "./viewport.ts";
import { waitingNode } from "./waiting.ts";

const NAMES = { state: "State", trigger: "Trigger", arrow: "Arrow", not: "NOT block" };

interface Found {
    object: DrawnObject;
    waypoint?: number; // its index, if a waypoint was clicked
}

// The node, arrow or NOT block at an element. Null on the empty board.
function findObject(target: Element): Found | null {
    for (const object of graphObjects.values()) {
        if (object.el.contains(target)) return { object };
        const waypoint = object.kind === "arrow" ? object.circles.indexOf(target as SVGCircleElement) : -1;
        if (waypoint >= 0) return { object, waypoint };
    }
    return null;
}

function emptyBoardItems(event: MouseEvent): MenuItem[] {
    const add = (kind: "state" | "trigger") => () => openAddMenu({ kind, point: clientToBoard(event.clientX, event.clientY), corner: besidePointer(event) });
    return [["New state…", add("state")], ["New trigger…", add("trigger")]];
}

function nodeItems(node: Node, inspect: () => void): MenuItem[] {
    const stays = isDefaultState(node.data);
    return [
        ["Inspect", inspect],
        ["Add what comes next…", () => chooseNextBelow(node)],
        ...(stays ? [] : [["Rename", () => node.rename()] as const]),
        ...(node.kind === "trigger" ? [
            [node.isInverted ? "Remove NOT" : "Add NOT", () => node.setNot(node.isInverted ? null : "left")] as const,
            ["Add a copy", copySelectedTriggers] as const,
        ] : []),
        ...(stays ? [] : [["Delete from board", () => node.remove()] as const]),
    ];
}

function itemsFor({ object, waypoint }: Found, inspect: () => void): MenuItem[] {
    if (selection.size > 1) return [[`Delete these ${selection.size} from board`, () => removeFromBoard([...selection])]];
    if (isNode(object)) return nodeItems(object, inspect);
    const remove: MenuItem = [`Delete ${object.kind === "arrow" ? "arrow" : "NOT block"}`, () => object.remove()];
    if (object.kind !== "arrow") return [remove];
    if (waypoint !== undefined) return [["Delete waypoint", () => object.removeWaypoint(waypoint)], remove];
    return [["Inspect", inspect], remove];
}

// `inspect` shows the settings of what is selected.
export function setupBoardMenu(inspect: () => void) {
    board.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const found = findObject(event.target as Element);
        const waiting = waitingNode();
        if (!found && waiting) return chooseNextAt(waiting, event);
        // The menu is for all that is selected, if this is a part of it.
        if (!found || !selection.has(found.object)) deselectAll();
        if (found) setSelected(found.object, true);
        openContextMenu(found ? NAMES[found.object.kind] : "Board", found ? itemsFor(found, inspect) : emptyBoardItems(event), event);
    });
}
