// Shows which state machine is open, on every tab that shows its states, and opens another one.
import * as store from "../core/store.js";
import { openMachine } from "../core/machines.js";
import { showMachine } from "../core/project.js";
import { button, element, ignoreHeldKeys, named, select } from "../ui/controls.js";
import { redraw } from "../ui/redraw.js";

let above = []; // the IDs of the machines that led to the open one, from the top down

export function openFromList(id) {
    if (id === openMachine().id) return;
    above = [];
    showMachine(id);
}

export function openFromAbove(id) {
    above = [...above, openMachine().id];
    showMachine(id);
}

function addMachine() {
    const { id } = store.add("machine", { name: store.freeName("MACHINE", store.list("machine").map(({ name }) => name)) });
    openFromList(id);
}

function bar() {
    const open = openMachine();
    const machines = above.map((id) => store.get(id));
    if (machines.includes(undefined) || machines.includes(open)) above = []; // by an undo or a delete
    const path = element("div", "", "machine-path");
    path.append(...above.map((id, level) => {
        const { name } = store.get(id);
        return named(`Back to ${name}`, button(`${name} ›`, `Back to ${name}`, () => {
            above = above.slice(0, level);
            showMachine(id);
        }));
    }));
    const row = element("div", "", "machine-row");
    row.append(
        named("State machine", select(store.list("machine").map(({ id, name }) => [id, name]), open.id, openFromList)),
        named("Add a state machine", ignoreHeldKeys(button("+", "Add a state machine", addMachine))),
    );
    return above.length ? [path, row] : [row];
}

export function renderMachineBars() {
    for (const area of document.querySelectorAll(".machine-bar")) redraw(area, "", bar);
}
