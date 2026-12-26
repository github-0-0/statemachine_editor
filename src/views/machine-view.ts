// The settings of the open state machine. The inspector shows them while nothing is selected.
import * as store from "../core/store.ts";
import { offeredTo, usersOf } from "../core/machines.ts";
import { removeMachine } from "../core/project.ts";
import type { Entity, Machine } from "../core/types.ts";
import { buttonRow, button, element, field, named, textInput } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";

const namesOf = (entities: readonly Entity[]) => entities.map(({ name }) => name).join(", ");

export function machineFields(machine: Machine) {
    const { id, name } = machine;
    const above = usersOf(id);
    const below = offeredTo(machine).filter((entity) => usersOf(entity.id).includes(machine));
    const remove = named(`Delete state machine ${name}`, button("Delete", "Delete this state machine with its states and triggers", () => removeMachine(id)));
    remove.disabled = store.list("machine").length < 2;
    return [
        element("h3", "State machine"),
        keyed("name", field("Name", textInput(name, (text) => store.rename(id, text)))),
        element("p", above.length ? `Its target is chosen by: ${namesOf(above)}` : "On top: no other state machine chooses its target.", "inspector-hint"),
        element("p", below.length ? `Runs: ${namesOf(below)}` : "Runs nothing yet.", "inspector-hint"),
        buttonRow(remove),
        element("p", "Select a state or trigger to see its settings.", "inspector-hint"),
    ];
}
