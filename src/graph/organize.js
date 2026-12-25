// The Organize button: tidies the board of the open state machine. src/layout/ works out where everything goes.
import { changed } from "../core/changes.js";
import { openMachine } from "../core/machines.js";
import { planLayout } from "../layout/organize.js";
import { showBanner } from "../ui/banner.js";
import { Arrow } from "./arrow.js";
import { getBoardSize, graphObjects, scale } from "./board.js";
import { cancelConnecting } from "./connect.js";
import { Node } from "./node.js";
import { NotBlock } from "./not-block.js";
import { fitToScreen } from "./viewport.js";

const NOT_TAB_REACH = 2; // squares it sticks out of its trigger
const START_REACH = 3;   // squares for the START label beside the default state
const NOT_BLOCK_WIDTH = 4;

// What the layout needs to know about a node or NOT block, in squares.
function describe(object) {
    if (object instanceof NotBlock) return { id: object.id, kind: "not", width: NOT_BLOCK_WIDTH, left: 2, right: 2 };
    const width = object.size[0] / scale;
    const reach = (side) => width / 2 + (object.notSide === side ? NOT_TAB_REACH : 0);
    const label = object.entityId === openMachine().defaultStateId ? START_REACH : 0;
    return { id: object.id, kind: object.data.kind, width, left: reach("left") + label, right: reach("right") };
}

export function organizeBoard() {
    const objects = [...graphObjects.values()];
    const arrows = objects.filter((object) => object instanceof Arrow);
    const items = objects.filter((object) => !(object instanceof Arrow));
    if (!items.length) return;

    const start = items.find((item) => item instanceof Node && item.entityId === openMachine().defaultStateId);
    const boardSize = getBoardSize().map((length) => Math.floor(length / scale));
    const plan = planLayout(items.map(describe),
        arrows.map(({ id, startNodeId, endNodeId }) => ({ id, from: startNodeId, to: endNodeId })), start?.id, boardSize);
    if (!plan) return showBanner("There is not enough room on the board to organize this state machine.");

    changed();
    cancelConnecting(); // the waiting arrow would stay where its node was
    const [offsetX, offsetY] = [plan.width, plan.height].map((length, i) => Math.floor((boardSize[i] - length) / 2));
    const toBoard = ([x, y]) => [(x + offsetX) * scale, (y + offsetY) * scale];
    for (const item of items) {
        const [left, top] = toBoard(plan.positions.get(item.id));
        item.el.style.left = `${left}px`;
        item.el.style.top = `${top}px`;
    }
    for (const arrow of arrows) arrow.setWaypoints(plan.waypoints.get(arrow.id).map(toBoard));
    fitToScreen();
}
