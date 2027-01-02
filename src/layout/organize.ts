// Works out a tidy board: paths go down, a state and a trigger in turn. Pure: no board here, so Node can test it.
import type { BoardChanges } from "../core/boards.ts";
import { BOARD_SIZE, GRID } from "../core/grid.ts";
import type { ArrowData, Point, Side, Size } from "../core/types.ts";
import { placeInGrid, type GridArrow } from "./grid.ts";
import { drawPlan, type LayoutNode, type Plan } from "./routes.ts";

const ROW_HEIGHT = 5; // squares, with the usual gap
const FEWEST_ROWS = 6;
const NOT_TAB_REACH = 2; // squares it sticks out of its trigger
const NOT_BLOCK_WIDTH = 4;

// Sizes are in squares, see drawPlan(). `startId` is the node to begin with. Returns null if there is no room on a board
// of this size.
export function planLayout(nodes: readonly LayoutNode[], arrows: readonly GridArrow[], startId: string | undefined, [boardWidth, boardHeight]: Size): Plan | null {
    // An even number, so that states stay beside states where a long path goes on at the top.
    let maxRows = Math.floor(boardHeight / ROW_HEIGHT / 2) * 2;
    for (; maxRows >= FEWEST_ROWS; maxRows -= 2) {
        const plan = drawPlan(nodes, arrows, placeInGrid(nodes, arrows, startId, maxRows));
        if (plan.width > boardWidth) return null; // fewer rows would only make it wider
        if (plan.height <= boardHeight) return plan;
    }
    return null;
}

// What the layout needs to know about a node or NOT block. The width is in px.
export function layoutNode(id: string, kind: "state" | "trigger", widthPx: number, notSide: Side | null): LayoutNode {
    const width = widthPx / GRID;
    const reach = (side: Side) => width / 2 + (notSide === side ? NOT_TAB_REACH : 0);
    return { id, kind, width, left: reach("left"), right: reach("right") };
}
export const layoutNotBlock = (id: string): LayoutNode => ({ id, kind: "not", width: NOT_BLOCK_WIDTH, left: 2, right: 2 });

// The new places of everything on a board, in its middle, as changes for boards.move(). Null if there is no room.
export function organizedPlaces(nodes: readonly LayoutNode[], arrows: readonly ArrowData[], startId: string | undefined): [id: string, BoardChanges][] | null {
    const [boardWidth, boardHeight] = BOARD_SIZE.map((length) => Math.floor(length / GRID));
    const plan = planLayout(nodes, arrows.map(({ id, startNodeId, endNodeId }) => ({ id, from: startNodeId, to: endNodeId })), startId, [boardWidth, boardHeight]);
    if (!plan) return null;
    const offsetX = Math.floor((boardWidth - plan.width) / 2);
    const offsetY = Math.floor((boardHeight - plan.height) / 2);
    const toBoard = ([x, y]: Point): Point => [(x + offsetX) * GRID, (y + offsetY) * GRID];
    return [
        ...nodes.map(({ id }): [string, BoardChanges] => [id, { position: toBoard(plan.positions.get(id)!) }]),
        ...arrows.map(({ id }): [string, BoardChanges] => [id, { waypoints: plan.waypoints.get(id)!.map(toBoard) }]),
    ];
}
