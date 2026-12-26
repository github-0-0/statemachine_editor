// The size of the board and its grid, in px at 100%.
export const GRID = 20;
export const BOARD_SIZE = [3200, 3900]; // also in g.css

export const snap = (point) => point.map((value) => Math.round(value / GRID) * GRID);

// Moves a point that is off the board to its nearest edge, leaving room for something of this size.
export const keepOnBoard = (point, size = [0, 0]) =>
    point.map((value, axis) => Math.min(BOARD_SIZE[axis] - size[axis], Math.max(0, value)));
