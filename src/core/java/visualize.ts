// Writes where the parts of the robot model are, so that AdvantageScope can draw them. The library's
// TalonFxSubsystem.visualize() takes one joint for each subsystem, and getComponents() returns the poses of its parts. A
// method of the exported class publishes them all as one list, in the order of the robot folder's files. Pure.
import { leadOf } from "../../preview/attachments.ts";
import type { ExportRobot } from "../../preview/export-robot.ts";
import { jointOf } from "../../preview/pose.ts";
import type { RobotJoint } from "../../preview/types.ts";
import { isSwerve } from "../swerve.ts";
import type { AxisName, Finding, Motion, Subsystem, Vector } from "../types.ts";
import type { JavaContext } from "./java-file.ts";
import { call, comment, indent, number } from "./text.ts";

export const LOG_COMPONENTS = "logComponents"; // the method of the exported class
const METERS_PER_INCH = 0.0254;
const TOLERANCE = 1e-6;
const PIVOT_TOLERANCE = 0.001; // meters. Exports are rounded.
const VIEW_AXES: Readonly<Record<AxisName, Vector>> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

const add = ([a, b, c]: Vector, [x, y, z]: Vector): Vector => [a + x, b + y, c + z];
const scaled = ([x, y, z]: Vector, factor: number): Vector => [x * factor, y * factor, z * factor];
const dot = ([a, b, c]: Vector, [x, y, z]: Vector) => a * x + b * y + c * z;
const distance = (a: Vector, b: Vector) => Math.hypot(...add(a, scaled(b, -1)));
const isSame = (a: Vector, b: Vector) => distance(a, b) < TOLERANCE;
// From the 3D view, which has Y up, to the robot, which has Z up. The reverse of toView().
const toRobot = ([x, y, z]: Vector): Vector => [x, -z, y];

// The project's 3D robot, or why it cannot be used. Null if there is none.
export type ModelForExport = ExportRobot | { readonly problem: string } | null;

/* ---- What the subsystems move ---- */
// The joint that a subsystem moves. Its `value` is what the preview shows: meters of the linked part, or radians.
interface Mover {
    readonly subsystem: Subsystem;
    readonly part: string; // the linked one
    readonly leader: RobotJoint; // the one with the joint
    readonly motion: Motion;
    readonly axis: Vector;
    readonly reach: number; // how far the linked part gets for each meter of the leader
    readonly factor: number; // the value for each meter or radian that the library measures
    readonly start: number; // the value where the library measures 0
}

function moverOf(subsystem: Subsystem, { joints }: ExportRobot): Mover | null {
    const part = joints.find(({ name }) => name === subsystem.visualization?.jointName);
    if (!part) return null;
    const lead = leadOf(joints, part);
    if (!lead && (part.isStage || part.follows)) return null; // the preview says that it moves nothing
    const { motion, axis, scale, offset, size, natural } = jointOf(subsystem, { joints });
    const { mechanism, params = {} } = subsystem.simulation ?? {};
    const radius = mechanism === "elevator" && natural === "rotational" ? Number(params.sprocketRadius) * METERS_PER_INCH : 1;
    const measured = jointOf({ unitBasis: subsystem.unitBasis }).size * radius;
    return {
        subsystem, part: part.name, leader: lead?.leader ?? part, motion, reach: lead?.reach ?? 1,
        axis: toRobot(typeof axis === "string" ? VIEW_AXES[axis] : axis),
        factor: scale * size / measured, start: offset * size,
    };
}

// Why the library cannot draw what a subsystem moves, by itself.
function whyNotDrawn({ subsystem, leader, motion, factor, start }: Mover) {
    const isElevator = subsystem.simulation?.mechanism === "elevator";
    if (leader.lifts?.length) return "the stages of its continuous elevator move one after the other";
    if (leader.linkedWith?.length && !leader.lifts) return "its part belongs to a linkage, such as a 4-bar";
    if (motion === "linear" && !isElevator) return "its part slides, but its mechanism is not an elevator";
    if (motion === "rotational" && isElevator) return "its part turns, but its mechanism is an elevator";
    if (motion === "linear") return undefined;
    if (Math.abs(Math.abs(factor) - 1) > TOLERANCE) return "its part turns at another speed, because of its scale";
    if (Math.abs(start) > TOLERANCE) return "its part turns, and has an offset";
    return leader.pivot ? undefined : "the robot model does not say where its part turns";
}

/* ---- What carries each part ---- */
// How a subsystem moves a part. `slide` is how far for each meter of the subsystem's value, if it slides.
interface Layer {
    readonly mover: Mover;
    readonly slide: Vector;
}
type Moves = { readonly leader: string; readonly ratio: number; readonly axis: Vector | null };

// From the part itself to the frame. Stages of one subsystem that carry each other are one layer.
function layersOf(joint: RobotJoint, { joints }: ExportRobot, movers: readonly Mover[]): Layer[] {
    const byName = new Map(joints.map((other) => [other.name, other]));
    const movesOf = ({ name, isStage, parent, follows, axis }: RobotJoint): Moves => {
        if (isStage) return movesOf(byName.get(parent!)!);
        if (!follows) return { leader: name, ratio: 1, axis };
        const { leader, ratio } = movesOf(byName.get(follows.name)!);
        return { leader, ratio: ratio * follows.ratio, axis };
    };
    const layers: Layer[] = [];
    for (let at: RobotJoint | undefined = joint; at; at = byName.get(at.parent!)) {
        const { leader, ratio, axis } = movesOf(at);
        const mover = movers.find((other) => other.leader.name === leader);
        if (!mover || (at.isStage && mover.motion === "rotational")) continue;
        const slide: Vector = mover.motion === "linear" ? scaled(axis ? toRobot(axis) : mover.axis, ratio / mover.reach) : [0, 0, 0];
        const last = layers.at(-1);
        if (last?.mover === mover) layers[layers.length - 1] = { mover, slide: add(last.slide, slide) };
        else layers.push({ mover, slide });
    }
    return layers;
}

/* ---- The library's joints ---- */
interface Part {
    readonly index: number;
    readonly position: Vector; // when every mechanism is at 0
    readonly travel: number;
}
interface LibraryJoint {
    readonly mover: Mover;
    readonly parent: Mover | null;
    readonly axis: Vector;
    readonly parts: readonly Part[]; // in order
}
// What the library cannot draw: a subsystem, or only some of the parts that it moves.
interface Problem {
    readonly mover: Mover;
    readonly why: string;
    readonly parts?: readonly number[];
}

// Either all joints, or the first problem. The `stuck` parts stand still.
function findJoints(robot: ExportRobot, movers: readonly Mover[], stuck: ReadonlySet<number>): readonly LibraryJoint[] | Problem {
    const layers = robot.joints.map((joint) => layersOf(joint, robot, movers));
    const indexes = [...layers.keys()];

    // The library moves everything on a sliding joint by the same distance.
    const carried = new Map<Mover, Vector>();
    for (const own of layers) {
        for (const [depth, { mover, slide }] of own.entries()) {
            if (own.findIndex((layer) => layer.mover === mover) < depth) return { mover, why: "it moves a part both directly and through another subsystem" };
            if (!depth || mover.motion !== "linear") continue;
            const why = `it sits on another stage of ${mover.subsystem.name} than the parts beside it`;
            if (Math.hypot(...slide) < TOLERANCE || !isSame(carried.get(mover) ?? slide, slide)) return { mover: own[depth - 1].mover, why };
            carried.set(mover, slide);
        }
    }
    const slideOf = (mover: Mover) => carried.get(mover) ?? layers[robot.joints.findIndex(({ name }) => name === mover.part)][0].slide;
    const positionOf = (index: number) => layers[index].reduce((position, { mover, slide }) => add(position, scaled(slide, mover.start)), robot.origins[index]!);

    const joints: LibraryJoint[] = [];
    for (const mover of movers) {
        const own = indexes.filter((index) => layers[index][0]?.mover === mover && !stuck.has(index));
        const parent = layers[own[0]][1]?.mover ?? null;
        if (own.some((index) => (layers[index][1]?.mover ?? null) !== parent)) return { mover, why: "its parts sit on different subsystems" };
        if (own.at(-1)! - own[0] >= own.length) return { mover, why: "the files of its parts are not next to each other in the robot folder" };

        if (mover.motion === "rotational") {
            // The library turns them about the last one, so that has to be on the axis.
            const isOnAxis = (index: number) => {
                const fromPivot = add(robot.origins[index]!, scaled(toRobot(mover.leader.pivot!), -1));
                return Math.hypot(...add(fromPivot, scaled(mover.axis, -dot(fromPivot, mover.axis)))) < PIVOT_TOLERANCE;
            };
            const last = own.findLastIndex(isOnAxis);
            if (last < 0) return { mover, why: "config.json does not put its part's pivot at the origin" };
            if (last < own.length - 1) {
                return { mover, parts: own.slice(last + 1), why: `it comes after ${robot.joints[own[last]].name} in the robot folder, and the library turns everything about the last part` };
            }
            const parts = own.map((index) => ({ index, position: positionOf(index), travel: 1 }));
            joints.push({ mover, parent, axis: scaled(mover.axis, Math.sign(mover.factor)), parts });
            continue;
        }
        const slide = slideOf(mover);
        const travels = own.map((index) => dot(layers[index][0].slide, slide) / dot(slide, slide));
        if (own.some((index, i) => !isSame(layers[index][0].slide, scaled(slide, travels[i])))) return { mover, why: "its parts slide in different directions" };
        joints.push({ mover, parent, axis: scaled(slide, mover.factor), parts: own.map((index, i) => ({ index, position: positionOf(index), travel: travels[i] })) });
    }
    return joints;
}

/* ---- Code ---- */
const rounded = (value: number) => number(Number(value.toFixed(6)));

export interface Visualization {
    readonly code: string; // for the constructor, or ""
    readonly method: string; // for the class, or ""
    readonly leftOut: readonly Finding[];
}

function writeJoints(robot: ExportRobot, joints: readonly LibraryJoint[], { imports }: JavaContext, fieldOf: (id: string) => string) {
    const vector = (value: Vector) => `new ${imports.use("Translation3d")}(${value.map(rounded).join(", ")})`;
    // The library needs what carries a joint first.
    const sorted: LibraryJoint[] = [];
    while (sorted.length < joints.length) {
        sorted.push(...joints.filter((joint) => !sorted.includes(joint) && (!joint.parent || sorted.some(({ mover }) => mover === joint.parent))));
    }
    const calls = sorted.map(({ mover, parent, axis, parts }) => `${call(`${fieldOf(mover.subsystem.id)}.visualize`, [
        parent ? fieldOf(parent.subsystem.id) : "null", vector(axis),
        ...parts.map(({ position, travel }) => `new ${imports.use("Joint")}.Part(${vector(position)}, ${rounded(travel)})`),
    ])};`);

    return [`// Where the parts of the robot model ${comment(robot.name)} are.`, ...calls].join("\n");
}

// The method that publishes all poses as one list. AdvantageScope counts them, so parts that stay still need one too if
// others come after them.
function writeMethod(robot: ExportRobot, joints: readonly LibraryJoint[], { imports }: JavaContext, fieldOf: (id: string) => string) {
    const stillPose = (index: number) =>
        `new ${imports.use("Pose3d")}(new ${imports.use("Translation3d")}(${robot.origins[index]!.map(rounded).join(", ")}), ${imports.use("Rotation3d")}.ZERO)`;
    const ordered = joints.toSorted((a, b) => a.parts[0].index - b.parts[0].index);
    const lists: string[] = [];
    let next = 0;
    for (const { mover, parts } of ordered) {
        const still: string[] = [];
        for (; next < parts[0].index; next++) still.push(stillPose(next));
        if (still.length) lists.push(`new Pose3d[] {${still.join(", ")}}`);
        lists.push(`${fieldOf(mover.subsystem.id)}.getComponents()`);
        next = parts.at(-1)!.index + 1;
    }
    // The library's own logComponents() takes only subsystems.
    const hasStillParts = lists.length > ordered.length;
    const body = hasStillParts
        ? `${imports.use("Telemetry")}.log(\n${indent([
            '"Components"',
            `${call(`${imports.use("Stream")}.of`, lists)}\n${indent(`.flatMap(${imports.use("Arrays")}::stream)\n.toArray(Pose3d[]::new)`, 2)}`,
            "Pose3d.struct",
        ].join(",\n"), 2)});`
        : `${call(`${imports.use("TalonFxSubsystem")}.logComponents`, ordered.map(({ mover }) => fieldOf(mover.subsystem.id)))};`;
    return `/**
 * Publishes where the parts of the robot model ${comment(robot.name)} are, as the list {@code Components} for AdvantageScope.
 * Call it in every loop, after {@code log()} of the machine.
 */
public void ${LOG_COMPONENTS}() {
${indent(body)}
}`;
}

// `isUsed` tells whether a state machine runs a subsystem. Only then the library reads where it is.
export function visualize(
    robot: ModelForExport, subsystems: readonly Subsystem[],
    isUsed: (id: string) => boolean, context: JavaContext, fieldOf: (id: string) => string,
): Visualization {
    const linked = subsystems.filter((subsystem) => !isSwerve(subsystem) && subsystem.visualization?.jointName);
    if (!robot || !linked.length) return { code: "", method: "", leftOut: [] };
    const nothing = (why: string): Visualization =>
        ({ code: "", method: "", leftOut: [{ entityId: linked[0].id, path: ["visualization"], text: `Poses for AdvantageScope: ${why}, so none are published` }] });
    if ("problem" in robot) return nothing(robot.problem);
    const turned = robot.joints.find((_, index) => !robot.origins[index]);
    if (turned) return nothing(`config.json turns ${turned.name} in another way than the robot`);

    const leftOut: Finding[] = [];
    const hold = ({ mover: { subsystem }, why }: Problem) => leftOut.push({
        entityId: subsystem.id, path: ["visualization"],
        text: `Poses for AdvantageScope: ${why}, so ${subsystem.name} stands still there`,
    });
    let movers: Mover[] = [];
    for (const subsystem of linked) {
        const mover = moverOf(subsystem, robot);
        if (!mover) continue;
        const group = [mover.leader.name, ...mover.leader.linkedWith ?? []];
        if (movers.some(({ leader }) => group.includes(leader.name))) continue; // the first one has it, as in the preview
        movers.push(mover);
    }
    movers = movers.filter((mover) => {
        const why = isUsed(mover.subsystem.id) ? whyNotDrawn(mover) : "no state uses it";
        if (why) hold({ mover, why });
        return !why;
    });
    // One that stands still can change what the others carry, so look again after each.
    const stuck = new Set<number>();
    let joints = findJoints(robot, movers, stuck);
    while ("why" in joints) {
        const { mover, why, parts } = joints;
        if (parts) {
            for (const index of parts) {
                stuck.add(index);
                leftOut.push({ entityId: mover.subsystem.id, path: ["visualization"],
                    text: `Poses for AdvantageScope: ${robot.joints[index].name} does not move with ${mover.subsystem.name}, because ${why}` });
            }
        } else {
            hold(joints);
            movers = movers.filter((other) => other !== mover);
        }
        joints = findJoints(robot, movers, stuck);
    }
    if (!joints.length) return { code: "", method: "", leftOut };
    return { code: writeJoints(robot, joints, context, fieldOf), method: writeMethod(robot, joints, context, fieldOf), leftOut };
}
