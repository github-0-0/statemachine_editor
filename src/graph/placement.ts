// Finds a free place on the board for a new node or NOT block, so that nothing has to be moved after adding it.
import { BOARD_SIZE, GRID, keepOnBoard, snap } from "../core/grid.ts";
import type { Box, Point, Size } from "../core/types.ts";
import { board, graphObjects } from "./board.ts";
import { isSelectable, type Selectable } from "./selection.ts";
import { clientToBoard, getOffsetFromView, getVisibleBoardBox, zoom } from "./viewport.ts";

// States use the first, third, ... column in view, and triggers the ones between, a little lower. So the arrows of a
// loop state, trigger, state, ... go down in a zigzag, and parallel paths do not cross.
const COLUMN = 260;
const ROW = 160;
const TRIGGER_DROP = 80;
const NOT_STEP = 100;
const UNSEEN_SIZE: Size = [240, 60]; // of a node on the hidden board, where it cannot be measured
const GAP = 40; // free on all sides, which leaves room for a NOT tab

const isTooClose = (a: Box, b: Box, gap = GAP) =>
    a.left < b.left + b.width + gap && b.left < a.left + a.width + gap &&
    a.top < b.top + b.height + gap && b.top < a.top + a.height + gap;

// The boxes of everything except the item to be placed.
function takenBoxes(item: Selectable): Box[] {
    const others = [...graphObjects.values()].filter(isSelectable).filter((other) => other !== item);
    // The zoom buttons and the list of problems cover a part of the board.
    const covers = document.querySelectorAll("#zoomControls, #problemsList:not([hidden])");
    return [...others.map(({ box }) => box), ...[...covers].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const [left, top] = clientToBoard(x, y);
        return { left, top, width: width / zoom, height: height / zoom };
    })];
}

// Where the first item of this kind goes.
function firstPlace(kind: Selectable["kind"], [width, height]: Size): Point {
    const view = getVisibleBoardBox();
    if (kind === "not") return snap([view.left + (view.width - width) / 2, view.top + (view.height - height) / 2]);
    const [left, top] = [view.left, view.top].map((side) => (Math.ceil(side / GRID) + 1) * GRID);
    return kind === "trigger" ? [left + COLUMN, top + TRIGGER_DROP] : [left, top];
}

// All places on the board for something of this size, the best ones first.
function listPlaces(kind: Selectable["kind"], [width, height]: Size) {
    const [firstLeft, firstTop] = firstPlace(kind, [width, height]);
    const [stepX, stepY] = kind === "not" ? [NOT_STEP, NOT_STEP] : [COLUMN, ROW];
    const places: Box[] = [];
    for (let left = firstLeft % stepX; left <= board.offsetWidth - width; left += stepX) {
        for (let top = firstTop % stepY; top <= board.offsetHeight - height; top += stepY) {
            places.push({ left, top, width, height });
        }
    }
    // NOT blocks go outward from the middle. Nodes go down each column: first those to the right, then to the left,
    // and only then the columns of the other kind.
    const rank = ({ left, top }: Box) => {
        if (kind === "not") return Math.hypot(left - firstLeft, top - firstTop);
        const isOwnColumn = ((left - firstLeft) / COLUMN) % 2 === 0;
        return (left >= firstLeft ? left - firstLeft : board.offsetWidth + firstLeft - left) + (isOwnColumn ? 0 : 2 * board.offsetWidth);
    };
    return places.sort((a, b) => rank(a) - rank(b));
}

const NEAR = 15; // squares

// The free place closest to a point, which is to be the middle of the top. If all is taken there, the point itself.
export function placeNear([x, y]: Point, item: Selectable): Point {
    const { width, height } = item.box;
    const taken = takenBoxes(item);
    const [left, top] = snap([x - width / 2, y]);
    const steps = Array.from({ length: 2 * NEAR + 1 }, (_, i) => (i - NEAR) * GRID);
    const places = steps.flatMap((dx) => steps.map((dy) => ({ left: left + dx, top: top + dy, width, height, distance: Math.hypot(dx, dy) })))
        .sort((a, b) => a.distance - b.distance);
    const isOnBoard = (place: Box) => keepOnBoard([place.left, place.top], [width, height]).every((value, i) => value === [place.left, place.top][i]);
    const free = places.find((place) => isOnBoard(place) && !taken.some((box) => isTooClose(place, box, GRID)));
    return free ? [free.left, free.top] : keepOnBoard([left, top], [width, height]);
}

// A place on the hidden board: below what is at the top left, or else in the next columns for states.
function findUnseenPlace(item: Selectable): Point {
    const [width, height] = UNSEEN_SIZE;
    const taken = [...graphObjects.values()].filter(isSelectable).filter((other) => other !== item)
        .map(({ box: { left, top } }): Box => ({ left, top, width, height }));
    const firstLeft = Math.min(...taken.map(({ left }) => left));
    const firstTop = Math.min(...taken.map(({ top }) => top));
    for (let left = firstLeft; left + width <= BOARD_SIZE[0]; left += 2 * COLUMN) {
        for (let top = firstTop; top + height <= BOARD_SIZE[1]; top += ROW) {
            if (!taken.some((box) => isTooClose({ left, top, width, height }, box))) return [left, top];
        }
    }
    return [GRID, GRID];
}

// A place for a node or NOT block: in view if possible, otherwise close to it.
export function findPlace(item: Selectable): Point {
    if (!board.offsetWidth) return findUnseenPlace(item);
    const taken = takenBoxes(item);
    const places = listPlaces(item.kind, [item.box.width, item.box.height]);
    const free = places.filter((place) => !taken.some((box) => isTooClose(place, box)));
    const closest = (boxes: readonly Box[]) => boxes
        .map((box) => ({ box, distance: Math.hypot(...getOffsetFromView(box)) }))
        .sort((a, b) => a.distance - b.distance)[0]?.box;
    const place = closest(free) ?? closest(places);
    return place ? [place.left, place.top] : [GRID, GRID];
}
