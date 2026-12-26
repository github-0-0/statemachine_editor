// The tree of state machines: each one is under the machines whose states choose its states.
import { machineTree, openMachine, usersOf, type Branch } from "../core/machines.ts";
import { removeMachine, showMachine } from "../core/project.ts";
import * as store from "../core/store.ts";
import { button, element, named } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";

const HOW_TO_LINK = "To put a machine below another, open the upper one, select a state, and choose a state of the lower one for it.";

const isUnlinked = ({ machine, below }: Branch) => !below.length && !usersOf(machine.id).length;

function notesOf(branch: Branch) {
    const { subsystems, isRepeated } = branch;
    return [
        ...(subsystems.length ? [`Runs ${subsystems.map(({ name }) => name).join(", ")}`] : []),
        ...(isRepeated ? ["Machines below it: see above"] : []),
        ...(isUnlinked(branch) ? ["Not linked to another machine"] : []),
    ];
}

function branchItem(branch: Branch, aboveIds: readonly string[]): HTMLElement {
    const { machine: { id, name }, below } = branch;
    const open = button(name, `Open ${name}`, () => showMachine(id, aboveIds));
    if (id === openMachine().id) open.setAttribute("aria-current", "true");
    open.append(...notesOf(branch).map((note) => element("span", note, "machine-note")));
    open.classList.add("tree-open");
    const row = element("div", "", "tree-row");
    row.append(keyed("open", open), keyed("delete",
        named(`Delete state machine ${name}`, button("×", `Delete ${name} with its states and triggers`, () => removeMachine(id)))));
    const item = keyed(id, element("li"));
    item.append(row, ...(below.length ? [listOf(below, [...aboveIds, id])] : []));
    return item;
}

function listOf(branches: readonly Branch[], aboveIds: readonly string[] = []) {
    const list = element("ul");
    list.append(...branches.map((branch) => branchItem(branch, aboveIds)));
    return list;
}

// Nothing while there is only one machine.
export function treeOfMachines() {
    if (store.list("machine").length < 2) return [];
    const branches = machineTree();
    const tree = element("details", "", "machine-tree");
    tree.open = true; // at first. After that, redraw() leaves it as the user wants it.
    tree.append(element("summary", "Machine tree"), listOf(branches));
    if (branches.some(isUnlinked)) tree.append(element("p", HOW_TO_LINK, "inspector-hint"));
    return [tree];
}
