// The Organize button: tidies the board of the open state machine. src/layout/ works out where everything goes.
import * as boards from "../core/boards.js";
import { changed } from "../core/changes.js";
import { isDefaultState } from "../core/default-state.js";
import { BOARD_SIZE, GRID } from "../core/grid.js";
import { planLayout } from "../layout/organize.js";
import { showBanner } from "../ui/banner.js";
import { drawnArrows, graphObjects, isNode } from "./board.js";
import { isSelectable } from "./selection.js";
import { frameBoard } from "./viewport.js";
import { cancelConnecting } from "./waiting.js";

const NOT_TAB_REACH = 2; // squares it sticks out of its trigger
const START_REACH = 3;   // squares for the START label beside the default state
const NOT_BLOCK_WIDTH = 4;

// What the layout needs to know about a node or NOT block, in squares.
function describe(object) {
    if (!isNode(object)) return { id: object.id, kind: "not", width: NOT_BLOCK_WIDTH, left: 2, right: 2 };
    const width = object.size[0] / GRID;
    const reach = (side) => width / 2 + (object.notSide === side ? NOT_TAB_REACH : 0);
    const label = isDefaultState(object.data) ? START_REACH : 0;
    return { id: object.id, kind: object.data.kind, width, left: reach("left") + label, right: reach("right") };
}

export function organizeBoard() {
    const arrows = drawnArrows();
    const items = [...graphObjects.values()].filter(isSelectable);
    if (!items.length) return;

    const start = items.find((item) => isNode(item) && isDefaultState(item.data));
    const boardSize = BOARD_SIZE.map((length) => Math.floor(length / GRID));
    const plan = planLayout(items.map(describe),
        arrows.map(({ id, startNodeId, endNodeId }) => ({ id, from: startNodeId, to: endNodeId })), start?.id, boardSize);
    if (!plan) return showBanner("There is not enough room on the board to organize this state machine.");

    cancelConnecting(); // the waiting arrow would stay where its node was
    const [offsetX, offsetY] = [plan.width, plan.height].map((length, i) => Math.floor((boardSize[i] - length) / 2));
    const toBoard = ([x, y]) => [(x + offsetX) * GRID, (y + offsetY) * GRID];
    boards.move([
        ...items.map(({ id }) => [id, { position: toBoard(plan.positions.get(id)) }]),
        ...arrows.map(({ id }) => [id, { waypoints: plan.waypoints.get(id).map(toBoard) }]),
    ]);
    changed();
    frameBoard();
}
