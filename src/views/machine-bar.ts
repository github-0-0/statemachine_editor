// Shows which state machine is open, on every tab that shows its states, and opens another one.
import * as store from "../core/store.ts";
import { openMachine, whyNotAbove } from "../core/machines.ts";
import { addMachine, showMachine, type Place } from "../core/project.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { openContextMenu } from "../ui/context-menu.ts";
import { button, element, ignoreHeldKeys, named, select } from "../ui/controls.ts";
import { redraw } from "../ui/redraw.ts";
import { renderMachinePath } from "./machine-path.ts";
import { treeOfMachines } from "./machine-tree.ts";
import { duplicateAndOpen } from "./machine-view.ts";

type OpenSettings = (machineId: string) => void;

function addAndOpen(openSettings: OpenSettings, place?: Place) {
    clearError();
    openSettings(addMachine(store.freeName("MACHINE", store.list("machine").map(({ name }) => name)), place).id);
}

// Asks where the new machine goes: above or below the open one, or on its own. Or it is a copy of the open one.
function openAddMenu(openSettings: OpenSettings, opener: HTMLElement) {
    const machine = openMachine();
    const { id: machineId, name } = machine;
    const refusal = whyNotAbove(machine);
    const { left, bottom } = opener.getBoundingClientRect();
    openContextMenu("Add a state machine", [
        [`Above ${name}`, () => (refusal ? showBanner(refusal) : addAndOpen(openSettings, { side: "above", machineId }))],
        [`Below ${name}`, () => addAndOpen(openSettings, { side: "below", machineId })],
        ["Not linked", () => addAndOpen(openSettings)],
        [`Duplicate ${name}`, () => openSettings(duplicateAndOpen(machineId).id)],
    ], { clientX: left, clientY: bottom });
}

function bar(openSettings: OpenSettings) {
    const row = element("div", "", "machine-row");
    row.append(
        named("State machine", select(store.list("machine").map(({ id, name }) => [id, name]), openMachine().id, (id) => showMachine(id))),
        named("Add a state machine", ignoreHeldKeys(button("+", "Add a state machine", ({ currentTarget }) => openAddMenu(openSettings, currentTarget)))),
        named("Settings of this state machine", button("⚙", "Settings of this state machine", () => openSettings(openMachine().id))),
    );
    return [row, ...treeOfMachines()];
}

export function renderMachineBars(openSettings: OpenSettings) {
    renderMachinePath();
    for (const area of document.querySelectorAll<HTMLElement>(".machine-bar")) redraw(area, "", () => bar(openSettings));
}
