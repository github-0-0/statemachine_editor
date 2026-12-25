// State machines: which one is open, and what each one runs. A state of one machine can choose a state of another,
// the way it chooses a substate of a motor. The other one is then below it.
import * as store from "./store.js";

export const MAIN_MACHINE = { id: "main", kind: "machine", name: "MAIN" };

// The machine on the board. Not part of the project, so opening another one is not an edit.
let openId = null;
export const setOpenMachine = (id) => { openId = id; };
export function openMachine() {
    const machines = store.list("machine");
    return machines.find(({ id }) => id === openId) ?? machines[0];
}

export const statesOf = (machineId) => store.list("state").filter((state) => state.machineId === machineId);

// What a state can choose from for this subsystem or machine.
export const choicesOf = (entity) => (entity.kind === "machine" ? statesOf(entity.id) : entity.substates ?? []);

const uses = (machineId, id) => statesOf(machineId).some(({ assignments = {} }) => Object.hasOwn(assignments, id));

// The machines that run this subsystem or machine directly.
export const usersOf = (id) => store.list("machine").filter((machine) => uses(machine.id, id));

// Whether one machine is below another, over any number of levels.
export function isBelow(lowerId, upperId, seen = new Set()) {
    return usersOf(lowerId).some(({ id }) => {
        if (id === upperId) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return isBelow(id, upperId, seen);
    });
}

// Machines on top, such as one for each auto routine and one for teleop, take turns, so they can share what they run.
export const canShare = (machines) => machines.length < 2 || machines.every(({ id }) => !usersOf(id).length);

// The subsystems and machines that the states of this machine can use: those it has already, and those that
// no other machine needs at the same time.
export function offeredTo(machine) {
    const entities = [...store.list("subsystem"), ...store.list("machine")];
    // A machine on top that shares what it runs must stay on top.
    const isSharing = ({ id }) => entities.some((entity) => uses(id, entity.id) && usersOf(entity.id).length > 1);
    return entities.filter((entity) => {
        const users = usersOf(entity.id);
        if (users.includes(machine)) return true;
        return entity !== machine && !isSharing(entity) && !isBelow(machine.id, entity.id) && canShare([...users, machine]);
    });
}

// What each subsystem does in this state, with the states that it chooses in lower machines followed down.
export function allAssignments(state, seen = new Set()) {
    if (!state || seen.has(state.id)) return {};
    seen.add(state.id);
    return Object.assign({}, ...Object.entries(state.assignments ?? {}).map(([id, chosenId]) =>
        (store.get(id)?.kind === "machine" ? allAssignments(store.get(chosenId), seen) : { [id]: chosenId })));
}

// The IDs of the states that can be reached from this one along the arrows of the board.
function reachableFrom(stateId, { nodes, arrows }) {
    const reached = new Set(nodes.filter(({ itemId }) => itemId === stateId).map(({ id }) => id));
    for (const nodeId of reached) { // also visits what is added on the way
        for (const { startNodeId, endNodeId } of arrows) if (startNodeId === nodeId) reached.add(endNodeId);
    }
    return new Set(nodes.filter(({ id }) => reached.has(id)).map(({ itemId }) => itemId));
}

// The states of a machine that can be its target: those chosen from above, and its default state.
// Returns each target with the other targets that have no path to it.
export function missingPaths(machine, board) {
    const chosen = store.list("state").map(({ assignments = {} }) => assignments[machine.id]);
    if (chosen.every((id) => id === undefined)) return []; // nothing chooses its target yet
    const targets = statesOf(machine.id).filter(({ id }) => chosen.includes(id) || id === machine.defaultStateId);
    const reached = new Map(targets.map(({ id }) => [id, reachableFrom(id, board)]));
    return targets
        .map((target) => ({ target, from: targets.filter(({ id }) => id !== target.id && !reached.get(id).has(target.id)) }))
        .filter(({ from }) => from.length);
}
