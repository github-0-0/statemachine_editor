// The tree of state machines: each one is under the machine whose states choose its states. One that several others
// share is there once, with a line from each of them.
import { isUnlinked, machineTree, openMachine, usersOf, type Branch, type SharedMachine } from "../core/machines.ts";
import { removeMachine, showMachine } from "../core/project.ts";
import * as store from "../core/store.ts";
import { button, element, named } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";

const HOW_TO_LINK = "To put a machine below another, open the upper one, select a state, and choose a state of the lower one for it.";

function notesOf({ machine, subsystems, isRepeated }: Branch) {
    return [
        ...(subsystems.length ? [`Runs ${subsystems.map(({ name }) => name).join(", ")}`] : []),
        ...(isRepeated ? ["Contains itself: see above"] : []),
        ...(isUnlinked(machine) ? ["Not linked to another machine"] : []),
    ];
}

function branchItem(branch: Branch, aboveIds: readonly string[] = []): HTMLElement {
    const { machine: { id, name }, below } = branch;
    const users = usersOf(id);
    const open = button(name, `Open ${name}`, () => showMachine(id, aboveIds));
    if (id === openMachine().id) open.setAttribute("aria-current", "true");
    if (users.length) open.setAttribute("aria-description", `Below ${users.map((user) => user.name).join(", ")}`);
    open.append(...notesOf(branch).map((note) => element("span", note, "machine-note")));
    open.classList.add("tree-open");
    const row = element("div", "", "tree-row");
    row.append(keyed("open", open), keyed("delete",
        named(`Delete state machine ${name}`, button("×", `Delete ${name} with its states and triggers`, () => removeMachine(id)))));
    const item = keyed(id, element("li"));
    item.append(row);
    if (below.length) {
        const list = element("ul");
        list.append(...below.map((lower) => branchItem(lower, [...aboveIds, id])));
        item.append(list);
    }
    return item;
}

// The part of the line to a shared machine that is beside one item at the root. Each shared machine has its own lane,
// so that lines never run into each other. Nothing if the line does not pass this item.
function linePart({ machine, userIds }: SharedMachine, lane: number, rootIds: readonly string[], at: number) {
    const ends = [machine.id, ...userIds].map((id) => rootIds.indexOf(id));
    const [first, last] = [Math.min(...ends), Math.max(...ends)];
    if (first === last || at < first || at > last) return [];
    const line = keyed(`line ${machine.id}`, element("span", "", "tree-line"));
    line.style.setProperty("--lane", String(lane));
    line.classList.toggle("is-first", at === first);
    line.classList.toggle("is-last", at === last);
    line.classList.toggle("is-linked", ends.includes(at));
    line.classList.toggle("is-target", rootIds[at] === machine.id);
    return [line];
}

function rootList() {
    const { roots, shared } = machineTree();
    const rootIds = roots.map(({ machine }) => machine.id);
    const list = element("ul", "", "tree-roots");
    list.style.setProperty("--lanes", String(shared.length));
    list.append(...roots.map((branch, at) => {
        const item = branchItem(branch);
        item.classList.toggle("is-shared", shared.some(({ machine }) => machine === branch.machine));
        item.append(...shared.flatMap((machine, lane) => linePart(machine, lane, rootIds, at)));
        return item;
    }));
    return list;
}

// Nothing while there is only one machine.
export function treeOfMachines() {
    const machines = store.list("machine");
    if (machines.length < 2) return [];
    const tree = element("details", "", "machine-tree");
    tree.open = true; // at first. After that, redraw() leaves it as the user wants it.
    tree.append(element("summary", "Machine tree"), rootList());
    if (machines.some(isUnlinked)) tree.append(element("p", HOW_TO_LINK, "inspector-hint"));
    return [tree];
}
