export const scale = 20;
export const board = document.getElementById('board');
export const svg = document.getElementById('edges');
export const SVG_NS = "http://www.w3.org/2000/svg";
export const graphObjects = new Map(); // of the open state machine
export const closedBoards = new Map(); // of the other ones: plain { nodes, arrows, notBlocks } by machine ID
let lastGraphObjectId = 0;
let boardSize = null;

const isInClosedBoard = (id) => [...closedBoards.values()].some((closed) =>
    Object.values(closed).some((objects) => objects.some((object) => object.id === id)));

export function registerGraphObject(object, prefix, requestedId = null) {
    let id = requestedId;
    while (!id || (!requestedId && (graphObjects.has(id) || isInClosedBoard(id)))) id = `${prefix}-${++lastGraphObjectId}`;
    if (graphObjects.has(id)) {
        throw new Error(`Duplicate graph object ID: ${id}`);
    }
    object.id = id;
    graphObjects.set(id, object);
    return id;
}

export function cloneTemplate(id) {
    const tpl = document.getElementById(id);
    if (!tpl) {
        throw new Error(`Missing HTML template: #${id}`);
    }
    return tpl.content.cloneNode(true);
}
export function snap(point) {
    return [
        Math.round(point[0] / scale) * scale,
        Math.round(point[1] / scale) * scale
    ];
}

// Read once, because it never changes. From the style, because offsetWidth is 0 while the board is hidden.
export function getBoardSize() {
    boardSize ??= ["width", "height"].map((side) => parseFloat(getComputedStyle(board)[side]));
    return boardSize;
}

// Moves a point that is off the board to its nearest edge, leaving room for something of this size.
export function keepOnBoard(point, size = [0, 0]) {
    const limits = getBoardSize();
    return point.map((value, i) => Math.min(limits[i] - size[i], Math.max(0, value)));
}
