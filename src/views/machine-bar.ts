// Shows which state machine is open, on every tab that shows its states, and opens another one.
import * as store from "../core/store.ts";
import { openMachine } from "../core/machines.ts";
import { addMachine, showMachine } from "../core/project.ts";
import { button, element, ignoreHeldKeys, named, select } from "../ui/controls.ts";
import { redraw } from "../ui/redraw.ts";
import { renderMachinePath } from "./machine-path.ts";
import { treeOfMachines } from "./machine-tree.ts";

type OpenSettings = (machineId: string) => void;

function addAndOpen(openSettings: OpenSettings) {
    openSettings(addMachine(store.freeName("MACHINE", store.list("machine").map(({ name }) => name))).id);
}

function bar(openSettings: OpenSettings) {
    const row = element("div", "", "machine-row");
    row.append(
        named("State machine", select(store.list("machine").map(({ id, name }) => [id, name]), openMachine().id, (id) => showMachine(id))),
        named("Add a state machine", ignoreHeldKeys(button("+", "Add a state machine", () => addAndOpen(openSettings)))),
        named("Settings of this state machine", button("⚙", "Settings of this state machine", () => openSettings(openMachine().id))),
    );
    return [row, ...treeOfMachines()];
}

export function renderMachineBars(openSettings: OpenSettings) {
    renderMachinePath();
    for (const area of document.querySelectorAll<HTMLElement>(".machine-bar")) redraw(area, "", () => bar(openSettings));
}
