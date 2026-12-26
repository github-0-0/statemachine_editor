// Dragging nodes and NOT blocks: all selected ones move together, and take the waypoints between them along.
import * as boards from "../core/boards.ts";
import { BOARD_SIZE, keepOnBoard, snap } from "../core/grid.ts";
import type { Box, Point } from "../core/types.ts";
import { drawnArrows, type DrawnObject } from "./board.ts";
import { makeDraggable } from "./drag.ts";
import type { NotBlock } from "./not-block.ts";
import { clearSelection, isAdditiveEvent, isSelectable, restoreSelection, selection, setSelected, type Selectable } from "./selection.ts";
import { clamp } from "./viewport.ts";

// An arrow that touches a moving node, with its waypoints from before the drag.
interface TouchedArrow {
    readonly id: string;
    readonly waypoints: readonly Point[];
    readonly startMoves: boolean;
    readonly endMoves: boolean;
}
interface GroupDrag {
    readonly members: readonly { view: Selectable; box: Box }[]; // `box` is where it was before
    readonly arrows: readonly TouchedArrow[];
    readonly bounds: { minDx: number; maxDx: number; minDy: number; maxDy: number };
    delta: Point;
}

const isNotBlock = (object: DrawnObject): object is NotBlock => object.kind === "not";

function beginGroupDrag(selected: readonly DrawnObject[]): GroupDrag {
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
function movedWaypoints({ startMoves, endMoves, waypoints }: TouchedArrow, delta: Point) {
    return waypoints.map(([x, y], index) => {
        const t = (index + 1) / (waypoints.length + 1);   // 0 at the start node, 1 at the end node
        const follow = (startMoves ? 1 - t : 0) + (endMoves ? t : 0);
        const point: Point = [x + delta[0] * follow, y + delta[1] * follow];
        return snap(startMoves && endMoves ? point : keepOnBoard(point));
    });
}

function moveGroup(drag: GroupDrag, dx: number, dy: number) {
    const { members, arrows, bounds } = drag;
    const [snappedX, snappedY] = snap([dx, dy]);
    const delta: Point = [clamp(snappedX, bounds.minDx, bounds.maxDx), clamp(snappedY, bounds.minDy, bounds.maxDy)];
    if (delta[0] === drag.delta[0] && delta[1] === drag.delta[1]) return;
    drag.delta = delta;

    boards.move([
        ...members.map(({ view, box }) => [view.id, { position: [box.left + delta[0], box.top + delta[1]] }] as const),
        ...arrows.map((arrow) => [arrow.id, { waypoints: movedWaypoints(arrow, delta) }] as const),
    ]);
    for (const { view } of members) if (isNotBlock(view)) view.updatePreview();
}

// Dropping a NOT block onto a trigger docks (and removes) it
function endGroupDrag({ members }: GroupDrag) {
    for (const { view } of members) if (isNotBlock(view)) view.dropOnTrigger();
}

// Puts everything back where the drag started.
function cancelGroupDrag({ members, arrows }: GroupDrag) {
    boards.move([
        ...members.map(({ view, box }) => [view.id, { position: [box.left, box.top] }] as const),
        ...arrows.map(({ id, waypoints }) => [id, { waypoints }] as const),
    ]);
    for (const { view } of members) if (isNotBlock(view)) view.clearPreview();
}

// onClick runs for a click without a modifier. A modifier-click only edits the selection.
export function makeItemDraggable(item: Selectable, onClick: (e: PointerEvent) => void) {
    let drag: GroupDrag; // from the start of the gesture
    let deselectOnRelease = false;
    let selectedBefore: DrawnObject[] = [];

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
