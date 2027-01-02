// What a subsystem moves weighs, from the masses in a robot folder's mates.json. For the constants of its simulation, with
// the robot as it was exported. Pure: no graphics here.
import type { AxisName, MechanismType, Motion, Params, Subsystem, Vector } from "../core/types.ts";
import { leadOf, reachOf } from "./attachments.ts";
import { jointOf } from "./pose.ts";
import type { PartMass, RobotJoint } from "./types.ts";

const METERS_PER_INCH = 0.0254;
const KILOGRAMS_PER_POUND = 0.45359237;
const VIEW_AXES: Readonly<Record<AxisName, Vector>> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const MOTIONS: Readonly<Record<MechanismType, Motion>> = { elevator: "linear", arm: "rotational", roller: "rotational" };

export interface MeasuredConstants {
    readonly params: Params; // some of those in MECHANISMS, in their units
    readonly unweighed: readonly string[]; // the parts in the CAD that have no mass
}
export type Measurement = MeasuredConstants | { readonly problem: string };

// A part that moves, and how far for each meter of the subsystem.
interface Load {
    readonly mass: PartMass;
    readonly share: number;
}
interface Line {
    readonly point: Vector;
    readonly axis: Vector; // of length 1
}

const add = ([a, b, c]: Vector, [x, y, z]: Vector): Vector => [a + x, b + y, c + z];
const scaled = ([x, y, z]: Vector, factor: number): Vector => [x * factor, y * factor, z * factor];
const dot = ([a, b, c]: Vector, [x, y, z]: Vector) => a * x + b * y + c * z;
const sum = (numbers: readonly number[]) => numbers.reduce((total, n) => total + n, 0);
const rounded = (value: number) => Number(value.toPrecision(4));

const massOf = (loads: readonly Load[]) => sum(loads.map(({ mass, share }) => mass.kilograms * share));

function centerOf(loads: readonly Load[]): Vector {
    const total = loads.map(({ mass }) => scaled(mass.center, mass.kilograms)).reduce(add, [0, 0, 0]);
    return scaled(total, 1 / sum(loads.map(({ mass }) => mass.kilograms)));
}

function distanceTo({ point, axis }: Line, from: Vector) {
    const offset = add(from, scaled(point, -1));
    return Math.hypot(...add(offset, scaled(axis, -dot(offset, axis))));
}

// The moment of inertia about a line, in kg·m².
const inertiaAbout = (line: Line, loads: readonly Load[]) => sum(loads.map(({ mass: { kilograms, center, inertia } }) => {
    const aboutCenter = dot(line.axis, inertia.map((row) => dot(row, line.axis)) as unknown as Vector);
    return aboutCenter + kilograms * distanceTo(line, center) ** 2;
}));

// The part itself and all that sits on it.
function carriedBy(joints: readonly RobotJoint[], part: RobotJoint) {
    const parents = new Map(joints.map(({ name, parent }) => [name, parent]));
    return joints.filter(({ name }) => {
        for (let at: string | null | undefined = name; at; at = parents.get(at)) if (at === part.name) return true;
        return false;
    });
}

// Stages of an elevator move by different distances. One that moves half as far counts with half of its mass, because
// lifting it takes half of the force.
function slidingLoads(joints: readonly RobotJoint[], part: RobotJoint) {
    const { leader, reach } = leadOf(joints, part) ?? { leader: part, reach: 1 };
    return joints.map((joint) => ({ joint, share: reachOf(joints, joint, leader) / reach })).filter(({ share }) => Math.abs(share) > 1e-6);
}

// The constants of a simulation that the robot model knows, or why it knows none.
export function measureConstants(subsystem: Subsystem, joints: readonly RobotJoint[]): Measurement {
    const { name, simulation, visualization } = subsystem;
    const mechanism = simulation!.mechanism;
    const part = joints.find((joint) => joint.name === visualization?.jointName);
    if (!part) return { problem: `Choose the part that ${name} moves in the 3D Preview tab first.` };
    if (!joints.some(({ mass }) => mass)) {
        return { problem: "This export of the robot has no masses. Export it again with version 0.5.0 or newer of the Robot exporter mod, and load it." };
    }
    if (part.linkedWith?.length && !part.lifts) {
        return { problem: `${part.name} belongs to a linkage, so what ${name} moves is different in every position. Enter the constants yourself.` };
    }
    const { motion, axis } = jointOf(subsystem, { joints });
    if (motion !== MOTIONS[mechanism]) {
        return { problem: `${part.name} ${motion === "linear" ? "slides" : "turns"}, which does not fit the mechanism of ${name}.` };
    }

    const moved = mechanism === "elevator" ? slidingLoads(joints, part) : carriedBy(joints, part).map((joint) => ({ joint, share: 1 }));
    const unweighed = moved.flatMap(({ joint }) => joint.mass?.unweighed ?? []);
    const loads = moved.flatMap(({ joint: { mass }, share }) => (mass?.kilograms ? [{ mass, share }] : []));
    if (!loads.length) return { problem: `Nothing that ${name} moves has a mass. Give its parts a material in Onshape, then export the robot again.` };
    if (mechanism === "elevator") return { params: { carriageMass: rounded(massOf(loads) / KILOGRAMS_PER_POUND) }, unweighed };

    if (!part.pivot && mechanism === "arm") return { problem: `The export does not say where ${part.name} turns. Give it a revolute mate in Onshape.` };
    const center = centerOf(loads);
    // Without a pivot, a roller turns about its middle, as in the preview.
    const line = { point: part.pivot ?? center, axis: typeof axis === "string" ? VIEW_AXES[axis] : axis };
    const momentOfInertia = rounded(inertiaAbout(line, loads) / (KILOGRAMS_PER_POUND * METERS_PER_INCH ** 2));
    const cogDistance = rounded(distanceTo(line, center) / METERS_PER_INCH);
    return { params: mechanism === "arm" ? { cogDistance, momentOfInertia } : { momentOfInertia }, unweighed };
}
