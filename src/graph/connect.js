// Connecting nodes. After a click on a node, an arrow waits there. The next click on another node finishes it.
// On the empty board, or between two states, a menu offers what can come next.
import { clearError } from "../ui/banner.js";
import { besidePointer, openAddMenu } from "./add-menu.js";
import { addArrow } from "./edit-board.js";
import { bottomOf } from "./route.js";
import { clientToBoard } from "./viewport.js";
import { areStates, canConnect, cancelConnecting, waitAt, waitingNode } from "./waiting.js";

// For the last press and the one before it: the node that was clicked, or null if the press was no plain click on a
// node, such as a drag, or if it finished an arrow.
let lastClick = null;
let clickBefore = null;
document.addEventListener("pointerdown", () => {
    clickBefore = lastClick;
    lastClick = null;
}, true);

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

// Starts an arrow at a node, or finishes the waiting one there. The keyboard has no event.
function startOrFinish(node, event = null) {
    const source = waitingNode();
    if (!source) return waitAt(node, event);
    if (source !== node && areStates(source, node)) return chooseBetween(source, node, event);
    cancelConnecting();
    if (!canConnect(source, node)) return;
    addArrow(source, node);
    clearError();
}

// A click without a modifier
export function clickNode(node, event) {
    const isEnd = ![null, node].includes(waitingNode());
    startOrFinish(node, event);
    lastClick = isEnd ? null : node;
}

// Two quick clicks can also finish an arrow at a node and start the next one there. The browser reports a double-click
// for them too, and when one of the presses moved the node or had a modifier.
export const isDoubleClick = (node) => lastClick === node && clickBefore === node;

// Enter and Space do what a click does.
export function setupKeys(node) {
    node.el.addEventListener("keydown", (event) => {
        if (event.target !== node.el || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        if (!event.repeat) startOrFinish(node);
    });
}
