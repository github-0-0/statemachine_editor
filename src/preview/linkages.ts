// Moves the parts of a linkage together, such as the links of a 4-bar. Its parts form a loop: one mate, which holds no
// part by itself, connects the last one back to the others. Whatever part a subsystem moves, the others have to go where
// that mate still fits.
//
// There is no formula for every linkage, so this searches: it goes away from the exported pose in small steps, and
// corrects the other parts after each one. That also keeps to the side that the linkage is assembled on.
import { Quaternion, Vector3, type Matrix4 } from "../../vendor/three/three.module.js";
import type { Linkage, Loop, Part } from "./types.ts";

type Limits = readonly [min: number, max: number];
type Values = ReadonlyMap<string, number>;
// How far a part is from its place in the exported pose. Null is the frame.
type Displace = (name: string | null, values: Values) => Matrix4;

// The other parts' values, for one value of the part that drives.
interface Station {
    readonly value: number;
    readonly others: readonly number[];
}
// Everywhere that a linkage can go if one part drives it.
interface Travel {
    readonly up: readonly Station[]; // away from the exported pose, which is the first in both
    readonly down: readonly Station[];
    readonly limits: Limits | null;
}

const TURN = 2 * Math.PI;
const STEP = { rotational: Math.PI / 90, linear: 0.005 };
const SMALLEST = 1 / 1024; // of a step, where the search for the end of the travel stops
const MAX_STATIONS = 2000;
const MAX_JUMP = 0.5; // meters or radians. More in one step means that it went to the other side.
const TOLERANCE = 1e-4; // how badly a mate may fit, in meters or radians. Exports are rounded.
const CORRECTIONS = 20;
const NUDGE = 1e-6;

const placeInB = new Vector3();
const turnOfB = new Quaternion();

// How badly the mates that close the loops fit. All zero in the exported pose.
function misfit(loops: readonly Loop[], values: Values, displace: Displace) {
    return loops.flatMap(({ parts: [a, b], point, lockedSlides, lockedTurns }) => {
        const between = displace(a, values).invert().multiply(displace(b, values));
        const gap = placeInB.fromArray(point).applyMatrix4(between).toArray().map((n, axis) => n - point[axis]);
        const { x, y, z } = turnOfB.setFromRotationMatrix(between);
        const along = (axis: readonly number[], vector: readonly number[]) => axis.reduce((sum, n, index) => sum + n * vector[index], 0);
        return [...lockedSlides.map((axis) => along(axis, gap)), ...lockedTurns.map((axis) => 2 * along(axis, [x, y, z]))];
    });
}

// Finds the numbers by which to multiply the columns, so that their sum comes closest to `target`.
function fitColumns(columns: readonly (readonly number[])[], target: readonly number[]) {
    const dot = (a: readonly number[], b: readonly number[]) => a.reduce((sum, n, index) => sum + n * b[index], 0);
    // The tiny addition keeps this solvable if the columns depend on each other.
    const rows = columns.map((column, row) => [...columns.map((other, index) => dot(column, other) + (row === index ? 1e-12 : 0)), dot(column, target)]);
    for (const at of rows.keys()) {
        const best = rows.reduce((found, row, index) => (index > at && Math.abs(row[at]) > Math.abs(rows[found][at]) ? index : found), at);
        [rows[at], rows[best]] = [rows[best], rows[at]];
        for (const [index, row] of rows.entries()) {
            if (index === at) continue;
            const factor = row[at] / rows[at][at];
            rows[index] = row.map((n, column) => n - factor * rows[at][column]);
        }
    }
    return rows.map((row, index) => row.at(-1)! / row[index]);
}

function createLinkage(names: readonly string[], loops: readonly Loop[], parts: ReadonlyMap<string, Part>, displace: Displace): Linkage {
    const jointOf = (name: string) => parts.get(name)!.joint;
    const othersOf = (driver: string) => names.filter((name) => name !== driver);

    // Corrects a guess until the loops are closed. Returns null if they cannot be.
    function close(driver: string, value: number, guess: readonly number[]) {
        const others = othersOf(driver);
        const misfitAt = (at: readonly number[]) => misfit(loops, new Map([[driver, value], ...others.map((name, index) => [name, at[index]] as const)]), displace);
        let at = guess;
        let error = misfitAt(at);
        for (let count = 0; count < CORRECTIONS && others.length; count++) {
            const columns = at.map((_, moved) => misfitAt(at.map((n, index) => (index === moved ? n + NUDGE : n))).map((n, row) => (n - error[row]) / NUDGE));
            const change = fitColumns(columns, error);
            at = at.map((n, index) => n - change[index]);
            error = misfitAt(at);
            if (Math.hypot(...change) < 1e-9) break;
        }
        const isClose = at.every((n, index) => Math.abs(n - guess[index]) < MAX_JUMP);
        return isClose && Math.hypot(...error) < TOLERANCE ? at : null;
    }

    const isAllowed = (driver: string, others: readonly number[]) => othersOf(driver).every((name, index) => {
        const [min, max] = jointOf(name).limits ?? [-Infinity, Infinity];
        return others[index] > min - TOLERANCE && others[index] < max + TOLERANCE;
    });

    // Goes one way until the linkage locks, a part is at its limit, or the driving part is back where it was.
    function explore(driver: string, way: 1 | -1) {
        const { motion, limits } = jointOf(driver);
        const own = Math.max(0, limits ? way * limits[way === 1 ? 1 : 0] : Infinity);
        const end = Math.min(own, motion === "rotational" ? TURN : Infinity);
        const stations: Station[] = [{ value: 0, others: othersOf(driver).map(() => 0) }];
        const full = STEP[motion!];
        let step = full;
        while (stations.length < MAX_STATIONS && step >= full * SMALLEST) {
            const last = stations.at(-1)!;
            const left = end - Math.abs(last.value);
            if (left <= 0) return { stations, isOpen: own === Infinity };
            const value = left <= step ? way * end : last.value + way * step;
            const before = stations.at(-2);
            const guess = before ? last.others.map((n, index) => n + (n - before.others[index]) * (value - last.value) / (last.value - before.value)) : last.others;
            const others = close(driver, value, guess);
            if (others && isAllowed(driver, others)) stations.push({ value, others });
            else step /= 4;
        }
        return { stations, isOpen: false };
    }

    function travelOf(driver: string): Travel {
        const [up, down] = [explore(driver, 1), explore(driver, -1)];
        const limits = [down.isOpen ? -Infinity : down.stations.at(-1)!.value, up.isOpen ? Infinity : up.stations.at(-1)!.value] as const;
        return { up: up.stations, down: down.stations, limits: up.isOpen && down.isOpen ? null : limits };
    }

    const travels = new Map(names.map((name) => [name, travelOf(name)]));

    function pose(driver: string, wanted: number): Values {
        const { up, down, limits } = travels.get(driver)!;
        // A crank that turns all the way is in the same place after each turn.
        const isCrank = !limits && jointOf(driver).motion === "rotational";
        const value = isCrank ? ((wanted % TURN) + TURN) % TURN : wanted;
        const stations = value < 0 ? down : up;
        const after = stations.findIndex((station) => Math.abs(station.value) >= Math.abs(value));
        const next = stations.at(after)!; // the last one, if the value is past the end
        const before = stations[after - 1] ?? next;
        const share = after > 0 ? (value - before.value) / (next.value - before.value) : 0;
        const between = before.others.map((n, index) => n + (next.others[index] - n) * share);
        const others = after < 0 ? next.others : close(driver, value, between) ?? between;
        return new Map([[driver, after < 0 ? next.value : value], ...othersOf(driver).map((name, index) => [name, others[index]] as const)]);
    }

    return { parts: new Map(names.map((name) => [name, parts.get(name)!])), pose, limitsOf: (name) => travels.get(name)!.limits };
}

// The joints between two parts. Those further inside, which carry both, do not change the loop.
function jointsBetween([a, b]: Loop["parts"], parts: ReadonlyMap<string, Part>) {
    const pathOf = (name: string | null) => {
        const path: string[] = [];
        for (let at = name; at; at = parts.get(at)!.joint.parent ?? null) path.push(at);
        return path;
    };
    const [pathA, pathB] = [pathOf(a), pathOf(b)];
    return [...pathA.filter((name) => !pathB.includes(name)), ...pathB.filter((name) => !pathA.includes(name))];
}

// Finds what moves together. Loops that share a joint are one linkage. Followers of a relation go with their leader.
export function findLinkages(parts: ReadonlyMap<string, Part>, loops: readonly Loop[], displace: Displace): Linkage[] {
    const leaderOf = (part: Part): Part => (part.leader ? leaderOf(part.leader) : part);
    let groups: { names: string[]; loops: Loop[] }[] = [];
    for (const loop of loops) {
        const leaders = jointsBetween(loop.parts, parts).map((name) => leaderOf(parts.get(name)!).joint).filter(({ motion }) => motion);
        const names = leaders.map(({ name }) => name);
        const shared = groups.filter((group) => group.names.some((name) => names.includes(name)));
        const merged = { names: [...new Set([...shared.flatMap((group) => group.names), ...names])], loops: [...shared.flatMap((group) => group.loops), loop] };
        if (names.length) groups = [...groups.filter((group) => !shared.includes(group)), merged];
    }
    return groups.map((group) => createLinkage(group.names, group.loops, parts, displace));
}
