import { changed } from "../core/changes.js";
import { board, graphObjects, snap } from "./board.js";
import { IS_MAC, clamp, clientToBoard, getBoardBox } from "./viewport.js";
import { makeDraggable } from "./drag.js";
import { Arrow } from "./arrow.js";
import { NotBlock } from "./not-block.js";
import { Node } from "./node.js";

export const selection = new Set();

export function isSelectable(object) {
    return object instanceof Node || object instanceof NotBlock;
}

// Shift (or Cmd on Mac / Ctrl elsewhere) adds to or toggles the selection
export function isAdditiveEvent(e) {
    return e.shiftKey || (IS_MAC ? e.metaKey : e.ctrlKey);
}

export function setSelected(item, selected) {
    changed();
    if (selected) selection.add(item);
    else selection.delete(item);
    item.el.classList.toggle('selected', selected);
}

export function clearSelection() {
    changed();
    for (const item of [...selection]) {
        setSelected(item, false);
    }
}

// Also cancels an arrow waiting for its second node. Clicking another node must not
// use this, because that click finishes the arrow.
export function deselectAll() {
    Node.cancelDraft();
    clearSelection();
}

/* ---- Group drag ---- */
export function beginGroupDrag(selected) {
    const items = selected.filter((item) => !(item instanceof Arrow)); // edges follow their nodes
    const members = items.map(item => ({ item, ...getBoardBox(item.el) }));
    const movingNodeIds = new Set(items.filter(item => item instanceof Node).map(item => item.id));

    // Snapshot every arrow touching a moving node, so each move is computed
    // from the original waypoints rather than accumulating snapped steps.
    const arrows = [];
    for (const object of graphObjects.values()) {
        if (!(object instanceof Arrow)) continue;
        const startMoves = movingNodeIds.has(object.startNodeId);
        const endMoves = movingNodeIds.has(object.endNodeId);
        if (startMoves || endMoves) {
            arrows.push({
                arrow: object,
                startMoves,
                endMoves,
                base: object.waypoints.map(waypoint => [...waypoint])
            });
        }
    }

    // How far the group can travel before something would leave the board
    const boardWidth = board.offsetWidth;
    const boardHeight = board.offsetHeight;
    const bounds = {
        minDx: Math.min(0, Math.max(...members.map(m => -m.left))),
        maxDx: Math.max(0, Math.min(...members.map(m => boardWidth - m.width - m.left))),
        minDy: Math.min(0, Math.max(...members.map(m => -m.top))),
        maxDy: Math.max(0, Math.min(...members.map(m => boardHeight - m.height - m.top)))
    };

    return { members, arrows, bounds, delta: [0, 0] };
}

// Waypoints between two nodes follow them like a rubber band:
//  - both ends move  -> waypoints move rigidly with them (shape is preserved)
//  - one end moves   -> waypoints move by a share that fades from 100% at the
//                       moving node to 0% at the fixed one, so the route
//                       stretches smoothly instead of tangling around old points
export function dragArrowAlong({ arrow, startMoves, endMoves, base }, delta) {
    const count = base.length;
    arrow.setWaypoints(base.map(([x, y], index) => {
        const t = (index + 1) / (count + 1);   // 0 at the start node, 1 at the end node
        const follow = (startMoves ? 1 - t : 0) + (endMoves ? t : 0);
        return [x + delta[0] * follow, y + delta[1] * follow];
    }));
}

export function moveGroup(drag, dx, dy) {
    const [snappedX, snappedY] = snap([dx, dy]);
    const delta = [
        clamp(snappedX, drag.bounds.minDx, drag.bounds.maxDx),
        clamp(snappedY, drag.bounds.minDy, drag.bounds.maxDy)
    ];
    if (delta[0] === drag.delta[0] && delta[1] === drag.delta[1]) return;
    drag.delta = delta;

    for (const member of drag.members) {
        member.item.el.style.left = `${member.left + delta[0]}px`;
        member.item.el.style.top = `${member.top + delta[1]}px`;
    }
    for (const entry of drag.arrows) {
        dragArrowAlong(entry, delta);
    }
    for (const member of drag.members) {
        if (member.item instanceof NotBlock) member.item.updatePreview();
    }
}

export function endGroupDrag(drag) {
    // Dropping a NOT tile onto a trigger docks (and removes) it
    for (const member of [...drag.members]) {
        if (member.item instanceof NotBlock) member.item.dropOnTrigger();
    }
}

export function makeItemDraggable(item) {
    let drag = null;
    let deselectOnRelease = false;

    makeDraggable(item.el, {
        onStart(e) {
            deselectOnRelease = false;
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
            if (drag) moveGroup(drag, dx, dy);
        },
        onEnd(wasMoved) {
            if (wasMoved && drag) endGroupDrag(drag);
            else if (deselectOnRelease) setSelected(item, false);
            drag = null;
        }
    });
}

/* ---- Marquee: drag on empty board to select everything it touches ---- */
export function initializeMarqueeSelection() {
    let marquee = null;

    board.addEventListener('pointerdown', (e) => {
        // Touch keeps scrolling the board instead
        if (e.button !== 0 || e.target !== board || e.pointerType === 'touch') return;

        if (!isAdditiveEvent(e)) deselectAll();

        const box = document.createElement('div');
        box.className = 'marquee';
        board.append(box);
        board.setPointerCapture(e.pointerId);
        marquee = {
            box,
            pointerId: e.pointerId,
            origin: clientToBoard(e.clientX, e.clientY),
            kept: new Set(selection)
        };
    });

    board.addEventListener('pointermove', (e) => {
        if (!marquee || e.pointerId !== marquee.pointerId) return;

        const [x, y] = clientToBoard(e.clientX, e.clientY);
        const [originX, originY] = marquee.origin;
        const rect = {
            left: Math.min(originX, x),
            top: Math.min(originY, y),
            width: Math.abs(x - originX),
            height: Math.abs(y - originY)
        };
        Object.assign(marquee.box.style, {
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`
        });

        for (const object of graphObjects.values()) {
            if (!isSelectable(object)) continue;
            const itemBox = getBoardBox(object.el);
            const touching =
                itemBox.left < rect.left + rect.width && itemBox.left + itemBox.width > rect.left &&
                itemBox.top < rect.top + rect.height && itemBox.top + itemBox.height > rect.top;
            setSelected(object, touching || marquee.kept.has(object));
        }
    });

    const endMarquee = (e) => {
        if (!marquee || e.pointerId !== marquee.pointerId) return;
        marquee.box.remove();
        if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
        marquee = null;
    };
    board.addEventListener('pointerup', endMarquee);
    board.addEventListener('pointercancel', endMarquee);

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true']")) return;
        deselectAll();
    });
}

initializeMarqueeSelection();
