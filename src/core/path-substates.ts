// The substates of the swerve drive that follow a path or go to a point. Each path of the open robot project gets one
// by itself, and so does a path that is added later.
import { SUBSTATE_TEMPLATES, defaultParams } from "./registry.ts";
import { deletePath, pathNamed, pathNames } from "./robot-paths.ts";
import * as store from "./store.ts";
import { isSwerve, type SwerveSubsystem } from "./swerve.ts";
import type { Finding, FromTemplate, Params, Substate, Subsystem } from "./types.ts";

export const FOLLOW_PATH = "swerve.follow_path";
export const GO_TO_POINT = "swerve.go_to_point";

// Until PathPlannerLib works with the WPILib of the robot library. Then remove this and what uses it.
export const WHY_PATHS_WAIT = "PathPlannerLib is not out for WPILib 2027 beta yet";

export const drives = () => store.list("subsystem").filter(isSwerve);

// The substates of all drives that are made from a template.
export const drivesWith = (templateId: string) => drives().flatMap((drive) =>
    (drive.substates ?? []).filter((substate) => substate.templateId === templateId).map((substate) => ({ drive, substate: substate as Substate & FromTemplate })));

// The point with this ID of its substate, and the drive that goes there.
export const pointWithId = (id: string) => drivesWith(GO_TO_POINT).find(({ substate }) => substate.id === id);

function newSubstate(name: string, templateId: string, params: Params, others: readonly Substate[]): Substate & FromTemplate {
    return {
        id: crypto.randomUUID(), name: store.nameOrNext(name, others.map((other) => other.name)), source: "template", templateId,
        params: { ...defaultParams(SUBSTATE_TEMPLATES[templateId]), ...params },
    };
}

const followerOf = (pathName: string, others: readonly Substate[]) =>
    newSubstate(`PATH ${pathName.toUpperCase()}`, FOLLOW_PATH, { pathName }, others);

export function addPathSubstate(driveId: string, pathName: string) {
    store.edit(driveId, ({ substates = [] }: Subsystem) => ({ substates: [...substates, followerOf(pathName, substates)] }));
}

// Whether a state chooses the substate.
export const isChosen = ({ id }: Substate) => store.list("state").some(({ assignments = {} }) => Object.values(assignments).includes(id));

const isFollower = (substate: Substate, pathName: string) => substate.templateId === FOLLOW_PATH && substate.params.pathName === pathName;

// Deletes a path with the substates that follow it. Those that a state chooses stay, and are a problem until the state
// chooses another. The drive forgets the path, so a new one with this name gets a substate again.
export function deletePathWithSubstates(pathName: string) {
    deletePath(pathName);
    for (const { id } of drives()) {
        store.edit(id, ({ substates = [], swerve }: SwerveSubsystem) => ({
            substates: substates.filter((substate) => !isFollower(substate, pathName) || isChosen(substate)),
            swerve: { ...swerve, loadedPaths: (swerve.loadedPaths ?? []).filter((name) => name !== pathName) },
        }));
    }
}

// The states that would wait in a path forever.
export const pathWarnings = (): Finding[] => drives().flatMap((drive) => (drive.substates ?? [])
    .filter((substate) => substate.templateId === FOLLOW_PATH && isChosen(substate))
    .map((substate) => ({ text: `${substate.name} of ${drive.name}: the robot stands still in it, because ${WHY_PATHS_WAIT}`, entityId: drive.id, path: [substate.id] })));

export const pointName = (name: string) => `POINT ${name.toUpperCase()}`;

// Without a name, a point gets a number. Returns the IDs of the new substates.
export function addPointSubstates(driveId: string, points: readonly { readonly name: string; readonly params: Params }[]) {
    const ids: string[] = [];
    store.edit(driveId, ({ substates = [] }: Subsystem) => {
        const all = [...substates];
        for (const { name, params } of points) {
            const label = name ? pointName(name) : store.freeName("POINT", all.map((other) => other.name));
            const point = newSubstate(label, GO_TO_POINT, params, all);
            ids.push(point.id);
            all.push(point);
        }
        return { substates: all };
    });
    return ids;
}

// Gives each path that is new to the drive a substate, unless one follows it already. The drive remembers the paths, so
// that a substate that the user deleted does not come back. Returns whether anything changed.
export function loadPathSubstates() {
    const [drive] = drives(); // a robot has only one
    if (!drive) return false;
    const { loadedPaths = [] } = drive.swerve;
    const found = pathNames().filter((name) => pathNamed(name) && !loadedPaths.includes(name));
    if (!found.length) return false;
    const substates = [...drive.substates ?? []];
    for (const name of found) {
        if (!substates.some((substate) => isFollower(substate, name))) substates.push(followerOf(name, substates));
    }
    store.update(drive.id, { substates, swerve: { ...drive.swerve, loadedPaths: [...loadedPaths, ...found] } });
    return true;
}
