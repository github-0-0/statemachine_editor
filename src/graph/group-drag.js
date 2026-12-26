// Dragging nodes and NOT blocks: all selected ones move together, and take the waypoints between them along.
import * as boards from "../core/boards.js";
import { BOARD_SIZE, keepOnBoard, snap } from "../core/grid.js";
import { drawnArrows } from "./board.js";
import { makeDraggable } from "./drag.js";
import { clearSelection, isAdditiveEvent, isSelectable, restoreSelection, selection, setSelected } from "./selection.js";
import { clamp } from "./viewport.js";

const isNotBlock = ({ kind }) => kind === "not";

function beginGroupDrag(selected) {
    const members = selected.filter(isSelectable).map((view) => ({ view, box: view.box })); // arrows follow their nodes
    const movingIds = new Set(members.map(({ view }) => view.id));

    // The original waypoints of every arrow touching a moving node, so that each move is computed from them rather than
    // accumulating snapped steps.
    const arrows = drawnArrows().map(({ id, startNodeId, endNodeId, waypoints }) =>
        ({ id, waypoints, startMoves: movingIds.has(startNodeId), endMoves: movingIds.has(endNodeId) }))
        .filter(({ startMoves, endMoves }) => startMoves || endMoves);

    // Waypoints between two moving nodes keep their place in the group, so they limit it too.
    const inside = [...members.map(({ box }) => box), ...arrows.filter((arrow) => arrow.startMoves && arrow.endMoves)
        .flatMap(({ waypoints }) => waypoints.map(([left, top]) => ({ left, top, width: 0, height: 0 })))];

    // How far the group can travel before something would leave the board
    const [boardWidth, boardHeight] = BOARD_SIZE;
    const bounds = {
        minDx: Math.min(0, Math.max(...inside.map((box) => -box.left))),
        maxDx: Math.max(0, Math.min(...inside.map((box) => boardWidth - box.width - box.left))),
        minDy: Math.min(0, Math.max(...inside.map((box) => -box.top))),
        maxDy: Math.max(0, Math.min(...inside.map((box) => boardHeight - box.height - box.top))),
    };
    return { members, arrows, bounds, delta: [0, 0] };
}

// Waypoints between two nodes follow them like a rubber band:
//  - both ends move  -> waypoints move rigidly with them (shape is preserved)
//  - one end moves   -> waypoints move by a share that fades from 100% at the
//                       moving node to 0% at the fixed one, so the route
//                       stretches smoothly instead of tangling around old points
function movedWaypoints({ startMoves, endMoves, waypoints }, delta) {
    return waypoints.map(([x, y], index) => {
        const t = (index + 1) / (waypoints.length + 1);   // 0 at the start node, 1 at the end node
        const follow = (startMoves ? 1 - t : 0) + (endMoves ? t : 0);
        const point = [x + delta[0] * follow, y + delta[1] * follow];
        return snap(startMoves && endMoves ? point : keepOnBoard(point));
    });
}

function moveGroup(drag, dx, dy) {
    const { members, arrows, bounds } = drag;
    const [snappedX, snappedY] = snap([dx, dy]);
    const delta = [clamp(snappedX, bounds.minDx, bounds.maxDx), clamp(snappedY, bounds.minDy, bounds.maxDy)];
    if (delta[0] === drag.delta[0] && delta[1] === drag.delta[1]) return;
    drag.delta = delta;

    boards.move([
        ...members.map(({ view, box }) => [view.id, { position: [box.left + delta[0], box.top + delta[1]] }]),
        ...arrows.map((arrow) => [arrow.id, { waypoints: movedWaypoints(arrow, delta) }]),
    ]);
    for (const { view } of members) if (isNotBlock(view)) view.updatePreview();
}

// Dropping a NOT block onto a trigger docks (and removes) it
function endGroupDrag({ members }) {
    for (const { view } of members) if (isNotBlock(view)) view.dropOnTrigger();
}

// Puts everything back where the drag started.
function cancelGroupDrag({ members, arrows }) {
    boards.move([
        ...members.map(({ view, box }) => [view.id, { position: [box.left, box.top] }]),
        ...arrows.map(({ id, waypoints }) => [id, { waypoints }]),
    ]);
    for (const { view } of members) if (isNotBlock(view)) view.clearPreview();
}

// onClick runs for a click without a modifier. A modifier-click only edits the selection.
export function makeItemDraggable(item, onClick = () => {}) {
    let drag = null;
    let deselectOnRelease = false;
    let selectedBefore = [];

    makeDraggable(item.el, {
        onStart(e) {
            deselectOnRelease = false;
            selectedBefore = [...selection];
            if (isAdditiveEvent(e)) {
                // Already selected: wait for release, so dragging still moves the group
                if (selection.has(item)) deselectOnRelease = true;
                else setSelected(item, true);
            } else if (!selection.has(item)) {
                clearSelection();
                setSelected(item, true);
            }
            drag = beginGroupDrag(selection.has(item) ? [...selection] : [item]);
        },
        onMove(dx, dy) {
            moveGroup(drag, dx, dy);
        },
        onEnd(wasMoved) {
            if (wasMoved) endGroupDrag(drag);
            else if (deselectOnRelease) setSelected(item, false);
        },
        onClick(e) {
            if (!isAdditiveEvent(e)) onClick(e);
        },
        onCancel() {
            cancelGroupDrag(drag);
            restoreSelection(selectedBefore);
        }
    });
}
