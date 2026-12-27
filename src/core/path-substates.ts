// The substates of the swerve drive that follow a path or go to a point. Each path of the open robot project gets one
// by itself, and so does a path that is added later.
import { SUBSTATE_TEMPLATES, defaultParams } from "./registry.ts";
import { pathNamed, pathNames } from "./robot-paths.ts";
import * as store from "./store.ts";
import { isSwerve } from "./swerve.ts";
import type { FromTemplate, Params, Substate, Subsystem } from "./types.ts";

export const FOLLOW_PATH = "swerve.follow_path";
export const GO_TO_POINT = "swerve.go_to_point";

export const drives = () => store.list("subsystem").filter(isSwerve);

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

// Without a name, the point gets a number. Returns the ID of its substate.
export function addPointSubstate(driveId: string, name: string, params: Params) {
    let id = "";
    store.edit(driveId, ({ substates = [] }: Subsystem) => {
        const label = name ? `POINT ${name.toUpperCase()}` : store.freeName("POINT", substates.map((other) => other.name));
        const point = newSubstate(label, GO_TO_POINT, params, substates);
        id = point.id;
        return { substates: [...substates, point] };
    });
    return id;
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
        const isFollowed = substates.some(({ templateId, params }) => templateId === FOLLOW_PATH && params?.pathName === name);
        if (!isFollowed) substates.push(followerOf(name, substates));
    }
    store.update(drive.id, { substates, swerve: { ...drive.swerve, loadedPaths: [...loadedPaths, ...found] } });
    return true;
}
