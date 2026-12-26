// The arrow that waits for its next node: the node where it starts, the line to the pointer and the marked target.
// None of it is part of the project.
import * as boards from "../core/boards.js";
import { drawnNodes } from "./board.js";
import { bottomOf } from "./route.js";
import { clientToBoard, viewport } from "./viewport.js";

const line = document.getElementById("waitingEdge");
let source = null;  // the node where an arrow waits
let target = null;  // the node under the pointer, if it can take the arrow
let pointer = null; // the last event of the pointer, or null if the keyboard was used and it has not moved since

// The menu that opens at the end of the line. add-menu.js puts itself here.
let menu = { isOpen: () => false, close() {} };
export function setMenu(addMenu) {
    menu = addMenu;
}

export const waitingNode = () => source;

export const areStates = (...nodes) => nodes.every(({ kind }) => kind === "state");
export const canConnect = (from, to) => from !== to && !areStates(from, to) && !boards.arrowBetween(from.id, to.id);

export function nodeAt({ clientX, clientY }) {
    const el = document.elementFromPoint(clientX, clientY)?.closest("#board .node");
    return el ? drawnNodes().find((node) => node.el === el) : null;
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
    line.setAttribute("d", `M${bottomOf(source.box)}L${clientToBoard(pointer.clientX, pointer.clientY)}`);
}

// The pointer event is left out if the keyboard was used.
export function waitAt(node, event = null) {
    cancelConnecting();
    source = node;
    pointer = event;
    node.el.classList.add("pulse");
    node.el.setAttribute("aria-pressed", "true");
    drawLine();
}

// Also closes the menu.
export function cancelConnecting() {
    menu.close();
    if (!source) return;
    source.el.classList.remove("pulse");
    source.el.removeAttribute("aria-pressed");
    source = pointer = null;
    setTarget(null);
    line.removeAttribute("d");
}

document.addEventListener("pointermove", (e) => {
    if (!source || menu.isOpen()) return; // the line then stays at the menu
    pointer = e;
    drawLine();
});
// Every click on a node starts an arrow, also one to see its settings. After using those, the next click on a node must
// not finish it.
document.addEventListener("focusin", ({ target }) => {
    if (source && !target.closest(".workspace, .add-menu")) cancelConnecting();
});
// These move the board under a pointer that stays where it is.
viewport.addEventListener("scroll", drawLine);
viewport.addEventListener("boardzoom", drawLine);
new ResizeObserver(drawLine).observe(viewport); // hiding a side panel
