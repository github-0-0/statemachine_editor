// Connecting nodes. An arrow follows a drag from a node's handle, or waits at the node after a click on it.
// The next click on a node then finishes the arrow, and another one waits there, so a path takes one click per node.
// On the empty board, or between two states, a menu offers what can come next.
import { changed } from "../core/changes.js";
import { clearError } from "../ui/banner.js";
import { ignoreHeldKeys } from "../ui/controls.js";
import { besidePointer, closeAddMenu, isAddMenuOpen, openAddMenu } from "./add-menu.js";
import { board, graphObjects, svg } from "./board.js";
import { viewport, clientToBoard } from "./viewport.js";
import { isAdditiveEvent } from "./selection.js";
import { makeDraggable } from "./drag.js";
import { Arrow } from "./arrow.js";

const line = document.getElementById("waitingEdge");
let source = null;  // the node where an arrow waits
let target = null;  // the node under the pointer, if it can take the arrow
let pointer = null; // the last event of the pointer, or null if the keyboard was used and it has not moved since

// For the last press and the one before it: the node that was clicked and the arrow this made, or null if the
// press was no plain click on a node, such as a drag.
let lastClick = null;
let clickBefore = null;
document.addEventListener("pointerdown", () => {
    clickBefore = lastClick;
    lastClick = null;
}, true);

export const waitingNode = () => source;

const areStates = (...nodes) => nodes.every(({ data }) => data.type === "state");
const canConnect = (from, to) => from !== to && !areStates(from, to) && !Arrow.between(from.id, to.id);

function nodeAt({ clientX, clientY }) {
    const el = document.elementFromPoint(clientX, clientY)?.closest("#board .node");
    return el ? [...graphObjects.values()].find((object) => object.el === el) : null;
}

function setTarget(node) {
    if (node === target) return;
    target?.el.classList.remove("connect-target");
    target = node;
    target?.el.classList.add("connect-target");
}

function drawLine() {
    if (!source || !pointer) return;
    const under = nodeAt(pointer);
    setTarget(under && canConnect(source, under) ? under : null);
    line.setAttribute("d", `M${Arrow.getBottom(source)}L${clientToBoard(pointer.clientX, pointer.clientY)}`);
}

const isOnEmptyBoard = ({ clientX, clientY }) => {
    const el = document.elementFromPoint(clientX, clientY);
    return el === board || svg.contains(el);
};

// The pointer event is left out if the keyboard was used.
export function waitAt(node, event = null) {
    cancelConnecting();
    source = node;
    pointer = event;
    node.el.classList.add("pulse");
    node.handle.setAttribute("aria-pressed", "true");
    drawLine();
}

export function cancelConnecting() {
    closeAddMenu();
    if (!source) return;
    source.el.classList.remove("pulse");
    source.handle.removeAttribute("aria-pressed");
    source = pointer = null;
    setTarget(null);
    line.removeAttribute("d");
}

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
    const [x, y] = Arrow.getBottom(from);
    const { right, top } = from.el.getBoundingClientRect();
    openAddMenu({ from, point: [x, y + NEXT_GAP], corner: [right, top] });
}

// Returns the new arrow, or null if there is one already or the nodes do not fit.
function connect(from, to) {
    if (!canConnect(from, to)) return null;
    const arrow = new Arrow(from.id, [], to.id);
    changed({ edit: arrow });
    clearError();
    return arrow;
}

// Starts an arrow at a node, or finishes the waiting one there and returns it. The keyboard has no event.
function startOrFinish(node, event = null) {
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
    lastClick = { node, arrow: source && startOrFinish(node, event) };
}

// The browser also reports a double-click when one of the presses moved the node or had a modifier.
export const isDoubleClick = (node) => lastClick?.node === node && clickBefore?.node === node;

// The first click of a double-click can finish an arrow. This takes that back, so the double-click is the only edit.
export function takeBackClicks() {
    cancelConnecting();
    const { arrow } = clickBefore;
    if (!arrow || graphObjects.get(arrow.id) !== arrow) return;
    arrow.remove();
    changed({ replaces: arrow });
}

export function setupHandle(node) {
    makeDraggable(node.handle, {
        accepts: (e) => !isAdditiveEvent(e), // that click is for the node
        onMove(dx, dy, e) {
            if (source !== node) waitAt(node, e);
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

document.addEventListener("pointermove", (e) => {
    if (!source || isAddMenuOpen()) return; // the line then stays at the menu
    pointer = e;
    drawLine();
});
// These move the board under a pointer that stays where it is.
viewport.addEventListener("scroll", drawLine);
viewport.addEventListener("boardzoom", drawLine);
new ResizeObserver(drawLine).observe(viewport); // hiding a side panel
