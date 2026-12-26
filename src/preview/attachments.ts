// Which part of a robot folder sits on which. The export can have this wrong, so the user can change it. Pure.
// `changes` maps names of parts to { parent, isStage }. `parent` is the name of another part, or null for the frame. A
// stage slides out together with its parent, by the same distance again, as in a telescope or an elevator.
import type { Vector } from "../core/types.ts";
import type { PartChange, PartChanges, RobotJoint } from "./types.ts";

const NO_JOINT = { motion: null, axis: null, pivot: null };

// Parts that would sit on themselves in the end are put on the frame.
export function withoutCircles(joints: readonly RobotJoint[]): RobotJoint[] {
    const parents = new Map(joints.map(({ name, parent }) => [name, parent]));
    const isInCircle = (name: string) => {
        const seen = new Set<string>();
        for (let at = parents.get(name); at && !seen.has(at); at = parents.get(at)) {
            if (at === name) return true;
            seen.add(at);
        }
        return false;
    };
    return joints.map((joint) => (isInCircle(joint.name) ? { ...joint, parent: null } : joint));
}

// Returns the joints from parseRobotFolder with the user's changes, each with `isStage`.
// If a part is put on one that sat on it in the export, the joint between them stays, but now it moves the other one.
export function attachParts(joints: readonly RobotJoint[], changes: PartChanges): RobotJoint[] {
    const inExport = new Map(joints.map((joint) => [joint.name, joint]));
    // Names from another export can be missing here.
    const changeOf = (name: string): PartChange | null => {
        const change = changes[name];
        return change && (change.parent === null || inExport.has(change.parent)) ? change : null;
    };
    const isTurnedRound = ({ name, parent }: RobotJoint) => parent !== null && changeOf(parent!)?.parent === name;

    const next = joints.map((joint) => {
        const change = changeOf(joint.name);
        const other = inExport.get(change?.parent as string);
        let own: Pick<RobotJoint, "motion" | "axis" | "pivot"> = joint;
        if (other?.parent === joint.name) own = { motion: other.motion, axis: other.axis && turnRound(other.axis), pivot: other.pivot };
        else if (isTurnedRound(joint)) own = NO_JOINT;
        const { motion, axis, pivot } = own;
        const parent = change ? change.parent : isTurnedRound(joint) ? null : joint.parent;
        return { ...joint, parent, motion, axis, pivot, isStage: Boolean(change?.isStage && parent) };
    });
    return withoutCircles(next).map((joint) => ({ ...joint, isStage: joint.isStage && joint.parent !== null }));
}

// Adding 0 avoids -0.
const turnRound = ([x, y, z]: Vector): Vector => [-x + 0, -y + 0, -z + 0];

// The parts that this one can sit on.
export function possibleParents(joints: readonly RobotJoint[], changes: PartChanges, name: string) {
    return joints.map((joint) => joint.name).filter((parent) => {
        const next = attachParts(joints, { ...changes, [name]: { parent } });
        return next.find((joint) => joint.name === name)!.parent === parent;
    });
}
