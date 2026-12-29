// The Substates tab: a table of the states of the open machine against the subsystems and lower machines. The inspector shows one of its rows.
import { byId } from "../ui/by-id.ts";
import { addOnEnter, element, emptyField, field, select, button, checkbox, ignoreHeldKeys, named, type SelectOption } from "../ui/controls.ts";
import { chooseOne } from "../ui/modal.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { missingMark, scrollingName } from "./entity-lists.ts";
import { goToNewSubstate } from "./go-to.ts";
import { withLinked } from "./param-fields.ts";
import { followState, movingSubsystems, previewPanel, previewedState } from "./preview-view.ts";
import { addNamed } from "../core/new-items.ts";
import { copiedAssignments } from "../core/references.ts";
import { choicesOf, offeredTo, openMachine, statesOf, usersOf } from "../core/machines.ts";
import { showMachine } from "../core/project.ts";
import * as store from "../core/store.ts";
import type { Machine, State, Subsystem } from "../core/types.ts";
import { addNode } from "../graph/edit-board.ts";
import { selectAdded } from "../graph/selection.ts";
import { frameBoard } from "../graph/viewport.ts";
import { clearError, showRefusal } from "../ui/banner.ts";

function assign(stateId: string, subsystemId: string, substateId: string) {
    store.edit(stateId, ({ assignments = {}, notAwaited }: State) => {
        const { [subsystemId]: old = "", ...others } = assignments;
        if (old === substateId) return {};
        if (substateId) return { assignments: { ...others, [subsystemId]: substateId } };
        return { assignments: others, ...awaiting(notAwaited, subsystemId, true) };
    });
}

// The new list of what a state does not wait for. Nothing is stored if it waits for everything, which is the default.
function awaiting(notAwaited: readonly string[] = [], subsystemId: string, isAwaited: boolean) {
    const others = notAwaited.filter((id) => id !== subsystemId);
    const next = isAwaited ? others : [...others, subsystemId];
    return { notAwaited: next.length ? next : undefined };
}

// The dropdown for what one subsystem or lower machine does in one state.
function substateSelect({ id, assignments = {} }: State, subsystem: Subsystem | Machine) {
    const current = assignments[subsystem.id];
    const options: SelectOption[] = [["", "Unchanged"], ...choicesOf(subsystem).map((substate) => [substate.id, substate.name] as const)];
    return select(withLinked(options, current, subsystem.kind === "machine" ? "state" : "substate"), current, (substateId) => assign(id, subsystem.id, substateId));
}

const deletedSubsystems = ({ assignments = {} }: State) =>
    Object.keys(assignments).filter((id) => !store.getAs("subsystem", id) && !store.getAs("machine", id));

// Says why a subsystem cannot be chosen, or nothing if all can.
function takenNote(machine: Machine) {
    const offered = offeredTo(machine);
    const taken = store.list("subsystem").filter((subsystem) => !offered.includes(subsystem))
        .map(({ id, name }) => `${name} is run by ${usersOf(id).map((user) => user.name).join(", ")}.`);
    return taken.length ? [element("p", taken.join(" "), "inspector-hint")] : [];
}

function assignmentField(state: State, subsystem: Subsystem | Machine) {
    const row = field(subsystem.name, substateSelect(state, subsystem));
    if (subsystem.kind === "machine") {
        row.append(named(`Open ${subsystem.name} on the board`, button("Open", "Open this state machine", () => showMachine(subsystem.id))));
    }
    return keyed(subsystem.id, row);
}

// Which subsystems must have arrived before the state counts as finished.
function awaitedFields({ id, assignments = {}, notAwaited = [] }: State, subsystems: readonly (Subsystem | Machine)[]) {
    const used = subsystems.filter((subsystem) => assignments[subsystem.id]);
    if (!used.length) return [];
    const group = keyed("awaited", element("fieldset", "", "awaited"));
    group.append(element("legend", "Must be finished"), element("p", "The robot leaves this state only when these are finished.", "inspector-hint"), ...used.map((subsystem) => {
        const label = keyed(subsystem.id, element("label"));
        label.append(checkbox(!notAwaited.includes(subsystem.id), (isAwaited) =>
            store.edit(id, (current: State) => awaiting(current.notAwaited, subsystem.id, isAwaited))), ` ${subsystem.name}`);
        return label;
    }));
    return [group];
}

// For the inspector: a line for each subsystem and lower machine, and for each deleted one that the state still uses.
export function assignmentFields(state: State) {
    const machine = store.getAs("machine", state.machineId)!;
    const subsystems = offeredTo(machine);
    return [
        ...subsystems.map((subsystem) => assignmentField(state, subsystem)),
        ...deletedSubsystems(state).map((id) => keyed(id,
            field("⚠ Deleted subsystem", button("Remove", "Remove this assignment", () => assign(state.id, id, ""))))),
        ...takenNote(machine),
        ...awaitedFields(state, subsystems),
    ];
}

function removeDeleted(stateId: string) {
    store.edit(stateId, (state: State) => {
        const deleted = deletedSubsystems(state);
        return { notAwaited: state.notAwaited?.filter((id) => !deleted.includes(id)), assignments: Object.fromEntries(Object.entries(state.assignments ?? {}).filter(([id]) => !deleted.includes(id))) };
    });
}

async function copyFromAnother({ id: stateId, name }: State, others: readonly State[]) {
    const source = store.getAs("state", await chooseOne(`Copy to ${name} from`, others.map((other) => [other.id, other.name])));
    if (source) store.edit(stateId, (current: State) => copiedAssignments(current, source, store.get));
}

function copyButton(state: State) {
    const others = statesOf(state.machineId).filter(({ id }) => id !== state.id);
    const el = button("Copy from…", "Copy the substates of another state", () => copyFromAnother(state, others));
    el.disabled = !others.length;
    return named(`Copy to ${state.name} from another state`, el);
}

function headerCell(scope: "row" | "col", ...content: (HTMLElement | string)[]) {
    const cell = element("th");
    cell.scope = scope;
    cell.append(...content);
    return cell;
}

// The states of a lower machine are added on its own board.
function subsystemTitle({ id, kind, name }: Subsystem | Machine) {
    if (kind === "machine") return headerCell("col", name);
    const title = element("div", "", "assign-title");
    const add = button("+", "Add a substate on the Subsystems tab", () => goToNewSubstate(id));
    title.append(element("span", name), named(`Add a substate to ${name}`, ignoreHeldKeys(add)));
    return headerCell("col", title);
}

function cellOf(control: HTMLElement) {
    const cell = element("td");
    cell.append(control);
    return cell;
}

function stateRow(state: State, subsystems: readonly (Subsystem | Machine)[]) {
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
    row.classList.toggle("previewed", previewedState() === state);
    followState(row, state);
    return keyed(state.id, row);
}

// The last row, with a field for the name of a new state. It also puts the state on the board.
function stateAdder() {
    const input = named("New state name", element("input"));
    input.type = "text";
    input.placeholder = "New state";
    const add = button("+", "Add a state", () => {
        const { entity, reason } = addNamed("state", input.value);
        if (!entity) return showRefusal(reason);
        selectAdded(addNode(entity));
        frameBoard(); // when it is next visible
        emptyField(input);
        clearError();
    });
    addOnEnter(named("Add state", add), input);
    const form = element("div", "", "assign-title");
    form.dataset.keep = ""; // a name that is being typed stays
    form.append(input, add);
    const row = element("tr");
    row.append(headerCell("row", form));
    return row;
}

function assignmentTable() {
    const machine = openMachine();
    const states = statesOf(machine.id);
    const subsystems = offeredTo(machine);
    if (!subsystems.length) return [element("p", "Add a subsystem and its substates on the Subsystems tab first.", "inspector-hint")];

    const titles = element("tr");
    titles.append(headerCell("col", "State"), headerCell("col", "Copy"),
        ...subsystems.map((subsystem) => keyed(subsystem.id, subsystemTitle(subsystem))));
    const table = element("table", "", "assign-table");
    table.setAttribute("aria-labelledby", "assignTitle");
    const [head, body, foot] = [element("thead"), element("tbody"), element("tfoot")];
    head.append(titles);
    body.append(...states.map((state) => stateRow(state, subsystems)));
    foot.append(stateAdder());
    table.append(head, body, foot);
    return [table, ...takenNote(machine)];
}

function statePreview() {
    if (!offeredTo(openMachine()).length || !movingSubsystems().length) return [];
    const title = element("h2", "", "hw-section-title preview-title");
    title.dataset.keep = ""; // refreshPreview() fills it
    return [title, previewPanel()];
}

// Only while the tab is open, because the table can be large.
export function renderAssignments() {
    if (!byId("assignView").classList.contains("active")) return;
    redraw(byId("assignArea"), "", assignmentTable);
    redraw(byId("assignPreview"), "", statePreview);
}
