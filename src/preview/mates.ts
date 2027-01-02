// Reads the mates.json of a robot folder: the mates of the CAD, with their directions, limits and relations. Pure.
// It is in robot coordinates (X forward, Y left, Z up), in meters and radians. Quaternions are [x, y, z, w].
import type { AxisName, Motion, Unchecked, Vector } from "../core/types.ts";
import { readJson } from "../core/validate.ts";
import type { Follow, Loop, PartMass } from "./types.ts";

export const MATES = "mates.json";
const VERSION = 1;
const TURN = 2 * Math.PI;
const AXES: Readonly<Record<AxisName, Vector>> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const MOTIONS: Readonly<Record<string, Motion>> = { translation: "linear", rotation: "rotational" };

type Quaternion = readonly [x: number, y: number, z: number, w: number];
type Limits = readonly [min: number, max: number];
interface Frame {
    readonly position: Vector;
    readonly quaternion: Quaternion;
}

// How the mate that holds a part lets it move, seen from the part it sits on. Limits are measured from the exported pose.
interface MateMotion {
    readonly motion: Motion | null; // this and `axis` are null if it does not move in exactly one way
    readonly axis: Vector | null; // of length 1
    readonly pivot: Vector | null;
    readonly limits: Limits | null; // an open end is infinite
}
export interface MatedPart extends MateMotion {
    readonly name: string;
    readonly parent: number | null; // the number of another part, or null for the frame
    readonly mass: PartMass | null; // null if the export has no masses
    readonly follows: { readonly part: number; readonly ratio: Follow["ratio"] } | null;
}
export type MatedLoop = Omit<Loop, "parts"> & { readonly parts: readonly [a: number | null, b: number | null] }; // by their numbers
export interface Mates {
    readonly parts: readonly MatedPart[];
    readonly loops: readonly MatedLoop[];
    readonly gaps: readonly string[]; // what the preview cannot show, for the user
}

const NO_MOTION: MateMotion = { motion: null, axis: null, pivot: null, limits: null };

function check(ok: unknown, problem: string): asserts ok {
    if (!ok) throw new Error(`${MATES}: ${problem}`);
}

const isObject = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNumbers = (value: unknown, length: number) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

function readFrame(value: Unchecked, place: string): Frame {
    const isFrame = isObject(value) && isNumbers(value.position, 3) && isNumbers(value.quaternion, 4) && Math.hypot(...value.quaternion) > 0;
    check(isFrame, `${place} needs a position and a quaternion`);
    const length = Math.hypot(...value.quaternion);
    return { position: value.position, quaternion: value.quaternion.map((n: number) => n / length) };
}

const add = ([a, b, c]: Vector, [x, y, z]: Vector): Vector => [a + x, b + y, c + z];
const scaled = ([x, y, z]: Vector, factor: number): Vector => [x * factor, y * factor, z * factor];
const dot = ([a, b, c]: Vector, [x, y, z]: Vector) => a * x + b * y + c * z;
const cross = ([a, b, c]: Vector, [x, y, z]: Vector): Vector => [b * z - c * y, c * x - a * z, a * y - b * x];

function rotate(vector: Vector, [x, y, z, w]: Quaternion): Vector {
    const across = scaled(cross([x, y, z], vector), 2);
    return add(add(vector, scaled(across, w)), cross([x, y, z], across));
}

function multiply([ax, ay, az, aw]: Quaternion, [bx, by, bz, bw]: Quaternion): Quaternion {
    const [x, y, z] = add(add(scaled([bx, by, bz], aw), scaled([ax, ay, az], bw)), cross([ax, ay, az], [bx, by, bz]));
    return [x, y, z, aw * bw - dot([ax, ay, az], [bx, by, bz])];
}

// Where a frame is, if it is given in the coordinates of `outer`.
const inside = (outer: Frame, inner: Frame): Frame => ({
    position: add(outer.position, rotate(inner.position, outer.quaternion)),
    quaternion: multiply(outer.quaternion, inner.quaternion),
});

// How far the exported pose is from the mate's zero, where the frames of both sides are in the same place.
function valueInPose(motion: Motion, axis: Vector, [from, to]: readonly Frame[], limits: Limits) {
    if (motion === "linear") return dot(axis, add(to.position, scaled(from.position, -1)));
    const [x, y, z, w] = from.quaternion;
    const [turnX, turnY, turnZ, turnW] = multiply(to.quaternion, [-x, -y, -z, w]);
    const angle = 2 * Math.atan2(dot(axis, [turnX, turnY, turnZ]), turnW);
    // The angle is only known up to whole turns.
    return [angle, angle - TURN, angle + TURN].find((value) => value >= limits[0] && value <= limits[1]) ?? Math.atan2(Math.sin(angle), Math.cos(angle));
}

function readLimits(limits: Unchecked, place: string): Limits | null {
    if (limits === null || limits === undefined) return null;
    const isEnd = (end: unknown) => end === null || Number.isFinite(end);
    check(Array.isArray(limits) && limits.length === 2 && limits.every(isEnd), `${place}: limits must be two numbers, or null for an open end`);
    const [min, max] = [limits[0] ?? -Infinity, limits[1] ?? Infinity];
    check(min <= max, `${place}: the lower limit is above the upper one`);
    return min === -Infinity && max === Infinity ? null : [min, max];
}

function readMass({ name, inertial, partsWithoutMass = [] }: Unchecked, units: Unchecked): PartMass | null {
    if (inertial === undefined) return null;
    const place = `the mass of body "${name}"`;
    check(Array.isArray(partsWithoutMass), `${place}: partsWithoutMass must be a list`);
    const unweighed = partsWithoutMass.map(String);
    if (inertial === null) return { kilograms: 0, center: [0, 0, 0], inertia: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], unweighed };
    check(units.mass === "kilogram", "the unit of masses must be kilogram");
    const { mass, centerOfMassInRobot: center, inertia } = inertial;
    const isMatrix = Array.isArray(inertia) && inertia.length === 3 && inertia.every((row) => isNumbers(row, 3));
    check(Number.isFinite(mass) && mass > 0 && isNumbers(center, 3) && isMatrix, `${place} needs a positive mass, a center and an inertia matrix`);
    return { kilograms: mass, center, inertia: inertia as unknown as PartMass["inertia"], unweighed };
}

const isMovable = (mate: Unchecked) => Array.isArray(mate.degreesOfFreedom) && mate.degreesOfFreedom.length > 0;

// The mate moves its second body. `isTurnedRound` says that the part is the first one.
function readMate(mate: Unchecked, poses: ReadonlyMap<string, Frame>, isTurnedRound: boolean): MateMotion {
    const place = `mate "${mate.name}"`;
    const frame = readFrame(mate.frameInRobot, place);
    const [freedom, ...others] = mate.degreesOfFreedom ?? [];
    if (!freedom || others.length) return { ...NO_MOTION, pivot: frame.position };
    const motion = MOTIONS[freedom.kind];
    const direction = AXES[freedom.axis as AxisName];
    check(motion && direction, `${place} moves in an unknown way`);
    const axis = rotate(direction, frame.quaternion);
    let limits = readLimits(freedom.limits, place);
    if (limits) {
        check(Array.isArray(mate.frameInBodies) && mate.frameInBodies.length === 2, `${place} needs its frame in both bodies`);
        const sides = mate.frameInBodies.map((side: Unchecked, index: number) => inside(poses.get(mate.bodies[index])!, readFrame(side, place)));
        const zero = valueInPose(motion, axis, sides, limits);
        limits = [limits[0] - zero, limits[1] - zero];
    }
    // Which side counts as the moving one changes the direction, but not the value.
    return { motion, axis: isTurnedRound ? scaled(axis, -1) : axis, pivot: frame.position, limits };
}

// What a mate does not allow between its two bodies.
function readLoop(mate: Unchecked, numberOf: (id: string) => number | null): MatedLoop {
    const place = `mate "${mate.name}"`;
    const { position, quaternion } = readFrame(mate.frameInRobot, place);
    const isFree = (kind: string, axis: string) => mate.degreesOfFreedom.some((freedom: Unchecked) => freedom.kind === kind && freedom.axis === axis);
    const locked = (kind: string) => Object.entries(AXES).filter(([axis]) => !isFree(kind, axis)).map(([, direction]) => rotate(direction, quaternion));
    return {
        parts: [numberOf(mate.bodies[0]), numberOf(mate.bodies[1])],
        point: position, lockedSlides: locked("translation"), lockedTurns: locked("rotation"),
    };
}

// The parts of a loop, and those that carry them.
function carriersOf({ parts: ends }: MatedLoop, parts: readonly Pick<MatedPart, "parent">[]) {
    const found = new Set<number>();
    for (let at of ends) for (; at !== null && !found.has(at); at = parts[at].parent) found.add(at);
    return [...found];
}

// Limits of a part, for the one that it follows.
function limitsForLeader(limits: Limits | null, ratio: number): Limits {
    const [min, max] = limits ?? [-Infinity, Infinity];
    return ratio > 0 ? [min / ratio, max / ratio] : [max / ratio, min / ratio];
}

interface Link {
    readonly to: number;
    readonly ratio: number; // how far `to` moves for each meter
}

// Which parts slide together. The one closest to the frame leads all that depend on it, directly or not.
function followLeaders(links: ReadonlyMap<number, readonly Link[]>, depths: readonly number[]) {
    const follows = new Map<number, { part: number; ratio: number }>();
    const isDone = new Set<number>();
    for (const leader of [...links.keys()].sort((a, b) => depths[a] - depths[b])) {
        if (isDone.has(leader)) continue;
        isDone.add(leader);
        const waiting: Link[] = [{ to: leader, ratio: 1 }];
        for (const { to: from, ratio } of waiting) { // grows while it runs
            for (const link of links.get(from) ?? []) {
                if (isDone.has(link.to)) continue;
                isDone.add(link.to);
                const next = { to: link.to, ratio: ratio * link.ratio };
                waiting.push(next);
                follows.set(next.to, { part: leader, ratio: next.ratio });
            }
        }
    }
    return follows;
}

// `files` are the names of the parts' .glb files. The parts are returned in the same order. Throws a message for the user.
export function parseMates(text: string, files: readonly string[]): Mates {
    const contents: Unchecked = readJson(text);
    check(isObject(contents), "It is not a list of mates.");
    const { formatVersion, units, bodies, mates, relations = [] } = contents;
    check(!(formatVersion > VERSION), `It was made for a newer version of this editor (format ${formatVersion}).`);
    check(formatVersion === VERSION, `unknown format version ${JSON.stringify(formatVersion)}`);
    check(units?.length === "meter" && units.angle === "radian", "units must be meter and radian");
    for (const [name, list] of Object.entries({ bodies, mates, relations })) {
        check(Array.isArray(list) && list.every(isObject), `${name} must be a list`);
    }

    const poses = new Map<string, Frame>(bodies.map((body: Unchecked) => [body.id, readFrame(body.poseInRobot, `body "${body.name}"`)]));
    for (const { name, bodies: sides } of mates) {
        check(Array.isArray(sides) && sides.length === 2 && sides.every((id) => poses.has(id)), `mate "${name}" must connect two bodies`);
    }
    const own: Unchecked[] = files.map((file) => {
        const body = bodies.find((other: Unchecked) => other.file === file);
        check(body, `it has no body for ${file}`);
        return body;
    });
    const numberOf = (bodyId: string) => {
        const index = own.findIndex(({ id }) => id === bodyId);
        return index < 0 ? null : index;
    };
    const holders = own.map((body): Unchecked => {
        const mate = mates.find(({ id }: Unchecked) => id === body.parentMate);
        check(mate || !body.parentMate, `the mate of body "${body.name}" is missing`);
        check(!mate || (mate.bodies.includes(body.id) && mate.bodies.includes(body.parent)), `mate "${mate?.name}" does not hold body "${body.name}"`);
        return mate;
    });
    const parts = own.map((body, index) => ({
        name: typeof body.name === "string" && body.name ? body.name : `Part ${index}`,
        parent: numberOf(body.parent),
        mass: readMass(body, units),
        ...(holders[index] ? readMate(holders[index], poses, holders[index].bodies[0] === body.id) : NO_MOTION),
    }));

    const gaps: string[] = [];
    const loops: MatedLoop[] = [];
    for (const mate of mates) {
        if (!isMovable(mate) || holders.includes(mate)) continue;
        const loop = readLoop(mate, numberOf);
        // Such a part has no joint here, so the others could not move either.
        const isLoose = carriersOf(loop, parts).some((index) => isMovable(holders[index] ?? {}) && !parts[index].motion);
        if (isLoose) gaps.push(`"${mate.name}" closes a linkage with a mate that moves in several ways. Its parts move on their own.`);
        else loops.push(loop);
    }
    const links = new Map<number, Link[]>();
    for (const { name, type, mates: ids, ratio } of relations) {
        const [first, second] = [ids?.[0], ids?.[1]].map((id) => holders.findIndex((mate) => mate && mate.id === id));
        const isLinear = type === "linear" && [first, second].every((index) => parts[index]?.motion === "linear");
        if (!isLinear || first === second || !Number.isFinite(ratio) || ratio === 0) {
            gaps.push(`The relation "${name}" is not supported. Its parts move on their own.`);
            continue;
        }
        links.set(first, [...links.get(first) ?? [], { to: second, ratio }]);
        links.set(second, [...links.get(second) ?? [], { to: first, ratio: 1 / ratio }]);
    }
    const depthOf = (index: number, seen: readonly number[] = []): number => {
        const { parent } = parts[index];
        return parent === null || seen.includes(index) ? 0 : 1 + depthOf(parent, [...seen, index]);
    };
    const follows = followLeaders(links, parts.map((_, index) => depthOf(index)));

    return {
        gaps, loops,
        parts: parts.map((part, index) => {
            // A part has to stop when one that follows it does.
            const ends = [...follows].filter(([, { part: leader }]) => leader === index)
                .map(([follower, { ratio }]) => limitsForLeader(parts[follower].limits, ratio));
            const all = [part.limits ?? [-Infinity, Infinity] as const, ...ends];
            const [min, max] = [Math.max(...all.map(([low]) => low)), Math.min(...all.map(([, high]) => high))];
            const isUseful = min <= max && (min > -Infinity || max < Infinity);
            return { ...part, limits: isUseful ? [min, max] as const : part.limits, follows: follows.get(index) ?? null };
        }),
    };
}
