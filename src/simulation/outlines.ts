// The outside of a piece as the soft wheels of an intake feel it: round shapes are exactly round here, unlike those of the
// physics engine, whose corners would make a held piece roll. Pure.
import type { Vector } from "@dimforge/rapier3d-compat";
import { UPRIGHT, type Outline, type Placed } from "../games/game.ts";
import { add, inverse, length, scaled, turned } from "./vectors.ts";

export interface Nearest {
    readonly point: Vector; // on the outside of the piece
    readonly normal: Vector; // out of the piece
    readonly apart: number; // meters to there. Negative for a place inside
}
type Flat = readonly [radius: number, height: number];

const AT_ORIGIN: Vector = { x: 0, y: 0, z: 0 };
const clamped = (value: number, most: number) => Math.min(most, Math.max(-most, value));

/* ---- Shapes that are turned about Y ---- */
interface Edge { readonly start: Flat; readonly end: Flat; readonly out: Flat }

// A line without hollows, from the axis around to the axis.
function edgesOf(line: readonly Flat[]): Edge[] {
    const middle = line.reduce((sum, [, height]) => sum + height / line.length, 0);
    return line.slice(1).map((end, i) => {
        const start = line[i];
        const [along, up] = [end[0] - start[0], end[1] - start[1]];
        const size = Math.hypot(along, up);
        const isOut = up * (0 - start[0]) - along * (middle - start[1]) < 0; // the other side than the middle
        const sign = isOut ? 1 : -1;
        return { start, end, out: [(sign * up) / size, (-sign * along) / size] };
    });
}
const edges = new WeakMap<Outline, readonly Edge[]>();

function nearestOnLine(outline: Outline, line: () => readonly Flat[], place: Flat) {
    if (!edges.has(outline)) edges.set(outline, edgesOf(line()));
    const beyond = ({ start, out }: Edge) => (place[0] - start[0]) * out[0] + (place[1] - start[1]) * out[1];
    const own = edges.get(outline)!;
    const closest = own.reduce((best, edge) => (beyond(edge) > beyond(best) ? edge : best));
    const apart = beyond(closest);
    if (apart <= 0) return { apart, normal: closest.out };
    const gaps = own.map(({ start, end }): Flat => {
        const way: Flat = [end[0] - start[0], end[1] - start[1]];
        const part = Math.min(1, Math.max(0, ((place[0] - start[0]) * way[0] + (place[1] - start[1]) * way[1]) / (way[0] ** 2 + way[1] ** 2)));
        return [place[0] - start[0] - way[0] * part, place[1] - start[1] - way[1] * part];
    });
    const gap = gaps.reduce((best, next) => (Math.hypot(...next) < Math.hypot(...best) ? next : best));
    const size = Math.hypot(...gap);
    return { apart: size, normal: size > 1e-9 ? [gap[0] / size, gap[1] / size] as const : closest.out };
}

/* ---- All shapes ---- */
// `place` is seen from the shape.
function nearestOn(outline: Outline, place: Vector): Omit<Nearest, "point"> {
    switch (outline.shape) {
        case "ball": return { apart: length(place) - outline.radius, normal: scaled(place, 1 / (length(place) || 1)) };
        case "box": {
            const { size, rounding = 0 } = outline;
            const core = { x: size.x / 2 - rounding, y: size.y / 2 - rounding, z: size.z / 2 - rounding };
            const offset = add(place, scaled({ x: clamped(place.x, core.x), y: clamped(place.y, core.y), z: clamped(place.z, core.z) }, -1));
            const far = length(offset);
            if (far > 0) return { apart: far - rounding, normal: scaled(offset, 1 / far) };
            const axis = (["x", "y", "z"] as const).reduce((best, next) => (core[next] - Math.abs(place[next]) < core[best] - Math.abs(place[best]) ? next : best));
            return { apart: Math.abs(place[axis]) - core[axis] - rounding, normal: { ...AT_ORIGIN, [axis]: Math.sign(place[axis]) || 1 } };
        }
        case "cylinder": case "lathe": {
            const line = () => (outline.shape === "lathe" ? outline.line : [-1, 1].flatMap((end): Flat[] =>
                [[end < 0 ? 0 : outline.radius, (end * outline.height) / 2], [end < 0 ? outline.radius : 0, (end * outline.height) / 2]]));
            const radius = Math.hypot(place.x, place.z);
            const [x, z] = radius ? [place.x / radius, place.z / radius] : [1, 0];
            const { apart, normal } = nearestOnLine(outline, line, [radius, place.y]);
            return { apart, normal: { x: x * normal[0], y: normal[1], z: z * normal[0] } };
        }
    }
}

// The nearest place on the outside of a piece.
export function nearestTo(place: Vector, outline: Outline, piece: Placed): Nearest {
    const { at = AT_ORIGIN, turn = UPRIGHT } = outline;
    const inPiece = turned(inverse(piece.rotation), add(place, scaled(piece.position, -1)));
    const { apart, normal } = nearestOn(outline, turned(inverse(turn), add(inPiece, scaled(at, -1))));
    const out = turned(piece.rotation, turned(turn, normal));
    return { apart, normal: out, point: add(place, scaled(out, -apart)) };
}

// How far a shape reaches from the middle of its piece, at most.
export function reachOf(outline: Outline) {
    const { at = AT_ORIGIN } = outline;
    const own = () => {
        switch (outline.shape) {
            case "ball": return outline.radius;
            case "box": return length(outline.size) / 2;
            case "cylinder": return Math.hypot(outline.radius, outline.height / 2);
            case "lathe": return Math.max(...outline.line.map((point) => Math.hypot(...point)));
        }
    };
    return length(at) + own();
}
