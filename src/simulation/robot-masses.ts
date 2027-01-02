// How heavy each part of the robot is, from the constants of its subsystems. Pure.
//
// The constants of a subsystem count everything that it moves, so those of an arm include what sits on it. A body of the
// physics engine needs only its own share.
import type { Rotation, Vector } from "@dimforge/rapier3d-compat";
import type { Solid } from "../games/game.ts";
import type { BodyDescription, RobotDescription } from "./robot-description.ts";
import { add, cross, dot, length, normalized, scaled, turned, turnFromX } from "./vectors.ts";

export interface PartMass {
    readonly mass: number;
    readonly middle: Vector; // its center of mass
    readonly inertia: Vector; // about its center of mass, along the axes of `frame`
    readonly frame: Rotation;
}

const SMALLEST_SHARE = 0.2; // that a part keeps of the mass of its subsystem, if what it carries seems to weigh more
const SMALLEST_INERTIA = 0.1;
const LIGHTEST_FRAME = 0.4; // of the whole robot
const SHORT = 0.05; // meters, at least, for the inertia

function cornersOf(solid: Solid): Vector[] {
    const { at = { x: 0, y: 0, z: 0 }, turn = { x: 0, y: 0, z: 0, w: 1 } } = solid;
    const points: Vector[] = [];
    if (solid.shape === "hull") {
        for (let i = 0; i < solid.points.length; i += 3) points.push({ x: solid.points[i], y: solid.points[i + 1], z: solid.points[i + 2] });
    } else {
        const half = solid.shape === "box" ? scaled(solid.size, 0.5)
            : solid.shape === "ball" ? { x: solid.radius, y: solid.radius, z: solid.radius }
                : { x: solid.radius, y: solid.height / 2, z: solid.radius };
        for (const x of [-half.x, half.x]) for (const y of [-half.y, half.y]) for (const z of [-half.z, half.z]) points.push({ x, y, z });
    }
    return points.map((point) => add(turned(turn, point), at));
}

export function boundsOf(solids: readonly Solid[]) {
    const points = solids.flatMap(cornersOf);
    const pick = (choose: (a: number, b: number) => number, start: number): Vector => points.reduce(
        (found, point) => ({ x: choose(found.x, point.x), y: choose(found.y, point.y), z: choose(found.z, point.z) }), { x: start, y: start, z: start });
    return points.length ? { min: pick(Math.min, Infinity), max: pick(Math.max, -Infinity) } : null;
}

export function massesOf({ bodies, mechanisms, mass: whole }: Pick<RobotDescription, "bodies" | "mechanisms" | "mass">) {
    const mechanismOf = new Map(mechanisms.map((mechanism) => [mechanism.name, mechanism]));
    const byName = new Map(bodies.map((body) => [body.name, body]));
    // The next part below it that is a body. Parts that are only carried are not.
    const carrierOf = ({ parent }: BodyDescription): string | null => {
        const found = byName.get(parent!);
        return found && !found.joint ? carrierOf(found) : found?.name ?? null;
    };
    const jointed = bodies.filter(({ joint }) => joint && mechanismOf.has(joint.mechanism));
    const parts = new Map<string, PartMass>();
    const loads = new Map<string, { readonly mass: number; readonly middle: Vector; readonly inertia: number }>(); // with all that it carries

    for (const body of [...jointed].reverse()) { // what is carried comes first
        const { motion, axis, pivot, mechanism: name } = body.joint!;
        const mechanism = mechanismOf.get(name)!;
        const carried = jointed.filter((other) => carrierOf(other) === body.name).map((other) => loads.get(other.name)!);
        const mass = Math.max(mechanism.mass - carried.reduce((sum, load) => sum + load.mass, 0), mechanism.mass * SMALLEST_SHARE);
        const { min, max } = boundsOf(body.solids) ?? { min: pivot, max: pivot };
        const center = scaled(add(min, max), 0.5);
        const size = add(max, scaled(min, -1));
        // As if the mass were spread evenly in a box.
        const boxInertia = (direction: Vector) => {
            const turnedAbout = Math.max(0, dot(size, size) - dot(size, { x: Math.abs(direction.x), y: Math.abs(direction.y), z: Math.abs(direction.z) }) ** 2);
            return (mass * (turnedAbout + SHORT ** 2)) / 12;
        };
        const frame = turnFromX(axis);
        const others = [{ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }].map((direction) => boxInertia(turned(frame, direction)));

        let middle = center;
        let about = boxInertia(axis);
        if (motion === "rotational") {
            // From the joint toward the middle of the part, square to the axis.
            const offset = add(center, scaled(pivot, -1));
            const outward = normalized(add(offset, scaled(axis, -dot(offset, axis))));
            const leverOf = (point: Vector) => dot(add(point, scaled(pivot, -1)), outward);
            const total = mass + carried.reduce((sum, load) => sum + load.mass, 0);
            const lever = (total * mechanism.reach - carried.reduce((sum, load) => sum + load.mass * leverOf(load.middle), 0)) / mass;
            const own = Math.min(length(size), Math.max(0, lever));
            middle = add(add(pivot, scaled(outward, own)), scaled(axis, dot(offset, axis)));
            const ofCarried = carried.reduce((sum, load) => sum + load.inertia + load.mass * length(cross(add(load.middle, scaled(pivot, -1)), axis)) ** 2, 0);
            about = Math.max(mechanism.inertia - ofCarried - mass * own ** 2, mechanism.inertia * SMALLEST_INERTIA);
        }
        parts.set(body.name, { mass, middle, inertia: { x: about, y: others[0], z: others[1] }, frame });

        const all = [{ mass, middle, inertia: about }, ...carried];
        const loaded = all.reduce((sum, load) => sum + load.mass, 0);
        const shared = scaled(all.reduce((sum, load) => add(sum, scaled(load.middle, load.mass)), { x: 0, y: 0, z: 0 }), 1 / loaded);
        const inertia = all.reduce((sum, load) => sum + load.inertia + load.mass * length(add(load.middle, scaled(shared, -1))) ** 2, 0);
        loads.set(body.name, { mass: loaded, middle: shared, inertia });
    }
    const onFrame = jointed.filter((body) => carrierOf(body) === null).reduce((sum, { name }) => sum + loads.get(name)!.mass, 0);
    return { frame: Math.max(whole - onFrame, whole * LIGHTEST_FRAME), parts };
}
