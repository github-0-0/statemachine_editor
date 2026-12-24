// The Substates tab: a table of states against subsystems. The inspector shows one of its rows.
import { element, field, select, button, named } from "../ui/controls.js";
import { chooseOne } from "../ui/modal.js";
import { keyed, redraw } from "../ui/redraw.js";
import { missingMark, scrollingName } from "./entity-lists.js";
import { withLinked } from "./hardware-view.js";
import { copiedAssignments } from "../core/references.js";
import * as store from "../core/store.js";

const byId = (id) => document.getElementById(id);

function assign(stateId, subsystemId, substateId) {
    store.edit(stateId, ({ assignments: { [subsystemId]: old = "", ...others } = {} }) =>
        (old === substateId ? {} : { assignments: substateId ? { ...others, [subsystemId]: substateId } : others }));
}

// The dropdown for what one subsystem does in one state.
function substateSelect({ id, assignments = {} }, subsystem) {
    const current = assignments[subsystem.id];
    const options = [["", "Unchanged"], ...(subsystem.substates ?? []).map((substate) => [substate.id, substate.name])];
    return select(withLinked(options, current, "substate"), current, (substateId) => assign(id, subsystem.id, substateId));
}

const deletedSubsystems = ({ assignments = {} }) => Object.keys(assignments).filter((id) => store.get(id)?.kind !== "subsystem");

// For the inspector: a line for each subsystem, and for each deleted one that the state still uses.
export function assignmentFields(state) {
    return [
        ...store.list("subsystem").map((subsystem) => keyed(subsystem.id, field(subsystem.name, substateSelect(state, subsystem)))),
        ...deletedSubsystems(state).map((id) => keyed(id,
            field("⚠ Deleted subsystem", button("Remove", "Remove this assignment", () => assign(state.id, id, ""))))),
    ];
}

function removeDeleted(stateId) {
    store.edit(stateId, (state) => {
        const deleted = deletedSubsystems(state);
        return { assignments: Object.fromEntries(Object.entries(state.assignments ?? {}).filter(([id]) => !deleted.includes(id))) };
    });
}

async function copyFromAnother({ id: stateId, name }, others) {
    const source = store.get(await chooseOne(`Copy to ${name} from`, others.map((other) => [other.id, other.name])));
    if (source) store.edit(stateId, (current) => copiedAssignments(current, source, store.get));
}

function copyButton(state) {
    const others = store.list("state").filter(({ id }) => id !== state.id);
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
    const states = store.list("state");
    const subsystems = store.list("subsystem");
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
    return [table];
}

// Only while the tab is open, because the table can be large.
export function renderAssignments() {
    if (byId("assignView").classList.contains("active")) redraw(byId("assignArea"), "", assignmentTable);
}
