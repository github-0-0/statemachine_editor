// Drawing a box on the empty board selects everything that it touches.
import { isModalOpen } from "../ui/modal.ts";
import type { Point } from "../core/types.ts";
import { board, graphObjects, type DrawnObject } from "./board.ts";
import { chooseNextAt } from "./connect.ts";
import { makeDraggable } from "./drag.ts";
import type { Node } from "./node.ts";
import { deselectAll, isAdditiveEvent, isSelectable, restoreSelection, selection, setSelected } from "./selection.ts";
import { clientToBoard, viewport } from "./viewport.ts";
import { waitingNode } from "./waiting.ts";

interface Marquee {
    readonly box: HTMLElement;
    readonly before: readonly DrawnObject[]; // what was selected
    readonly origin: Point;
    readonly kept: ReadonlySet<DrawnObject>;
}
let marquee: Marquee; // from the start of the gesture
let waiting: Node | null = null; // the node where an arrow waited before the press

const onStart = (e: PointerEvent) => {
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

const onMove = (_dx: number, _dy: number, e: PointerEvent) => {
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
        const itemBox = object.box;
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
