// Where a substate of the swerve drive puts the robot on the field. Pure: no graphics here.
import { driveAlong, type Drive, type FieldPose } from "../core/path-drive.ts";
import type { FieldPath } from "../core/path-file.ts";
import { FOLLOW_PATH, GO_TO_POINT } from "../core/path-substates.ts";
import { pathNamed } from "../core/robot-paths.ts";
import type { Substate } from "../core/types.ts";

export interface FieldPlace {
    readonly pose: FieldPose; // of the point, or the start of the path
    readonly drive: Drive | null; // only on a path
    readonly text: string;
    readonly isKnown: boolean;
}

// Where the robot stands if nobody knows where it is: in front of the blue wall, where new points start too.
const SOMEWHERE: FieldPose = { x: 2, y: 4, heading: 0 };

const drives = new WeakMap<FieldPath, Drive>(); // a path that changes is a new object

function driveOn(path: FieldPath) {
    if (!drives.has(path)) drives.set(path, driveAlong(path));
    return drives.get(path)!;
}

const unknown = (text: string): FieldPlace => ({ pose: SOMEWHERE, drive: null, text: `${text}, place on the field unknown`, isKnown: false });
const shorten = (value: number) => Math.round(value * 100) / 100;

export function fieldPlaceOf(substate: Substate | undefined, missing = "Unchanged"): FieldPlace {
    if (!substate) return unknown(missing);
    if (substate.source === "custom") return unknown("Custom code");
    const { templateId, params } = substate;
    if (templateId === GO_TO_POINT) {
        const pose = { x: Number(params.x), y: Number(params.y), heading: Number(params.heading) };
        return { pose, drive: null, text: `at X ${shorten(pose.x)} m, Y ${shorten(pose.y)} m, ${shorten(pose.heading)}°`, isKnown: true };
    }
    if (templateId === FOLLOW_PATH) {
        const name = String(params.pathName);
        const path = name && pathNamed(name);
        if (!path) return unknown(name ? `Path "${name}" is not in an open robot project` : "No path chosen");
        const drive = driveOn(path);
        return { pose: drive.at(0), drive, text: `follows ${name}, about ${drive.seconds.toFixed(1)} s`, isKnown: true };
    }
    return unknown(templateId === "swerve.drive" ? "Driven with a controller" : "Stays where it is");
}
