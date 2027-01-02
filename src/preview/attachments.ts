// Which part of a robot folder sits on which. The export can have this wrong, so the user can change it. Pure.
// `changes` maps names of parts to { parent, isStage }. `parent` is the name of another part, or null for the frame. A
// stage slides out together with its parent, by the same distance again, as in a telescope or an elevator.
import type { Vector } from "../core/types.ts";
import type { PartChange, PartChanges, RobotJoint } from "./types.ts";

// What belongs to the joint, and not to the part that it moves.
type Joint = Pick<RobotJoint, "motion" | "axis" | "pivot" | "limits" | "follows">;
const NO_JOINT: Joint = { motion: null, axis: null, pivot: null, limits: null, follows: null };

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

    // Whose joint in the export moves a part now, if any.
    const sourceOf = (joint: RobotJoint) => {
        const other = inExport.get(changeOf(joint.name)?.parent as string);
        if (other?.parent === joint.name) return other;
        return isTurnedRound(joint) ? null : joint;
    };

    const next = joints.map((joint) => {
        const change = changeOf(joint.name);
        const source = sourceOf(joint);
        const { motion, axis, pivot, limits, follows }: Joint = source === joint ? joint : turnedRound(source);
        const parent = change ? change.parent : isTurnedRound(joint) ? null : joint.parent;
        return { ...joint, parent, motion, axis, pivot, limits, follows, isStage: Boolean(change?.isStage && parent) };
    });
    const movers = new Map(joints.map((joint) => [sourceOf(joint)?.name, joint.name]));
    const leaderOf = ({ follows }: RobotJoint) => (follows ? movers.get(follows.name) : undefined);
    const leaders = new Set(next.map(leaderOf));
    return withoutCircles(next).map((joint) => {
        // A part that leads others cannot follow another one, or they could wait for each other.
        const isStage = Boolean(joint.isStage && joint.parent) && !leaders.has(joint.name);
        const leader = leaderOf(joint);
        return { ...joint, isStage, follows: leader && !isStage ? { ...joint.follows!, name: leader } : null };
    });
}

// A joint, seen from its other side.
const turnedRound = (joint: Joint | null): Joint => (joint ? { ...joint, axis: joint.axis && turnRound(joint.axis) } : NO_JOINT);

// What moves a part in its own joint, how far for each meter of that, and in which direction.
interface Movement {
    readonly leader: RobotJoint;
    readonly ratio: number;
    readonly axis: Vector | null;
}

function movementOf(byName: ReadonlyMap<string, RobotJoint>, joint: RobotJoint): Movement {
    if (joint.isStage) return movementOf(byName, byName.get(joint.parent!)!);
    const { leader } = joint.follows ? movementOf(byName, byName.get(joint.follows.name)!) : { leader: joint };
    return { leader, ratio: joint.follows?.ratio ?? 1, axis: joint.axis };
}

const namesOf = (joints: readonly RobotJoint[]) => new Map(joints.map((joint) => [joint.name, joint]));

// How far a part gets for each meter of one that slides, in the direction of `along`, together with what carries it.
export function reachOf(joints: readonly RobotJoint[], part: RobotJoint, leader: RobotJoint, along: Vector = leader.axis!) {
    const byName = namesOf(joints);
    let reach = 0;
    for (let at: RobotJoint | undefined = part; at; at = byName.get(at.parent!)) {
        const { leader: other, ratio, axis } = movementOf(byName, at);
        if (other === leader) reach += ratio * axis!.reduce((sum, n, index) => sum + n * along[index], 0);
    }
    return reach;
}

// What has to move so that a stage does. `reach` is how far the stage gets for each meter of the leading part, together
// with the stages that carry it. Returns null if the joint is no stage, or if nobody knows how its leader moves.
export function leadOf(joints: readonly RobotJoint[], stage: RobotJoint): { readonly leader: RobotJoint; readonly reach: number } | null {
    const { leader, axis: direction } = movementOf(namesOf(joints), stage);
    if (leader === stage || leader.motion !== "linear" || !direction) return null;
    const reach = reachOf(joints, stage, leader, direction);
    return Math.abs(reach) > 1e-6 ? { leader, reach } : null;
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
