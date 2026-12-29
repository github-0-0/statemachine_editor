// Connecting nodes. After a click on a node, an arrow waits there. The next click on another node finishes it.
// On the empty board, or between two states, a menu offers what can come next. Every arrow out of a state waits until
// the state is finished, and an arrow straight to another state waits for nothing else.
import type { Box } from "../core/types.ts";
import { clearError } from "../ui/banner.ts";
import { besidePointer, openAddMenu } from "./add-menu.ts";
import { countClick } from "./double-click.ts";
import { addArrow } from "./edit-board.ts";
import type { Node } from "./node.ts";
import { bottomOf } from "./route.ts";
import { clientToBoard } from "./viewport.ts";
import { areStates, canConnect, cancelConnecting, waitAt, waitingNode } from "./waiting.ts";

const boxMiddle = ({ left, top, width, height }: Box) => [left + width / 2, top + height / 2];

// Opens the menu for what leads from one state to another: a trigger, or that the first one is finished.
function chooseBetween(from: Node, to: Node, event: MouseEvent | null) {
    waitAt(from);
    const [a, b] = [boxMiddle(from.box), boxMiddle(to.box)];
    const { right, bottom } = to.el.getBoundingClientRect();
    const halfHeight = from.box.height / 2;
    openAddMenu({ from, to, point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - halfHeight], corner: event ? besidePointer(event) : [right, bottom] });
}

// Opens the menu for what comes after a node, at the pointer.
export function chooseNextAt(from: Node, event: MouseEvent) {
    waitAt(from);
    openAddMenu({ from, point: clientToBoard(event.clientX, event.clientY), corner: besidePointer(event) });
}

const NEXT_GAP = 40; // px between a node and the next one below it

// The same without a pointer. The new node goes below the other one.
export function chooseNextBelow(from: Node) {
    waitAt(from);
    const [x, y] = bottomOf(from.box);
    const { right, top } = from.el.getBoundingClientRect();
    openAddMenu({ from, point: [x, y + NEXT_GAP], corner: [right, top] });
}

// Starts an arrow at a node, or finishes the waiting one there. The keyboard has no event.
function startOrFinish(node: Node, event: MouseEvent | null = null) {
    const source = waitingNode();
    if (!source) return waitAt(node);
    if (source !== node && areStates(source, node)) return chooseBetween(source, node, event);
    cancelConnecting();
    if (!canConnect(source, node)) return;
    addArrow(source, node);
    clearError();
}

// A click without a modifier. Two quick clicks can finish an arrow at a node and start the next one there. That must not
// count as a double-click.
export function clickNode(node: Node, event: MouseEvent) {
    const isEnd = ![null, node].includes(waitingNode());
    startOrFinish(node, event);
    if (!isEnd) countClick(node);
}

// Enter and Space do what a click does.
export function setupKeys(node: Node) {
    node.el.addEventListener("keydown", (event) => {
        if (event.target !== node.el || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        if (!event.repeat) startOrFinish(node);
    });
}
