// The Substates tab: a table of the states of the open machine against the subsystems and lower machines. The inspector shows one of its rows.
import { element, field, select, button, checkbox, named } from "../ui/controls.js";
import { chooseOne } from "../ui/modal.js";
import { keyed, redraw } from "../ui/redraw.js";
import { missingMark, scrollingName } from "./entity-lists.js";
import { withLinked } from "./hardware-view.js";
import { copiedAssignments } from "../core/references.js";
import { choicesOf, offeredTo, openMachine, statesOf, usersOf } from "../core/machines.js";
import { openFromAbove } from "./machine-bar.js";
import * as store from "../core/store.js";

const byId = (id) => document.getElementById(id);

function assign(stateId, subsystemId, substateId) {
    store.edit(stateId, ({ assignments: { [subsystemId]: old = "", ...others } = {}, notAwaited }) => {
        if (old === substateId) return {};
        if (substateId) return { assignments: { ...others, [subsystemId]: substateId } };
        return { assignments: others, ...awaiting(notAwaited, subsystemId, true) };
    });
}

// The new list of what a state does not wait for. Nothing is stored if it waits for everything, which is the default.
function awaiting(notAwaited = [], subsystemId, isAwaited) {
    const others = notAwaited.filter((id) => id !== subsystemId);
    const next = isAwaited ? others : [...others, subsystemId];
    return { notAwaited: next.length ? next : undefined };
}

// The dropdown for what one subsystem or lower machine does in one state.
function substateSelect({ id, assignments = {} }, subsystem) {
    const current = assignments[subsystem.id];
    const options = [["", "Unchanged"], ...choicesOf(subsystem).map((substate) => [substate.id, substate.name])];
    return select(withLinked(options, current, subsystem.kind === "machine" ? "state" : "substate"), current, (substateId) => assign(id, subsystem.id, substateId));
}

const deletedSubsystems = ({ assignments = {} }) => Object.keys(assignments).filter((id) => !["subsystem", "machine"].includes(store.get(id)?.kind));

// Says why a subsystem cannot be chosen, or nothing if all can.
function takenNote(machine) {
    const offered = offeredTo(machine);
    const taken = store.list("subsystem").filter((subsystem) => !offered.includes(subsystem))
        .map(({ id, name }) => `${name} is run by ${usersOf(id).map((user) => user.name).join(", ")}.`);
    return taken.length ? [element("p", taken.join(" "), "inspector-hint")] : [];
}

function assignmentField(state, subsystem) {
    const row = field(subsystem.name, substateSelect(state, subsystem));
    if (subsystem.kind === "machine") {
        row.append(named(`Open ${subsystem.name} on the board`, button("Open", "Open this state machine", () => openFromAbove(subsystem.id))));
    }
    return keyed(subsystem.id, row);
}

// Which subsystems must have arrived before the state counts as finished.
function awaitedFields({ id, assignments = {}, notAwaited = [] }, subsystems) {
    const used = subsystems.filter((subsystem) => assignments[subsystem.id]);
    if (!used.length) return [];
    const group = keyed("awaited", element("fieldset", "", "awaited"));
    group.append(element("legend", "Must be finished"), ...used.map((subsystem) => {
        const label = keyed(subsystem.id, element("label"));
        label.append(checkbox(!notAwaited.includes(subsystem.id), (isAwaited) =>
            store.edit(id, (current) => awaiting(current.notAwaited, subsystem.id, isAwaited))), ` ${subsystem.name}`);
        return label;
    }));
    return [group];
}

// For the inspector: a line for each subsystem and lower machine, and for each deleted one that the state still uses.
export function assignmentFields(state) {
    const machine = store.get(state.machineId);
    const subsystems = offeredTo(machine);
    return [
        ...subsystems.map((subsystem) => assignmentField(state, subsystem)),
        ...deletedSubsystems(state).map((id) => keyed(id,
            field("⚠ Deleted subsystem", button("Remove", "Remove this assignment", () => assign(state.id, id, ""))))),
        ...takenNote(machine),
        ...awaitedFields(state, subsystems),
    ];
}

function removeDeleted(stateId) {
    store.edit(stateId, (state) => {
        const deleted = deletedSubsystems(state);
        return { notAwaited: state.notAwaited?.filter((id) => !deleted.includes(id)), assignments: Object.fromEntries(Object.entries(state.assignments ?? {}).filter(([id]) => !deleted.includes(id))) };
    });
}

async function copyFromAnother({ id: stateId, name }, others) {
    const source = store.get(await chooseOne(`Copy to ${name} from`, others.map((other) => [other.id, other.name])));
    if (source) store.edit(stateId, (current) => copiedAssignments(current, source, store.get));
}

function copyButton(state) {
    const others = statesOf(state.machineId).filter(({ id }) => id !== state.id);
    const el = button("Copy from…", "Copy the substates of another state", () => copyFromAnother(state, others));
    el.disabled = !others.length;
    return named(`Copy to ${state.name} from another state`, el);
}

function headerCell(scope, ...content) {
    const cell = element("th");
    cell.scope = scope;
    cell.append(...content);
    return cell;
}

function cellOf(control) {
    const cell = element("td");
    cell.append(control);
    return cell;
}

function stateRow(state, subsystems) {
    const title = element("div", "", "assign-state");
    title.append(scrollingName(state.name), ...missingMark(state));
    if (deletedSubsystems(state).length) {
        title.append(named(`Remove the deleted subsystem from ${state.name}`,
            button("×", "Remove the deleted subsystem", () => removeDeleted(state.id))));
    }
    const row = element("tr");
    row.append(headerCell("row", title), cellOf(copyButton(state)), ...subsystems.map((subsystem) => {
        const control = named(`${subsystem.name} in ${state.name}`, substateSelect(state, subsystem));
        control.classList.toggle("is-unchanged", !control.value);
        return keyed(subsystem.id, cellOf(control));
    }));
    return keyed(state.id, row);
}

function assignmentTable() {
    const machine = openMachine();
    const states = statesOf(machine.id);
    const subsystems = offeredTo(machine);
    const missing = [
        ...(states.length ? [] : ["Add a state in FSM Editor first."]),
        ...(subsystems.length ? [] : ["Add a subsystem and its substates in Hardware & Subsystems first."]),
    ];
    if (missing.length) return missing.map((text) => element("p", text, "inspector-hint"));

    const titles = element("tr");
    titles.append(headerCell("col", "State"), headerCell("col", "Copy"),
        ...subsystems.map(({ id, name }) => keyed(id, headerCell("col", name))));
    const table = element("table", "", "assign-table");
    table.setAttribute("aria-labelledby", "assignTitle");
    const [head, body] = [element("thead"), element("tbody")];
    head.append(titles);
    body.append(...states.map((state) => stateRow(state, subsystems)));
    table.append(head, body);
    return [table, ...takenNote(machine)];
}

// Only while the tab is open, because the table can be large.
export function renderAssignments() {
    if (byId("assignView").classList.contains("active")) redraw(byId("assignArea"), "", assignmentTable);
}
