// Works out the path of an arrow from the boxes of its two nodes. No graphics.
import { GRID, keepOnBoard, snap } from "../core/grid.ts";
import type { Box, Point } from "../core/types.ts";

// A straight piece of a path.
type Piece = readonly [from: Point, to: Point];

const LANE_GAP = 40; // px between a lane and its nodes, more than a NOT tab sticks out

const topOf = ({ left, top, width }: Box): Point => [Math.round(left + width / 2), Math.round(top)];
export const bottomOf = ({ left, top, width, height }: Box): Point => [Math.round(left + width / 2), Math.round(top + height)];

// Of two arrows that lead back and forth, one goes around both nodes, so that they stay apart: the one from the lower
// node, or from the right one at the same height. These are the corners of that lane, or an empty list for the other one.
export function laneOf(start: Box, end: Box): Point[] {
    const isLevel = start.top === end.top;
    if (isLevel ? start.left <= end.left : start.top < end.top) return [];

    const left = Math.min(start.left, end.left) - LANE_GAP;
    const right = Math.max(start.left + start.width, end.left + end.width) + LANE_GAP;
    const isRight = start.left + start.width / 2 >= end.left + end.width / 2;
    const fits = (side: number) => keepOnBoard([side, 0])[0] === side;
    const x = (isRight ? [right, left] : [left, right]).find(fits) ?? 0;
    const bottom = start.top + start.height + GRID;
    const top = end.top - GRID * (isLevel ? 2 : 1); // at the same height, the other arrow comes down here too
    return [bottom, top].map((y) => keepOnBoard(snap([x, y])));
}

// The points that a path must go through. It leaves and enters the nodes straight down.
function stopsOf(start: Box, end: Box, corners: readonly Point[]): Point[] {
    const first = snap(bottomOf(start));
    const last = snap(topOf(end));
    return [first, [first[0], first[1] + GRID], ...corners, [last[0], last[1] - GRID], last];
}

// Where a path from one point to another turns from straight to diagonal, or null if it need not turn.
function bendBetween(first: Point, second: Point): Point | null {
    const dx = second[0] - first[0];
    const dy = second[1] - first[1];
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (absX === 0 || absY === 0 || absX === absY) return null;
    return absX > absY
        ? [second[0] - absY * Math.sign(dx), first[1]]
        : [first[0], second[1] - absX * Math.sign(dy)];
}

// The straight pieces between each two stops.
function legsOf(stops: readonly Point[]) {
    return stops.slice(1).map((second, index): Piece[] => {
        const first = stops[index];
        const bend = bendBetween(first, second);
        return bend ? [[first, bend], [bend, second]] : [[first, second]];
    });
}

// All points of the path. `corners` are the waypoints or the lane.
export function routeOf(start: Box, end: Box, corners: readonly Point[]): Point[] {
    const stops = stopsOf(start, end, corners);
    return [stops[0], ...legsOf(stops).flat().map(([, to]) => to)];
}

function squaredDistance([x, y]: Point, [[ax, ay], [bx, by]]: Piece) {
    const [vx, vy] = [bx - ax, by - ay];
    const squaredLength = vx * vx + vy * vy;
    const share = squaredLength === 0 ? 0 : ((x - ax) * vx + (y - ay) * vy) / squaredLength;
    const onPiece = Math.max(0, Math.min(1, share));
    return (x - ax - onPiece * vx) ** 2 + (y - ay - onPiece * vy) ** 2;
}

// Where in the list a new waypoint at this point belongs.
export function waypointIndex(start: Box, end: Box, waypoints: readonly Point[], point: Point) {
    const distances = legsOf(stopsOf(start, end, waypoints)).map((pieces) =>
        Math.min(...pieces.map((piece) => squaredDistance(point, piece))));
    const closest = distances.indexOf(Math.min(...distances));
    return Math.max(0, Math.min(waypoints.length, closest - 1)); // the first leg only leaves the node
}
