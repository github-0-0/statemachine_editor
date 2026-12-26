// The basic gesture: press, move past a small threshold, release. Movement is reported in board space, measured
// from the press, so zoom and scrolling cause no drift. makeItemDraggable() in selection.ts builds on it.
import { changed } from "../core/changes.ts";
import { viewport, DRAG_THRESHOLD, IS_MAC, zoom } from "./viewport.ts";

// A right-click during a drag must not open a menu. The menu event can come after the
// drag, when the right button is released last, so then it stays blocked until the next press.
const blockMenu = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
};
const allowMenu = () => document.removeEventListener("contextmenu", blockMenu, true);
document.addEventListener("pointerdown", allowMenu, true);

interface DragHandlers {
    accepts?: (e: PointerEvent) => boolean;
    onStart?: (e: PointerEvent) => void;
    onMove?: (dx: number, dy: number, e: PointerEvent) => void;
    onEnd?: (wasMoved: boolean) => void;
    onClick?: (e: PointerEvent) => void; // after onEnd when the press did not move
    onCancel?: () => void; // for Escape, instead of the other two
}
interface Drag {
    moved: boolean;
    last: PointerEvent;
    readonly x: number;
    readonly y: number;
    readonly scrollX: number;
    readonly scrollY: number;
}

export function makeDraggable(el: HTMLElement | SVGElement, { accepts = () => true, onStart, onMove, onEnd, onClick, onCancel }: DragHandlers) {
    let drag: Drag | null = null; // the press being followed

    // As a function, because the events of an HTML and an SVG element have different types.
    const listen = (type: "pointerdown" | "pointermove" | "pointerup", handler: (e: PointerEvent) => void) =>
        (el as HTMLElement).addEventListener(type, handler);

    listen('pointerdown', (e) => {
        if (e.button !== 0 || drag || !accepts(e)) return;
        if (IS_MAC && e.ctrlKey) return; // a right-click
        e.stopPropagation();

        drag = { moved: false, last: e, x: e.clientX, y: e.clientY, scrollX: viewport.scrollLeft, scrollY: viewport.scrollTop };
        el.classList.add('is-dragging');
        el.setPointerCapture(e.pointerId);
        viewport.addEventListener("scroll", update);
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("lostpointercapture", onLost);
        if (e.pointerType !== "touch") document.addEventListener("contextmenu", blockMenu, true);
        onStart?.(e);
    });

    // Scrolling counts as movement too, so the item stays under the pointer.
    function update() {
        if (!drag) return;
        const dx = drag.last.clientX - drag.x + viewport.scrollLeft - drag.scrollX;
        const dy = drag.last.clientY - drag.y + viewport.scrollTop - drag.scrollY;
        if (!drag.moved && Math.hypot(dx, dy) <= DRAG_THRESHOLD) return;
        drag.moved = true;
        onMove?.(dx / zoom, dy / zoom, drag.last);
    }

    function follow(e: PointerEvent) {
        drag!.last = e;
        update();
    }

    // Returns the finished drag, or null if its element was deleted in the meantime.
    function stop() {
        const stopped = drag!;
        drag = null;
        viewport.removeEventListener("scroll", update);
        document.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("lostpointercapture", onLost);
        el.classList.remove('is-dragging');
        const { pointerId } = stopped.last;
        if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
        return el.isConnected ? stopped : null;
    }

    function finish(e: PointerEvent, isRelease: boolean) {
        const stopped = stop();
        if (stopped) onEnd?.(stopped.moved);
        if (stopped && isRelease && !stopped.moved) onClick?.(e);
        changed();
    }

    function onKeyDown(e: KeyboardEvent) {
        if (e.key !== "Escape") return;
        e.stopPropagation(); // it would also deselect
        if (stop()) onCancel?.();
        changed();
    }

    // Also when the browser takes the pointer away, or the element is deleted.
    function onLost(e: PointerEvent) {
        if (isFollowed(e)) finish(e, false);
    }

    const isFollowed = (e: PointerEvent) => drag !== null && e.pointerId === drag.last.pointerId;
    listen('pointermove', (e) => {
        if (!isFollowed(e)) return;
        follow(e);
        // Releasing the left button sends no pointerup while another button is held.
        if (!(e.buttons & 1)) finish(e, false);
    });
    listen('pointerup', (e) => {
        if (!isFollowed(e)) return;
        follow(e);
        finish(e, true);
        allowMenu(); // no button is held any more
    });
}
