// The settings of the open state machine. The inspector shows them while nothing is selected.
import * as store from "../core/store.ts";
import { offeredTo, usersOf, whyNotShared } from "../core/machines.ts";
import { duplicateMachine, removeMachine, showMachine } from "../core/project.ts";
import type { Entity, Machine } from "../core/types.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { buttonRow, button, element, field, ignoreHeldKeys, named, textInput } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";

const namesOf = (entities: readonly Entity[]) => entities.map(({ name }) => name).join(", ");

export function duplicateAndOpen(id: string) {
    clearError();
    const copy = duplicateMachine(id);
    const conflict = whyNotShared(copy);
    if (conflict) showBanner(conflict);
    showMachine(copy.id);
    return copy;
}

export function machineFields(machine: Machine) {
    const { id, name } = machine;
    const above = usersOf(id);
    const below = offeredTo(machine).filter((entity) => usersOf(entity.id).includes(machine));
    const duplicate = named(`Duplicate state machine ${name}`, ignoreHeldKeys(
        button("Duplicate", "Add a copy of this state machine with its states and triggers", () => { duplicateAndOpen(id); })));
    const remove = named(`Delete state machine ${name}`, button("Delete", "Delete this state machine with its states and triggers", () => removeMachine(id)));
    remove.disabled = store.list("machine").length < 2;
    return [
        element("h3", "State machine"),
        keyed("name", field("Name", textInput(name, (text) => store.rename(id, text)))),
        element("p", above.length ? `Its target is chosen by: ${namesOf(above)}` : "On top: no other state machine chooses its target.", "inspector-hint"),
        element("p", below.length ? `Runs: ${namesOf(below)}` : "Runs nothing yet.", "inspector-hint"),
        buttonRow(duplicate, remove),
        element("p", "Select a state or trigger to see its settings.", "inspector-hint"),
    ];
}
