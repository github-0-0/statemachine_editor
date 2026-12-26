// The size of the board and its grid, in px at 100%.
import type { Point, Size } from "./types.ts";

export const GRID = 20;
export const BOARD_SIZE: Size = [3200, 3900]; // also in g.css

const snapValue = (value: number) => Math.round(value / GRID) * GRID;
export const snap = ([x, y]: Point): Point => [snapValue(x), snapValue(y)];

// Moves a point that is off the board to its nearest edge, leaving room for something of this size.
export function keepOnBoard([x, y]: Point, [width, height]: Size = [0, 0]): Point {
    const [boardWidth, boardHeight] = BOARD_SIZE;
    return [Math.min(boardWidth - width, Math.max(0, x)), Math.min(boardHeight - height, Math.max(0, y))];
}
