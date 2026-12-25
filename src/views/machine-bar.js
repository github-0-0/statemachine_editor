// Shows which state machine is open, on every tab that shows its states, and opens another one.
import * as store from "../core/store.js";
import { offeredTo, openMachine, usersOf } from "../core/machines.js";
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

// `openSettings` gets the ID of the machine.
function addMachine(openSettings) {
    const { id } = store.add("machine", { name: store.freeName("MACHINE", store.list("machine").map(({ name }) => name)) });
    openSettings(id);
}

function bar(openSettings) {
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
        named("Add a state machine", ignoreHeldKeys(button("+", "Add a state machine", () => addMachine(openSettings)))),
        named("Settings of this state machine", button("⚙", "Settings of this state machine", () => openSettings(openMachine().id))),
    );
    const below = element("div", "", "machine-path");
    const lower = offeredTo(open).filter(({ id, kind }) => kind === "machine" && usersOf(id).includes(open));
    below.append(...lower.map(({ id, name }) => named(`Go down to ${name}`,
        button(`↓ ${name}`, `Go down to ${name}`, () => openFromAbove(id)))));
    return [...(above.length ? [path] : []), row, ...(lower.length ? [below] : [])];
}

export function renderMachineBars(openSettings) {
    for (const area of document.querySelectorAll(".machine-bar")) redraw(area, "", () => bar(openSettings));
}
