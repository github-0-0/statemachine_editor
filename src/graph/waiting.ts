// The node where an arrow waits for its other end. It pulses. This is not part of the project.
import * as boards from "../core/boards.ts";

let source = null;

// The menu for what comes next. add-menu.js puts itself here.
let menu = { close() {} };
export function setMenu(addMenu) {
    menu = addMenu;
}

export const waitingNode = () => source;

export const areStates = (...nodes) => nodes.every(({ kind }) => kind === "state");
export const canConnect = (from, to) => from !== to && !areStates(from, to) && !boards.arrowBetween(from.id, to.id);

export function waitAt(node) {
    cancelConnecting();
    source = node;
    node.el.classList.add("pulse");
    node.el.setAttribute("aria-pressed", "true");
}

// Also closes the menu.
export function cancelConnecting() {
    menu.close();
    if (!source) return;
    source.el.classList.remove("pulse");
    source.el.removeAttribute("aria-pressed");
    source = null;
}

// Every click on a node starts an arrow, also one to see its settings. After using those, the next click on a node must
// not finish it.
document.addEventListener("focusin", ({ target }) => {
    if (source && !target.closest(".workspace, .add-menu")) cancelConnecting();
});
