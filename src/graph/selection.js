import * as store from "../core/store.js";
import { changed } from "../core/changes.js";
import { board, graphObjects, keepOnBoard, snap } from "./board.js";
import { IS_MAC, clamp, clientToBoard, getBoardBox, viewport } from "./viewport.js";
import { makeDraggable } from "./drag.js";
import { cancelConnecting, chooseNextAt, waitingNode } from "./connect.js";
import { Arrow } from "./arrow.js";
import { NotBlock } from "./not-block.js";
import { Node } from "./node.js";
import { isModalOpen } from "../ui/modal.js";

export const selection = new Set();
let offBoardId = null; // the state or trigger chosen in the sidebar that has no node to select

export function isSelectable(object) {
    return object instanceof Node || object instanceof NotBlock;
}

// Shift (or Cmd on Mac / Ctrl elsewhere) adds to or toggles the selection
export function isAdditiveEvent(e) {
    return e.shiftKey || (IS_MAC ? e.metaKey : e.ctrlKey);
}

export function setSelected(item, selected) {
    changed();
    offBoardId = null;
    if (selected) selection.add(item);
    else selection.delete(item);
    item.el.classList.toggle('selected', selected);
}

function clearSelection() {
    changed();
    offBoardId = null;
    for (const item of [...selection]) {
        setSelected(item, false);
    }
}

// Selects exactly these again, except for any that were deleted.
function restoreSelection(items) {
    clearSelection();
    for (const { id } of items) if (graphObjects.has(id)) setSelected(graphObjects.get(id), true);
}

// Also cancels an arrow waiting for its next node. Clicking another node must not
// use this, because that click finishes the arrow.
export function deselectAll() {
    cancelConnecting();
    clearSelection();
}

// Selects these nodes and nothing else.
export function selectNodes(nodes) {
    deselectAll();
    for (const node of nodes) setSelected(node, true);
}

// Selects a new node, so that its settings are open. An arrow that waits goes on waiting.
export function selectAdded(node) {
    clearSelection();
    setSelected(node, true);
}

// Selects a state or trigger that is not on the board.
export function selectOffBoard(id) {
    deselectAll();
    offBoardId = id;
}

// The one selected state or trigger, or null. `node` is its place on the board, or null if it has none or if
// several copies are selected.
export function selectedEntity() {
    const [first] = selection;
    if (!first) return store.get(offBoardId) ? { entity: store.get(offBoardId), node: null } : null;
    if (!(first instanceof Node) || [...selection].some(({ entityId }) => entityId !== first.entityId)) return null;
    return { entity: first.data, node: selection.size === 1 ? first : null };
}

// Puts each selected trigger on the board once more, and selects these copies.
export function copySelectedTriggers() {
    const triggers = [...selection].filter((item) => item instanceof Node && item.data.kind === "trigger");
    if (!triggers.length) return;
    selectNodes(triggers.map(({ data }) => new Node(data)));
}

/* ---- Group drag ---- */
function beginGroupDrag(selected) {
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

    // Waypoints between two moving nodes keep their place in the group, so they limit it too.
    const inside = [...members, ...arrows.filter((a) => a.startMoves && a.endMoves)
        .flatMap((a) => a.base.map(([left, top]) => ({ left, top, width: 0, height: 0 })))];

    // How far the group can travel before something would leave the board
    const boardWidth = board.offsetWidth;
    const boardHeight = board.offsetHeight;
    const bounds = {
        minDx: Math.min(0, Math.max(...inside.map(m => -m.left))),
        maxDx: Math.max(0, Math.min(...inside.map(m => boardWidth - m.width - m.left))),
        minDy: Math.min(0, Math.max(...inside.map(m => -m.top))),
        maxDy: Math.max(0, Math.min(...inside.map(m => boardHeight - m.height - m.top)))
    };

    return { members, arrows, bounds, delta: [0, 0] };
}

// Waypoints between two nodes follow them like a rubber band:
//  - both ends move  -> waypoints move rigidly with them (shape is preserved)
//  - one end moves   -> waypoints move by a share that fades from 100% at the
//                       moving node to 0% at the fixed one, so the route
//                       stretches smoothly instead of tangling around old points
function dragArrowAlong({ arrow, startMoves, endMoves, base }, delta) {
    const count = base.length;
    arrow.setWaypoints(base.map(([x, y], index) => {
        const t = (index + 1) / (count + 1);   // 0 at the start node, 1 at the end node
        const follow = (startMoves ? 1 - t : 0) + (endMoves ? t : 0);
        const point = [x + delta[0] * follow, y + delta[1] * follow];
        return startMoves && endMoves ? point : keepOnBoard(point);
    }));
}

function moveGroup(drag, dx, dy) {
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

function endGroupDrag(drag) {
    // Dropping a NOT tile onto a trigger docks (and removes) it
    for (const member of [...drag.members]) {
        if (member.item instanceof NotBlock) member.item.dropOnTrigger();
    }
}

// Puts everything back where the drag started.
function cancelGroupDrag(drag) {
    moveGroup(drag, 0, 0);
    for (const { arrow, base } of drag.arrows) arrow.setWaypoints(base);
    for (const { item } of drag.members) if (item instanceof NotBlock) item.clearPreview();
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

/* ---- Marquee: drag on empty board to select everything it touches ---- */
function initializeMarqueeSelection() {
    let marquee = null;
    let waiting = null; // the node where an arrow waited before the press

    const onStart = (e) => {
        const before = [...selection];
        waiting = waitingNode();
        if (!isAdditiveEvent(e)) deselectAll();

        const box = document.createElement('div');
        box.className = 'marquee';
        board.append(box);
        marquee = {
            box,
            before,
            origin: clientToBoard(e.clientX, e.clientY),
            kept: new Set(selection)
        };
    };

    const onMove = (dx, dy, e) => {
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
    };

    makeDraggable(board, {
        // Touch keeps scrolling the board instead
        accepts: (e) => e.target === board && e.pointerType !== 'touch',
        onStart,
        onMove,
        onEnd: () => marquee.box.remove(),
        onClick(e) {
            if (waiting && !isAdditiveEvent(e)) chooseNextAt(waiting, e);
        },
        onCancel() {
            marquee.box.remove();
            restoreSelection(marquee.before);
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || isModalOpen()) return;
        if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true']")) return;
        // Then this Escape does not also close a message.
        if ((selection.size || waitingNode()) && viewport.checkVisibility()) e.preventDefault();
        deselectAll();
    });
}

initializeMarqueeSelection();
