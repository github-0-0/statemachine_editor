// Zoom, scrolling and coordinate helpers. The board is scaled with a CSS transform. #boardSizer takes the scaled
// size, so the scrollbars match what is on screen. Everything else works in board space (pixels at 100%).
import { isDefaultState } from "../core/default-state.ts";
import { GRID } from "../core/grid.ts";
import type { Box, Point } from "../core/types.ts";
import { byId } from "../ui/by-id.ts";
import { board, drawnNodes, type DrawnObject } from "./board.ts";
import type { Selectable } from "./selection.ts";

export const viewport = byId('viewport');
const boardSizer = byId('boardSizer');
const zoomLabel = byId('zoomLabel');
const zoomInBtn = byId<HTMLButtonElement>('zoomInBtn');
const zoomOutBtn = byId<HTMLButtonElement>('zoomOutBtn');
const fitBtn = byId('fitBtn');

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 3;
const ZOOM_LEVELS = [0.25, 0.4, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const WHEEL_ZOOM_SPEED = 0.0015;
const READABLE_ZOOM = 0.6;            // names are still easy to read
const FIT_MARGIN = 40;                // screen px around the graph
export const DRAG_THRESHOLD = 3;      // screen px a press must travel before it counts as a drag
export const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

export let zoom = 1;

export function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

// Screen position -> board position
export function clientToBoard(clientX: number, clientY: number): Point {
    const rect = board.getBoundingClientRect();
    return [(clientX - rect.left) / zoom, (clientY - rect.top) / zoom];
}

// The part of the board currently scrolled into view, in board space
export function getVisibleBoardBox(): Box {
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
export function getOffsetFromView({ left, top, width, height }: Box): Point {
    const view = getVisibleBoardBox();
    const offset = (start: number, end: number, viewStart: number, viewEnd: number) =>
        start < viewStart ? start - viewStart : clamp(end - viewEnd, 0, start - viewStart);
    return [
        offset(left, left + width, view.left + GRID, view.left + view.width - GRID),
        offset(top, top + height, view.top + GRID, view.top + view.height - GRID),
    ];
}

export function scrollIntoView(box: Box) {
    const [x, y] = getOffsetFromView(box);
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
function setZoom(next: number, anchorX: number | null = null, anchorY: number | null = null) {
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

function stepZoom(direction: 1 | -1) {
    const epsilon = 0.001;
    const next = direction > 0
        ? ZOOM_LEVELS.find(level => level > zoom + epsilon)
        : [...ZOOM_LEVELS].reverse().find(level => level < zoom - epsilon);
    if (next !== undefined) setZoom(next);
}

// A side or a section in it can still be sliding. This jumps to its final size.
export function finishSlides() {
    for (const side of document.querySelectorAll(".side")) {
        for (const slide of side.getAnimations({ subtree: true })) {
            if (slide instanceof CSSTransition) slide.finish(); // not the loading bar, which has no end
        }
    }
}

type DrawnElement = DrawnObject["el"];

// The box around these elements, in board space
function getBoxAround(elements: readonly Element[]) {
    const boxes = elements.map((el) => el.getBoundingClientRect());
    const [left, top] = clientToBoard(Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top)));
    const [right, bottom] = clientToBoard(Math.max(...boxes.map((box) => box.right)), Math.max(...boxes.map((box) => box.bottom)));
    return { left, top, right, bottom };
}

// Puts these in the middle, at a zoom between the two. If they do not fit, shows the part around `first`, which goes to
// the top and the middle, or else their top left part.
interface FitOptions {
    smallestZoom?: number;
    first?: DrawnElement | null;
}
function fit(elements: readonly Element[], largestZoom: number, { smallestZoom = ZOOM_MIN, first = null }: FitOptions = {}) {
    const { left, top, right, bottom } = getBoxAround(elements);
    const start = first ? getBoxAround([first]) : { left, right: left, top };

    // Measured with the scrollbars, which can come and go with the zoom.
    const fits = (viewSize: number, size: number) => (viewSize - 2 * FIT_MARGIN) / size;
    const wholeZoom = Math.min(fits(viewport.offsetWidth, right - left), fits(viewport.offsetHeight, bottom - top));
    setZoom(clamp(wholeZoom, smallestZoom, largestZoom));

    // `wanted` is what the view should start with if there is more than fits, in screen px.
    const scrollTo = (viewSize: number, from: number, to: number, wanted: number) => {
        const free = viewSize - (to - from) * zoom;
        if (free > FIT_MARGIN) return from * zoom - free / 2;
        const [earliest, latest] = [from * zoom - FIT_MARGIN, to * zoom + FIT_MARGIN - viewSize];
        return clamp(wanted, earliest, Math.max(earliest, latest));
    };
    viewport.scrollTo(
        scrollTo(viewport.clientWidth, left, right, (start.left + start.right) / 2 * zoom - viewport.clientWidth / 2),
        scrollTo(viewport.clientHeight, top, bottom, start.top * zoom - FIT_MARGIN));
}

function fitBoard(options?: FitOptions) {
    finishSlides();
    const elements = [...board.querySelectorAll(".node, .not-tab, .not-tile, .edge")];
    if (elements.length) fit(elements, 1, options);
    else setZoom(1);
}

// Shows everything on the board, at 100% or smaller.
export const fitToScreen = () => fitBoard();

// Shows a board that was just opened or organized, now or when the board is next visible. Only as much of it as is
// readable, starting at the default state.
let isWaitingToFrame = false;
export function frameBoard() {
    isWaitingToFrame = !viewport.offsetWidth;
    if (isWaitingToFrame) return;
    const start = drawnNodes().find(({ data }) => isDefaultState(data));
    fitBoard({ smallestZoom: READABLE_ZOOM, first: start?.el });
}
export function frameIfWaiting() {
    if (isWaitingToFrame) frameBoard();
}

// Moves the view only if one of these nodes or NOT blocks is out of it, or under something that lies over the board.
export function showOnBoard(items: readonly Selectable[]) {
    finishSlides();
    const isShown = ({ el, box }: Selectable) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return getOffsetFromView(box).every((offset) => offset === 0)
            && el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    };
    if (!items.every(isShown)) fit(items.map(({ el }) => el), zoom);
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
