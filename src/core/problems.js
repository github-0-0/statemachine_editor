// The one list of problems that the editor shows.
import { conflicts, strayFollowers } from "./devices.js";
import { canShare, isBelow, missingPaths, usersOf } from "./machines.js";
import { brokenLinks } from "./references.js";
import * as store from "./store.js";

const namesOf = (entities) => entities.map(({ name }) => name).join(", ");

function describe({ kind, name, machineId }) {
    if (kind === "machine") return `state machine ${name}`;
    return `${kind} ${name}${store.list("machine").length > 1 ? ` of ${store.get(machineId)?.name}` : ""}`;
}

function machineProblems(boardOf) {
    const machines = store.list("machine");
    const loops = machines.filter(({ id }) => isBelow(id, id));
    if (loops.length) return loops.map(({ id, name }) => ({ text: `state machine ${name} contains itself`, entityId: id, path: [] }));

    const waitingFor = (decision) => machines.filter(({ id }) => store.list("trigger")
        .some(({ machineId, params }) => machineId === id && params?.decisionId === decision.id));
    const shared = [
        ...store.list("subsystem", "machine").map((entity) => [entity, usersOf(entity.id)]),
        ...store.list("decision").map((decision) => [decision, waitingFor(decision)]),
    ].filter(([, users]) => !canShare(users)).map(([{ id, name }, users]) =>
        ({ text: `${name} is used by several state machines at once: ${namesOf(users)}`, entityId: id, path: [] }));
    const noPath = machines.flatMap((machine) => missingPaths(machine, boardOf(machine.id)).map(({ target, from }) =>
        ({ text: `${machine.name} has no path to ${target.name} from ${namesOf(from)}`, entityId: target.id, path: [] })));
    return [...shared, ...noPath];
}

// Each problem has its `text`, the entity to open for it, and the `path` to the field in that entity's editor:
// the `data-key` of the field, after that of the follower it is in, if any. `boardOf` gives the nodes and arrows of a machine.
export function findProblems(boardOf = () => ({ nodes: [], arrows: [] })) {
    const broken = store.list("state", "trigger", "machine").flatMap((entity) => brokenLinks(entity, store.get)
        .map(({ key, text }) => ({ text: `${describe(entity)} uses ${text}`, entityId: entity.id, path: [key] })));
    return [...conflicts(), ...strayFollowers(), ...broken, ...machineProblems(boardOf)];
}
