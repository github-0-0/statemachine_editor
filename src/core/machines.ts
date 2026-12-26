// State machines: which one is open, and what each one runs. A state of one machine can choose a state of another,
// the way it chooses a substate of a motor. The other one is then below it.
import * as store from "./store.ts";
import type { Machine, State, Subsystem } from "./types.ts";

export const MAIN_MACHINE: Machine = { id: "main", kind: "machine", name: "MAIN" };

// The machine on the board. Not part of the project, so opening another one is not an edit.
let openId: string | null = null;
export const setOpenMachine = (id: string | null) => { openId = id; };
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

// Whether one machine is below another, over any number of levels.
export function isBelow(lowerId: string, upperId: string, seen = new Set<string>()): boolean {
    return usersOf(lowerId).some(({ id }) => {
        if (id === upperId) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return isBelow(id, upperId, seen);
    });
}

// Machines on top, such as one for each auto routine and one for teleop, take turns, so they can share what they run.
export const canShare = (machines: readonly Machine[]) => machines.length < 2 || machines.every(({ id }) => !usersOf(id).length);

// The subsystems and machines that the states of this machine can use: those it has already, and those that
// no other machine needs at the same time.
export function offeredTo(machine: Machine) {
    const entities = [...store.list("subsystem"), ...store.list("machine")];
    // A machine on top that shares what it runs must stay on top.
    const isSharing = ({ id }: { id: string }) => entities.some((entity) => uses(id, entity.id) && usersOf(entity.id).length > 1);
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
