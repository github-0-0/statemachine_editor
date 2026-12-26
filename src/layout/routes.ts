// The second half of "Organize": turns rows and columns into positions, and leads the arrows between the nodes.
// Pure: no board here. Sizes are in squares of the grid.
//
// An arrow to the next row bends once, in the gap between the two. Any other arrow goes along a lane: straight up or down
// between two columns, or through empty places of a column. Sideways parts in one gap that would lie over each other get
// tracks of their own, and only then the gap grows.
import type { Point, Side } from "../core/types.ts";
import type { Cell, GridArrow, GridNode } from "./grid.ts";

// `left` and `right` are the squares that a node needs on each side of its middle. `width` is its own width.
export interface LayoutNode extends GridNode {
    readonly width: number;
    readonly left: number;
    readonly right: number;
}
export interface Plan {
    readonly positions: ReadonlyMap<string, Point>; // the top left corner of each node
    readonly waypoints: ReadonlyMap<string, readonly Point[]>; // of each arrow
    readonly width: number;
    readonly height: number;
}
type Places = ReadonlyMap<string, Cell>;

// The rows or squares from `start` to `end`.
interface Range {
    readonly start: number;
    readonly end: number;
}
// An arrow with the gaps that it leaves and arrives through.
interface Route extends GridArrow, Range {
    readonly fromColumn: number;
    readonly toColumn: number;
    readonly exit: number;
    readonly entry: number;
}
// Gutter n is left of column n.
type Lane = { readonly column: number; readonly gutter?: undefined } | { readonly gutter: number; readonly column?: undefined };
// The sideways part of an arrow in a gap. `up` and `down` are where the arrow goes on from there.
interface Bend extends Range {
    readonly arrow: Route;
    readonly gap: number;
    readonly from: number;
    readonly to: number;
    readonly up: readonly number[];
    readonly down: readonly number[];
    track: number; // from 1 at the top of the gap
}

const GAP = 2; // free squares between two nodes, above and beside each other
const NODE_HEIGHT = 3;

// Arrows with the same start or the same end can share a line without being mistaken for each other.
const canShare = (a: GridArrow, b: GridArrow) => a.from === b.from || a.to === b.to;
const canAllShare = (arrows: readonly GridArrow[]) => arrows.every((a, i) => arrows.slice(i + 1).every((b) => canShare(a, b)));
const overlap = (a: Range, b: Range) => a.start <= b.end && b.start <= a.end;

// The gap above row n is gap n. An arrow leaves through the gap below its start, and arrives through the one above its end.
function describe(arrow: GridArrow, places: Places): Route {
    const [from, to] = [places.get(arrow.from)!, places.get(arrow.to)!];
    const [exit, entry] = [from.row + 1, to.row];
    return { ...arrow, fromColumn: from.column, toColumn: to.column, exit, entry, start: Math.min(exit, entry), end: Math.max(exit, entry) };
}

// Chooses the lane of each arrow that needs one.
function chooseLanes(arrows: readonly Route[], places: Places) {
    const columnCount = Math.max(0, ...[...places.values()].map(({ column }) => column + 1));
    // The arrows in each place, or null for a node.
    const taken = new Map<string, Route[] | null>([...places.values()].map(({ row, column }) => [`${column} ${row}`, null]));
    const direct = arrows.filter(({ exit, entry }) => exit === entry);
    const rowsOf = ({ exit, entry }: Route) => Array.from({ length: Math.max(0, entry - exit) }, (_, i) => exit + i);
    const isFree = (arrow: Route, column: number) => arrow.exit < arrow.entry && rowsOf(arrow).every((row) => {
        const there = taken.get(`${column} ${row}`);
        return there === undefined || there?.every((other) => canShare(arrow, other));
    });
    const lanes = new Map<string, Lane>();
    for (const arrow of arrows.filter(({ exit, entry }) => exit !== entry)) {
        const { fromColumn, toColumn, start, end } = arrow;
        const options: (Lane & { cost: number })[] = [fromColumn, toColumn].filter((column) => isFree(arrow, column))
            .map((column) => ({ column, cost: Math.abs(fromColumn - toColumn) }));
        for (let gutter = 0; gutter <= columnCount; gutter++) {
            const crossed = direct.filter((other) => other.exit >= start && other.exit <= end
                && (other.fromColumn < gutter) !== (other.toColumn < gutter)).length;
            const distance = Math.abs(fromColumn - gutter + 0.5) + Math.abs(toColumn - gutter + 0.5);
            options.push({ gutter, cost: distance + crossed / 2 });
        }
        const { cost: _, ...lane } = options.reduce((best, option) => (option.cost < best.cost ? option : best));
        lanes.set(arrow.id, lane);
        if ("column" in lane) for (const row of rowsOf(arrow)) {
            const key = `${lane.column} ${row}`;
            taken.set(key, [...(taken.get(key) ?? []), arrow]);
        }
    }
    return lanes;
}

// Puts the lanes of one gutter side by side. The shortest ones are next to the column they serve, so fewer arrows cross.
function arrangeGutter(arrows: readonly Route[], gutter: number) {
    const sides: Record<Side, Route[][]> = { left: [], right: [] }; // of the gutter: a list of slots from that side, each with its arrows
    for (const arrow of [...arrows].sort((a, b) => (a.end - a.start) - (b.end - b.start))) {
        const slots = sides[Math.min(arrow.fromColumn, arrow.toColumn) >= gutter ? "right" : "left"];
        const fits = (slot: Route[]) => slot.every((other) => !overlap(arrow, other) || canShare(arrow, other));
        const slot = slots.find(fits);
        if (slot) slot.push(arrow);
        else slots.push([arrow]);
    }
    return [...sides.left, ...sides.right.reverse()];
}

// The middle of each column, and of the lane of each arrow that has one.
function findX(nodes: readonly LayoutNode[], places: Places, arrows: readonly Route[], lanes: ReadonlyMap<string, Lane>) {
    const columnCount = Math.max(0, ...[...places.values()].map(({ column }) => column + 1));
    const middles: number[] = [];
    const laneX = new Map<string, number>();
    let edge = 0; // the right edge of the last column
    for (let column = 0; column <= columnCount; column++) {
        const slots = arrangeGutter(arrows.filter(({ id }) => lanes.get(id)?.gutter === column), column);
        slots.forEach((slot, index) => slot.forEach(({ id }) => laneX.set(id, edge + index + 1)));
        const inColumn = nodes.filter(({ id }) => places.get(id)!.column === column);
        const reach = (side: Side) => Math.max(0, ...inColumn.map((node) => node[side]));
        const isOutside = column === 0 || column === columnCount;
        middles.push(edge + Math.max(isOutside ? 1 : GAP, slots.length + 1) + reach("left"));
        edge = middles[column] + reach("right");
    }
    for (const { id } of arrows) {
        const column = lanes.get(id)?.column;
        if (column !== undefined) laneX.set(id, middles[column]);
    }
    return { middles, laneX, width: edge };
}

// The sideways parts of all arrows, from one x to another in a gap.
function listBends(arrows: readonly Route[], middles: readonly number[], laneX: ReadonlyMap<string, number>) {
    const bend = (arrow: Route, gap: number, from: number, to: number, up: number[], down: number[]): Bend[] =>
        (from === to ? [] : [{ arrow, gap, from, to, start: Math.min(from, to), end: Math.max(from, to), up, down, track: 0 }]);
    return arrows.flatMap((arrow) => {
        const { exit, entry } = arrow;
        const [from, to] = [middles[arrow.fromColumn], middles[arrow.toColumn]];
        if (exit === entry) return bend(arrow, exit, from, to, [from], [to]);
        const lane = laneX.get(arrow.id)!;
        if (exit < entry) return [...bend(arrow, exit, from, lane, [from], [lane]), ...bend(arrow, entry, lane, to, [lane], [to])];
        return [...bend(arrow, exit, from, lane, [from, lane], []), ...bend(arrow, entry, lane, to, [], [lane, to])];
    });
}

// Gives each bend in one gap a track, from 1 at the top. Where one arrow comes from above and another goes on below, the
// first must turn away before the second one gets there, or they would look connected.
function assignTracks(bends: readonly Bend[]) {
    const mustBeAbove = (a: Bend, b: Bend) => !canShare(a.arrow, b.arrow) && a.up.some((x) => b.down.includes(x));
    let left = [...bends];
    let count = 0;
    while (left.length) {
        const ready = left.filter((bend) => !left.some((other) => mustBeAbove(other, bend)));
        const track: (Range & { members: Bend[] })[] = []; // sets of bends that touch each other
        for (const bend of ready.length ? ready : left.slice(0, 1)) { // two that both must be above the other: rare, so either
            const touched = track.filter((set) => overlap(set, bend));
            const members = [...touched.flatMap((set) => set.members), bend];
            if (!canAllShare(members.map(({ arrow }) => arrow))) continue;
            for (const set of touched) track.splice(track.indexOf(set), 1);
            track.push({ members, start: Math.min(...members.map(({ start }) => start)), end: Math.max(...members.map(({ end }) => end)) });
        }
        count++;
        const placed = new Set(track.flatMap(({ members }) => members));
        for (const bend of placed) bend.track = count;
        left = left.filter((bend) => !placed.has(bend));
    }
    return count;
}

// Drops the corners that an arrow has without waypoints, and points on a straight line.
function onlyNeeded(points: readonly Point[], start: Point, end: Point) {
    const path = [start];
    for (const point of [...points, end]) {
        const [last, before] = [path.at(-1)!, path.at(-2)];
        if (point.every((value, i) => value === last[i])) continue;
        if (before && [0, 1].some((i) => before[i] === last[i] && last[i] === point[i])) path.pop();
        path.push(point);
    }
    return path.filter((point) => point !== start && point.some((value, i) => value !== end[i]));
}

export function drawPlan(nodes: readonly LayoutNode[], allArrows: readonly GridArrow[], places: Places): Plan {
    const arrows = allArrows.map((arrow) => describe(arrow, places));
    const lanes = chooseLanes(arrows, places);
    const { middles, laneX, width } = findX(nodes, places, arrows, lanes);
    const bends = listBends(arrows, middles, laneX);

    const rowCount = Math.max(0, ...[...places.values()].map(({ row }) => row + 1));
    const tops: number[] = [];
    const gapTops: number[] = [];
    let height = 0;
    for (let row = 0; row <= rowCount; row++) {
        const tracks = assignTracks(bends.filter(({ gap }) => gap === row));
        gapTops.push(height);
        height += Math.max(row === 0 || row === rowCount ? 1 : GAP, tracks + 1);
        tops.push(height);
        if (row < rowCount) height += NODE_HEIGHT;
    }

    const positions = new Map<string, Point>(nodes.map(({ id, width: own }) => {
        const { row, column } = places.get(id)!;
        return [id, [middles[column] - own / 2, tops[row]]];
    }));
    const waypoints = new Map(arrows.map((arrow) => {
        const corners = bends.filter((bend) => bend.arrow === arrow).flatMap(({ gap, track, from, to }): Point[] => {
            const y = gapTops[gap] + track;
            return [[from, y], [to, y]];
        });
        const start: Point = [middles[arrow.fromColumn], gapTops[arrow.exit] + 1];
        const end: Point = [middles[arrow.toColumn], tops[arrow.entry] - 1];
        return [arrow.id, onlyNeeded(corners, start, end)];
    }));
    return { positions, waypoints, width, height };
}
