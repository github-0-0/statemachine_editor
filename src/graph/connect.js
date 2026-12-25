// Connecting nodes. An arrow follows a drag from a node's handle, or waits at the node after a click on it.
// The next click on a node then finishes the arrow, and another one waits there, so a path takes one click per node.
import { changed } from "../core/changes.js";
import { clearError, showBanner } from "../ui/banner.js";
import { ignoreHeldKeys } from "../ui/controls.js";
import { graphObjects } from "./board.js";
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

function waitAt(node, event) {
    cancelConnecting();
    source = node;
    pointer = event;
    node.el.classList.add("pulse");
    node.handle.setAttribute("aria-pressed", "true");
    drawLine();
}

export function cancelConnecting() {
    if (!source) return;
    source.el.classList.remove("pulse");
    source.handle.removeAttribute("aria-pressed");
    source = pointer = null;
    setTarget(null);
    line.removeAttribute("d");
}

// Returns the new arrow, or null if there is one already or the nodes do not fit.
function connect(from, to) {
    if (areStates(from, to)) showBanner("Put a trigger between two states.");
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
    } else {
        arrow = connect(source, node);
        if (!areStates(source, node)) waitAt(node, event);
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
            if (end && end !== node) connect(node, end);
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
    if (!source) return;
    pointer = e;
    drawLine();
});
// These move the board under a pointer that stays where it is.
viewport.addEventListener("scroll", drawLine);
viewport.addEventListener("boardzoom", drawLine);
new ResizeObserver(drawLine).observe(viewport); // hiding a side panel
