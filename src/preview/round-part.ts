// Finds the roller in a mesh that the user clicked: its axis, radius and width. Pure.
import type { Vector } from "@dimforge/rapier3d-compat";
import { add, cross, dot, length, normalized, scaled } from "../simulation/vectors.ts";

export interface RoundPart {
    readonly position: Vector;
    readonly axis: Vector;
    readonly radius: number;
    readonly width: number;
}

const SECTORS = 12; // in which the outline is compared
const ROUNDNESS = 0.9; // of a sector's radius to the largest one. A hexagon has 0.87, but its corners are in every second sector
const TURNS = 24; // directions that are tried in each round of the search

const pointsOf = (vertices: ArrayLike<number>) => Array.from({ length: vertices.length / 3 }, (_, i): Vector => ({ x: vertices[3 * i], y: vertices[3 * i + 1], z: vertices[3 * i + 2] }));

function rangeOf(points: readonly Vector[], direction: Vector) {
    let [low, high] = [Infinity, -Infinity];
    for (const point of points) {
        const along = dot(point, direction);
        if (along < low) low = along;
        if (along > high) high = along;
    }
    return { middle: (low + high) / 2, size: high - low };
}

// Two directions that are square to an axis and to each other.
function acrossOf(axis: Vector): readonly [Vector, Vector] {
    const other = Math.abs(axis.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const first = normalized(cross(axis, other));
    return [first, cross(axis, first)];
}

// The round part about this axis, and how round it is.
function about(points: readonly Vector[], axis: Vector) {
    const across = acrossOf(axis);
    const along = rangeOf(points, axis);
    const position = across.reduce((sum, direction) => add(sum, scaled(direction, rangeOf(points, direction).middle)), scaled(axis, along.middle));
    const radii = new Array<number>(SECTORS).fill(0);
    for (const point of points) {
        const offset = add(point, scaled(position, -1));
        const [a, b] = across.map((direction) => dot(offset, direction));
        const sector = Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * SECTORS);
        radii[sector] = Math.max(radii[sector], Math.hypot(a, b));
    }
    const radius = Math.max(...radii);
    return { part: { position, axis, radius, width: along.size }, roundness: Math.min(...radii) / radius };
}

// The direction in which a mesh of a tube or a wheel is round. Starts at the axes of the robot, because most parts have the
// direction of one, and then looks around the best one.
export function roundPartOf(vertices: ArrayLike<number>): RoundPart | null {
    const points = pointsOf(vertices);
    if (!points.length) return null;
    let best = [{ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }].map((axis) => about(points, axis)).reduce((a, b) => (b.roundness > a.roundness ? b : a));
    for (let spread = 0.5; spread > 0.01; spread /= 2) {
        const { axis } = best.part;
        const [first, second] = acrossOf(axis);
        for (let i = 0; i < TURNS; i++) {
            const angle = (i * 2 * Math.PI) / TURNS;
            const next = about(points, normalized(add(axis, add(scaled(first, spread * Math.cos(angle)), scaled(second, spread * Math.sin(angle))))));
            if (next.roundness > best.roundness) best = next;
        }
    }
    const { part, roundness } = best;
    return roundness >= ROUNDNESS && length(part.axis) > 0 && part.width > 0 ? part : null;
}
