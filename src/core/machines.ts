// State machines: which one is open, and what each one runs. A state of one machine can choose a state of another,
// the way it chooses a substate of a motor. The other one is then below it.
import * as store from "./store.ts";
import type { Machine, State, Subsystem } from "./types.ts";

export const MAIN_MACHINE: Machine = { id: "main", kind: "machine", name: "MAIN" };

// The machine on the board. Not part of the project, so opening another one is not an edit.
let openId: string | null = null;
let recentIds: string[] = []; // the machines that the user opened or came through, the last one at the end
export function setOpenMachine(id: string | null, aboveIds: readonly string[] = []) {
    openId = id;
    const latest = id === null ? [] : [...aboveIds, id];
    recentIds = [...recentIds.filter((other) => !latest.includes(other)), ...latest];
}
export function openMachine(): Machine {
    const machines = store.list("machine");
    return machines.find(({ id }) => id === openId) ?? machines[0];
}

export const statesOf = (machineId: string) => store.list("state").filter((state) => state.machineId === machineId);

// What a state can choose from for this subsystem or machine.
export const choicesOf = (entity: Subsystem | Machine) => (entity.kind === "machine" ? statesOf(entity.id) : entity.substates ?? []);

const uses = (machineId: string, id: string) => statesOf(machineId).some(({ assignments = {} }) => Object.hasOwn(assignments, id));

// The machines that run this subsystem or machine directly.
export const usersOf = (id: string) => store.list("machine").filter((machine) => uses(machine.id, id));

// The open machine at the end, after those above it. Where several are above, it is the one that the user came from.
export function pathToOpen(): Machine[] {
    const path = [openMachine()];
    for (;;) {
        const above = usersOf(path[0].id).filter((machine) => !path.includes(machine));
        if (!above.length) return path;
        const lastUsed = (machine: Machine) => recentIds.indexOf(machine.id);
        path.unshift(above.reduce((best, machine) => (lastUsed(machine) > lastUsed(best) ? machine : best)));
    }
}

// Whether one machine is below another, over any number of levels.
export function isBelow(lowerId: string, upperId: string, seen = new Set<string>()): boolean {
    return usersOf(lowerId).some(({ id }) => {
        if (id === upperId) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return isBelow(id, upperId, seen);
    });
}

// The subsystems or machines that the states of this machine use.
const usedBy = <K extends "subsystem" | "machine">(machine: Machine, kind: K) => store.list(kind).filter(({ id }) => uses(machine.id, id));

// Whether it neither runs another machine nor is run by one.
export const isUnlinked = (machine: Machine) => !usedBy(machine, "machine").length && !usersOf(machine.id).length;

// A machine in the tree, with those that only it runs below it.
export interface Branch {
    readonly machine: Machine;
    readonly subsystems: readonly Subsystem[]; // those it runs directly
    readonly below: readonly Branch[];
    readonly isRepeated: boolean; // it runs itself, over any number of levels, and is shown further up
}

// A machine that several others run. It is at the root of the tree, once, after those that run it.
export interface SharedMachine {
    readonly machine: Machine;
    readonly userIds: readonly string[]; // the machines at the root that run it, or that have one below them that does
}

export interface MachineTree {
    readonly roots: readonly Branch[];
    readonly shared: readonly SharedMachine[];
}

// Which machine runs which, from the top down. Each machine is in it once.
export function machineTree(): MachineTree {
    const machines = store.list("machine");
    const isShared = ({ id }: Machine) => usersOf(id).length > 1;
    const roots: Branch[] = [];
    const rootIds = new Map<string, string>(); // of each machine that has its place
    const branchOf = (machine: Machine, rootId: string): Branch => {
        const subsystems = usedBy(machine, "subsystem");
        if (rootIds.has(machine.id)) return { machine, subsystems, below: [], isRepeated: true };
        rootIds.set(machine.id, rootId);
        const lower = usedBy(machine, "machine").filter((other) => !isShared(other));
        return { machine, subsystems, below: lower.map((other) => branchOf(other, rootId)), isRepeated: false };
    };
    const addRoot = (machine: Machine) => {
        if (rootIds.has(machine.id)) return;
        roots.push(branchOf(machine, machine.id));
        const isReady = ({ id }: Machine) => usersOf(id).every((user) => rootIds.has(user.id));
        machines.filter((other) => isShared(other) && isReady(other)).forEach(addRoot);
    };
    // Those without links come last, so that the lines do not pass them.
    const top = machines.filter(({ id }) => !usersOf(id).length);
    top.filter((machine) => !isUnlinked(machine)).forEach(addRoot);
    // Machines that run each other in a circle, which is a problem to fix, have none on top.
    machines.filter(isShared).forEach(addRoot);
    machines.filter((machine) => !isUnlinked(machine)).forEach(addRoot);
    machines.forEach(addRoot);

    const shared = machines.filter(isShared).map((machine) => ({
        machine,
        userIds: [...new Set(usersOf(machine.id).map(({ id }) => rootIds.get(id)!))].filter((id) => id !== machine.id),
    }));
    return { roots, shared };
}

// Machines on top, such as one for each auto routine and one for teleop, take turns, so they can share what they run.
export const canShare = (machines: readonly Machine[]) => machines.length < 2 || machines.every(({ id }) => !usersOf(id).length);

// The machines that use something that this one uses too.
const sharersWith = (machine: Machine) => [...usedBy(machine, "subsystem"), ...usedBy(machine, "machine")]
    .flatMap(({ id }) => usersOf(id)).filter((user) => user !== machine);

// What is wrong with a machine that runs the same as another one at the same time. Nothing if it does not.
export function whyNotShared(machine: Machine) {
    const taken = [...usedBy(machine, "subsystem"), ...usedBy(machine, "machine")].filter(({ id }) => !canShare(usersOf(id)));
    if (!taken.length) return "";
    const [other] = usersOf(taken[0].id).filter((user) => user !== machine);
    return `${machine.name} and ${other.name} both run ${taken.map(({ name }) => name).join(", ")}, which only machines on top can share. Delete one of them, or change what it runs.`;
}

// Why a new machine cannot be above this one. Nothing if it can.
export function whyNotAbove(machine: Machine) {
    const [sharer] = sharersWith(machine);
    if (sharer) return `${machine.name} shares what it runs with ${sharer.name}, so both must stay on top.`;
    const users = usersOf(machine.id);
    if (users.every(({ id }) => !usersOf(id).length)) return "";
    return `${machine.name} is already below ${users[0].name}, and only machines on top can share one.`;
}

// The subsystems and machines that the states of this machine can use: those it has already, and those that
// no other machine needs at the same time.
export function offeredTo(machine: Machine) {
    const entities = [...store.list("subsystem"), ...store.list("machine")];
    // A machine on top that shares what it runs must stay on top.
    const isSharing = (entity: Subsystem | Machine) => entity.kind === "machine" && sharersWith(entity).length > 0;
    return entities.filter((entity) => {
        const users = usersOf(entity.id);
        if (users.includes(machine)) return true;
        return entity !== machine && !isSharing(entity) && !isBelow(machine.id, entity.id) && canShare([...users, machine]);
    });
}

// What each subsystem does in this state, with the states that it chooses in lower machines followed down.
export function allAssignments(state: State | undefined, seen = new Set<string>()): Record<string, string> {
    if (!state || seen.has(state.id)) return {};
    seen.add(state.id);
    return Object.assign({}, ...Object.entries(state.assignments ?? {}).map(([id, chosenId]) =>
        (store.get(id)?.kind === "machine" ? allAssignments(store.getAs("state", chosenId), seen) : { [id]: chosenId })));
}
