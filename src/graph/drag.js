import { changed } from "../core/changes.js";
import { viewport, DRAG_THRESHOLD, zoom } from "./viewport.js";

export function makeDraggable(el, { onStart = null, onMove = null, onEnd = null } = {}) {
    if (!el) return;

    let active = false;
    let activePointerId = null;
    let moved = false;
    let origin = null;

    el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || active) return;
        e.stopPropagation();

        active = true;
        activePointerId = e.pointerId;
        moved = false;
        origin = {
            x: e.clientX,
            y: e.clientY,
            scrollX: viewport.scrollLeft,
            scrollY: viewport.scrollTop
        };

        el.dataset.hasMoved = "false";
        el.classList.add('is-dragging');
        el.setPointerCapture(e.pointerId);
        if (onStart) onStart(e);
    });

    el.addEventListener('pointermove', (e) => {
        if (!active || e.pointerId !== activePointerId) return;

        if (!moved) {
            if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) <= DRAG_THRESHOLD) return;
            moved = true;
            el.dataset.hasMoved = "true";
        }

        // Scrolling mid-drag counts as movement too, so the item stays under the cursor
        const dx = (e.clientX - origin.x + viewport.scrollLeft - origin.scrollX) / zoom;
        const dy = (e.clientY - origin.y + viewport.scrollTop - origin.scrollY) / zoom;
        if (onMove) onMove(dx, dy, e);
    });

    const finish = (e) => {
        if (!active || e.pointerId !== activePointerId) return;

        const wasMoved = moved;
        active = false;
        activePointerId = null;
        moved = false;
        origin = null;

        el.classList.remove('is-dragging');
        if (el.hasPointerCapture(e.pointerId)) {
            el.releasePointerCapture(e.pointerId);
        }
        if (onEnd) onEnd(wasMoved, e);
        changed();
    };

    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
}
