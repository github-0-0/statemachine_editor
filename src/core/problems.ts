// The one list of problems that the editor shows.
import { sameCameraNames } from "./cameras.ts";
import { conflicts, sharedDevices, strayFollowers, straySwerveDevices } from "./devices.ts";
import { canShare, isBelow, usersOf } from "./machines.ts";
import { brokenLinks } from "./references.ts";
import { arePathsOpen, pathNames } from "./robot-paths.ts";
import { simulationProblems } from "./simulation.ts";
import * as store from "./store.ts";
import { isSwerve } from "./swerve.ts";
import type { Entity, Finding } from "./types.ts";

const namesOf = (entities: readonly Entity[]) => entities.map(({ name }) => name).join(", ");

function describe(entity: Entity) {
    const { kind, name } = entity;
    const machineId = store.machineIdOf(entity);
    if (kind === "machine") return `state machine ${name}`;
    return `${kind} ${name}${machineId && store.list("machine").length > 1 ? ` of ${store.get(machineId)?.name}` : ""}`;
}

function machineProblems(): Finding[] {
    const machines = store.list("machine");
    const loops = machines.filter(({ id }) => isBelow(id, id));
    if (loops.length) return loops.map(({ id, name }) => ({ text: `state machine ${name} contains itself`, entityId: id, path: [] }));

    return store.list("subsystem", "machine").filter(({ id }) => !canShare(usersOf(id))).map(({ id, name }) =>
        ({ text: `${name} is used by several state machines at once: ${namesOf(usersOf(id))}`, entityId: id, path: [] }));
}

// Only while a robot project is open, because the paths are in its folder.
function missingPaths(): Finding[] {
    if (!arePathsOpen()) return [];
    const names = new Set(pathNames());
    return store.list("subsystem").filter(isSwerve).flatMap(({ id, name, substates = [] }) => substates
        .filter(({ params }) => params?.pathName && !names.has(params.pathName as string))
        .map((substate) => ({
            text: `${name}: the path "${substate.params!.pathName}" of ${substate.name} is not in the robot project`,
            entityId: id, path: [substate.id, "pathName"],
        })));
}

// Each problem has its `text`, the entity to open for it, and the `path` to the field in that entity's editor:
// the `data-key` of the field, after that of the follower it is in, if any.
export function findProblems(): Finding[] {
    const broken = store.list("state", "trigger", "subsystem").flatMap((entity) => brokenLinks(entity, store.get)
        .map(({ path, text }) => ({ text: `${describe(entity)} uses ${text}`, entityId: entity.id, path })));
    return [...conflicts(), ...strayFollowers(), ...straySwerveDevices(), ...sameCameraNames(), ...sharedDevices(), ...simulationProblems(), ...missingPaths(), ...broken, ...machineProblems()];
}
