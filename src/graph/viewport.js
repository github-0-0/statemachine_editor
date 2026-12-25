// Zoom, scrolling and coordinate helpers. The board is scaled with a CSS transform. #boardSizer takes the scaled
// size, so the scrollbars match what is on screen. Everything else works in board space (pixels at 100%).
import { scale, board } from "./board.js";

export const viewport = document.getElementById('viewport');
const boardSizer = document.getElementById('boardSizer');
const zoomLabel = document.getElementById('zoomLabel');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const fitBtn = document.getElementById('fitBtn');

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 3;
const ZOOM_LEVELS = [0.25, 0.4, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const WHEEL_ZOOM_SPEED = 0.0015;
const FIT_MARGIN = 40;                // screen px around the graph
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

// How far the board must scroll to show a box with a small margin, in board space. [0, 0] if it is in view.
// A box larger than the view is shown from its left or top edge.
export function getOffsetFromView({ left, top, width, height }) {
    const view = getVisibleBoardBox();
    const offset = (start, end, viewStart, viewEnd) =>
        start < viewStart ? start - viewStart : clamp(end - viewEnd, 0, start - viewStart);
    return [
        offset(left, left + width, view.left + scale, view.left + view.width - scale),
        offset(top, top + height, view.top + scale, view.top + view.height - scale),
    ];
}

export function scrollIntoView(el) {
    const [x, y] = getOffsetFromView(getBoardBox(el));
    if (x || y) viewport.scrollBy(x * zoom, y * zoom);
}

function applyZoom() {
    board.style.transform = `scale(${zoom})`;
    board.classList.toggle("is-zoomed-out", zoom <= 0.5);
    boardSizer.style.width = `${board.offsetWidth * zoom}px`;
    boardSizer.style.height = `${board.offsetHeight * zoom}px`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    zoomOutBtn.disabled = zoom <= ZOOM_MIN + 0.001;
    zoomInBtn.disabled = zoom >= ZOOM_MAX - 0.001;
}

// Zooms while keeping the board point under (anchorX, anchorY) - screen coords,
// defaulting to the center of the viewport - fixed on screen.
function setZoom(next, anchorX = null, anchorY = null) {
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
    viewport.dispatchEvent(new Event("boardzoom"));
}

function stepZoom(direction) {
    const epsilon = 0.001;
    const next = direction > 0
        ? ZOOM_LEVELS.find(level => level > zoom + epsilon)
        : [...ZOOM_LEVELS].reverse().find(level => level < zoom - epsilon);
    if (next !== undefined) setZoom(next);
}

// A side or a section in it can still be sliding. This jumps to its final size.
export function finishSlides() {
    for (const side of document.querySelectorAll(".side")) {
        for (const slide of side.getAnimations({ subtree: true })) slide.finish();
    }
}

// Puts these in the middle, at this zoom or smaller. If they do not fit at the smallest zoom, shows their top left part.
function fit(elements, largestZoom) {
    const boxes = elements.map((el) => el.getBoundingClientRect());
    const [left, top] = clientToBoard(Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top)));
    const [right, bottom] = clientToBoard(Math.max(...boxes.map((box) => box.right)), Math.max(...boxes.map((box) => box.bottom)));

    // Measured with the scrollbars, which can come and go with the zoom.
    const fits = (viewSize, size) => (viewSize - 2 * FIT_MARGIN) / size;
    setZoom(Math.min(largestZoom, fits(viewport.offsetWidth, right - left), fits(viewport.offsetHeight, bottom - top)));
    const scrollTo = (viewSize, start, end) => {
        const free = viewSize - (end - start) * zoom;
        return start * zoom - (free > FIT_MARGIN ? free / 2 : FIT_MARGIN);
    };
    viewport.scrollTo(scrollTo(viewport.clientWidth, left, right), scrollTo(viewport.clientHeight, top, bottom));
}

// Shows everything on the board, at 100% or smaller.
export function fitToScreen() {
    finishSlides();
    const elements = [...board.querySelectorAll(".node, .not-tab, .not-tile, .edge, .start-mark")];
    if (elements.length) fit(elements, 1);
    else setZoom(1);
}

// Shows everything on a board that was just opened, now or when the board is next visible.
let isWaitingToFrame = false;
export function frameBoard() {
    isWaitingToFrame = !viewport.offsetWidth;
    if (!isWaitingToFrame) fitToScreen();
}
export function frameIfWaiting() {
    if (isWaitingToFrame) frameBoard();
}

// Moves the view only if one of these is out of it, or under something that lies over the board.
export function showOnBoard(elements) {
    finishSlides();
    const isShown = (el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return getOffsetFromView(getBoardBox(el)).every((offset) => offset === 0)
            && el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    };
    if (!elements.every(isShown)) fit(elements, zoom);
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
fitBtn.addEventListener('click', fitToScreen);
applyZoom();
