// Connecting nodes. An arrow follows a drag from a node's handle, or waits at the node after a click on it.
// The next click on a node then finishes the arrow, and another one waits there, so a path takes one click per node.
// On the empty board, or between two states, a menu offers what can come next.
import * as boards from "../core/boards.js";
import { changed } from "../core/changes.js";
import { clearError } from "../ui/banner.js";
import { ignoreHeldKeys } from "../ui/controls.js";
import { besidePointer, openAddMenu } from "./add-menu.js";
import { board, svg } from "./board.js";
import { makeDraggable } from "./drag.js";
import { addArrow } from "./edit-board.js";
import { bottomOf } from "./route.js";
import { isAdditiveEvent } from "./selection.js";
import { clientToBoard } from "./viewport.js";
import { areStates, canConnect, cancelConnecting, nodeAt, waitAt, waitingNode } from "./waiting.js";

// For the last press and the one before it: the node that was clicked and the arrow this made, or null if the
// press was no plain click on a node, such as a drag.
let lastClick = null;
let clickBefore = null;
document.addEventListener("pointerdown", () => {
    clickBefore = lastClick;
    lastClick = null;
}, true);

const isOnEmptyBoard = ({ clientX, clientY }) => {
    const el = document.elementFromPoint(clientX, clientY);
    return el === board || svg.contains(el);
};

const boxMiddle = ({ left, top, width, height }) => [left + width / 2, top + height / 2];

// Opens the menu for a trigger between two states.
function chooseBetween(from, to, event) {
    waitAt(from, event);
    const [a, b] = [boxMiddle(from.box), boxMiddle(to.box)];
    const { right, bottom } = to.el.getBoundingClientRect();
    const halfHeight = from.box.height / 2;
    openAddMenu({ from, to, point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - halfHeight], corner: event ? besidePointer(event) : [right, bottom] });
}

// Opens the menu for what comes after a node, at the pointer.
export function chooseNextAt(from, event) {
    waitAt(from, event);
    openAddMenu({ from, point: clientToBoard(event.clientX, event.clientY), corner: besidePointer(event) });
}

const NEXT_GAP = 40; // px between a node and the next one below it

// The same without a pointer. The new node goes below the other one.
export function chooseNextBelow(from) {
    waitAt(from);
    const [x, y] = bottomOf(from.box);
    const { right, top } = from.el.getBoundingClientRect();
    openAddMenu({ from, point: [x, y + NEXT_GAP], corner: [right, top] });
}

// Returns the new arrow, or null if there is one already or the nodes do not fit.
function connect(from, to) {
    if (!canConnect(from, to)) return null;
    const arrow = addArrow(from, to);
    changed({ edit: arrow });
    clearError();
    return arrow;
}

// Starts an arrow at a node, or finishes the waiting one there and returns it. The keyboard has no event.
function startOrFinish(node, event = null) {
    const source = waitingNode();
    let arrow = null;
    if (source === node) {
        cancelConnecting();
    } else if (!source) {
        waitAt(node, event);
    } else if (areStates(source, node)) {
        chooseBetween(source, node, event);
    } else {
        arrow = connect(source, node);
        waitAt(node, event);
    }
    return arrow;
}

// A click on the node itself, without a modifier. It only finishes arrows.
export function clickNode(node, event) {
    lastClick = { node, arrow: waitingNode() && startOrFinish(node, event) };
}

// The browser also reports a double-click when one of the presses moved the node or had a modifier.
export const isDoubleClick = (node) => lastClick?.node === node && clickBefore?.node === node;

// The first click of a double-click can finish an arrow. This takes that back, so the double-click is the only edit.
export function takeBackClicks() {
    cancelConnecting();
    const { arrow } = clickBefore;
    if (!arrow || boards.get(arrow.id) !== arrow) return; // it was changed since
    boards.remove(arrow.id);
    changed({ replaces: arrow });
}

export function setupHandle(node) {
    makeDraggable(node.handle, {
        accepts: (e) => !isAdditiveEvent(e), // that click is for the node
        onMove(dx, dy, e) {
            if (waitingNode() !== node) waitAt(node, e);
        },
        onEnd(wasMoved, release) {
            if (!wasMoved) return;
            cancelConnecting();
            const end = release && nodeAt(release);
            if (end === node || !release) return;
            if (!end) {
                if (isOnEmptyBoard(release)) chooseNextAt(node, release);
            } else if (areStates(node, end)) chooseBetween(node, end, release);
            else connect(node, end);
        },
        onClick: (e) => startOrFinish(node, e),
        onCancel: cancelConnecting,
    });
    // Enter, Space and screen readers click without a pointer.
    node.handle.addEventListener("click", (e) => {
        if (!e.detail && !e.pointerType) startOrFinish(node);
    });
    ignoreHeldKeys(node.handle); // they would start and cancel the arrow in turn
    node.handle.addEventListener("dblclick", (e) => e.stopPropagation());
}
