import { scale, board } from "./board.js";

export const viewport = document.getElementById('viewport');
export const boardSizer = document.getElementById('boardSizer');
export const zoomLabel = document.getElementById('zoomLabel');
export const zoomInBtn = document.getElementById('zoomInBtn');
export const zoomOutBtn = document.getElementById('zoomOutBtn');

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 3;
export const ZOOM_LEVELS = [0.25, 0.4, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const WHEEL_ZOOM_SPEED = 0.0015;
export const SPAWN_JITTER = 60;       // how far (px) a new node may land from the viewport center
export const DRAG_THRESHOLD = 3;      // screen px a press must travel before it counts as a drag
export const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

export let zoom = 1;

export function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

// Screen position -> board position
export function clientToBoard(clientX, clientY) {
    const rect = board.getBoundingClientRect();
    return [(clientX - rect.left) / zoom, (clientY - rect.top) / zoom];
}

// An item's box in board space (read from its style, so it ignores zoom and transforms)
export function getBoardBox(el) {
    return {
        left: Number.parseFloat(el.style.left) || 0,
        top: Number.parseFloat(el.style.top) || 0,
        width: el.offsetWidth,
        height: el.offsetHeight
    };
}

// The part of the board currently scrolled into view, in board space
export function getVisibleBoardBox() {
    const left = viewport.scrollLeft / zoom;
    const top = viewport.scrollTop / zoom;
    const right = Math.min(board.offsetWidth, (viewport.scrollLeft + viewport.clientWidth) / zoom);
    const bottom = Math.min(board.offsetHeight, (viewport.scrollTop + viewport.clientHeight) / zoom);
    return {
        left,
        top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top)
    };
}

export function applyZoom() {
    board.style.transform = `scale(${zoom})`;
    boardSizer.style.width = `${board.offsetWidth * zoom}px`;
    boardSizer.style.height = `${board.offsetHeight * zoom}px`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    zoomOutBtn.disabled = zoom <= ZOOM_MIN + 0.001;
    zoomInBtn.disabled = zoom >= ZOOM_MAX - 0.001;
}

// Zooms while keeping the board point under (anchorX, anchorY) - screen coords,
// defaulting to the center of the viewport - fixed on screen.
export function setZoom(next, anchorX = null, anchorY = null) {
    next = clamp(Math.round(next * 1000) / 1000, ZOOM_MIN, ZOOM_MAX);
    if (next === zoom) return;

    const rect = viewport.getBoundingClientRect();
    const offsetX = anchorX === null ? viewport.clientWidth / 2 : anchorX - rect.left;
    const offsetY = anchorY === null ? viewport.clientHeight / 2 : anchorY - rect.top;
    const boardX = (viewport.scrollLeft + offsetX) / zoom;
    const boardY = (viewport.scrollTop + offsetY) / zoom;

    zoom = next;
    applyZoom();
    viewport.scrollLeft = boardX * zoom - offsetX;
    viewport.scrollTop = boardY * zoom - offsetY;
}

export function stepZoom(direction) {
    const epsilon = 0.001;
    const next = direction > 0
        ? ZOOM_LEVELS.find(level => level > zoom + epsilon)
        : [...ZOOM_LEVELS].reverse().find(level => level < zoom - epsilon);
    if (next !== undefined) setZoom(next);
}

viewport.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();                       // also stops the browser's own page zoom
    if (board.querySelector('.is-dragging')) return;   // zooming mid-drag would move things under the cursor

    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 33;       // lines -> px
    else if (e.deltaMode === 2) delta *= 400; // pages -> px
    delta = clamp(delta, -100, 100);
    setZoom(zoom * Math.exp(-delta * WHEEL_ZOOM_SPEED), e.clientX, e.clientY);
}, { passive: false });

zoomInBtn.addEventListener('click', () => stepZoom(1));
zoomOutBtn.addEventListener('click', () => stepZoom(-1));
zoomLabel.addEventListener('click', () => setZoom(1));
applyZoom();

/* ============================================================================
   DRAGGING
   makeDraggable() is the low-level gesture: press, move past a small
   threshold, release. It reports movement in board space, measured from where
   the press started, so zoom and scrolling never cause drift.

   makeItemDraggable() builds on it for nodes and NOT tiles. It moves the whole
   selection together, and carries each connected arrow's waypoints along with
   the nodes so arrows keep their shape instead of stretching across the board.
   ============================================================================ */
