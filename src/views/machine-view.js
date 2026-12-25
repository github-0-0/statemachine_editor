// The settings of the open state machine. The inspector shows them while nothing is selected.
import * as store from "../core/store.js";
import { offeredTo, statesOf, usersOf } from "../core/machines.js";
import { removeMachine } from "../core/project.js";
import { button, element, field, named, select, textInput } from "../ui/controls.js";
import { keyed } from "../ui/redraw.js";
import { buttonRow, withLinked } from "./hardware-view.js";

const namesOf = (entities) => entities.map(({ name }) => name).join(", ");

function rename({ id, kind }, text) {
    const name = text.toUpperCase();
    if (!name) return "A name cannot be empty.";
    if (store.isNameTaken({ id, kind, name })) return `"${name}" already exists.`;
    store.edit(id, () => ({ name }));
}

export function machineFields(machine) {
    const { id, name, defaultStateId } = machine;
    const states = [["", "None"], ...statesOf(id).map((state) => [state.id, state.name])];
    const above = usersOf(id);
    const below = offeredTo(machine).filter((entity) => usersOf(entity.id).includes(machine));
    const remove = named(`Delete state machine ${name}`, button("Delete", "Delete this state machine with its states and triggers", () => removeMachine(id)));
    remove.disabled = store.list("machine").length < 2;
    return [
        element("h3", "State machine"),
        keyed("name", field("Name", textInput(name, (text) => rename(machine, text)))),
        keyed("defaultStateId", field("Default state", select(withLinked(states, defaultStateId, "state"), defaultStateId,
            (stateId) => store.edit(id, () => ({ defaultStateId: stateId || undefined }))))),
        element("p", above.length ? `Its target is chosen by: ${namesOf(above)}` : "On top: no other state machine chooses its target.", "inspector-hint"),
        element("p", below.length ? `Runs: ${namesOf(below)}` : "Runs nothing yet.", "inspector-hint"),
        buttonRow(remove),
        element("p", "Select a state or trigger to see its settings.", "inspector-hint"),
    ];
}
