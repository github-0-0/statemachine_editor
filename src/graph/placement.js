// Finds a free place on the board for a new node or NOT block, so that nothing has to be moved after adding it.
import { board, scale, snap } from "./board.js";
import { clientToBoard, getBoardBox, getOffsetFromView, getVisibleBoardBox, zoom } from "./viewport.js";

// States use the first, third, ... column in view, and triggers the ones between, a little lower. So the arrows of a
// loop state, trigger, state, ... go down in a zigzag, and parallel paths do not cross.
const COLUMN = 260;
const ROW = 160;
const TRIGGER_DROP = 80;
const NOT_STEP = 100;
const GAP = 40; // free on all sides, which leaves room for a NOT tab

const isTooClose = (a, b) =>
    a.left < b.left + b.width + GAP && b.left < a.left + a.width + GAP &&
    a.top < b.top + b.height + GAP && b.top < a.top + a.height + GAP;

function takenBoxes(except) {
    const items = [...board.querySelectorAll(".node, .not-tile")].filter((el) => el !== except);
    // The zoom buttons and the list of problems cover a part of the board.
    const covers = document.querySelectorAll("#zoomControls, #problems:not([hidden])");
    return [...items.map(getBoardBox), ...[...covers].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const [left, top] = clientToBoard(x, y);
        return { left, top, width: width / zoom, height: height / zoom };
    })];
}

// Where the first item of this kind goes.
function firstPlace(kind, [width, height]) {
    const view = getVisibleBoardBox();
    if (kind === "not") return snap([view.left + (view.width - width) / 2, view.top + (view.height - height) / 2]);
    const [left, top] = [view.left, view.top].map((side) => (Math.ceil(side / scale) + 1) * scale);
    return kind === "trigger" ? [left + COLUMN, top + TRIGGER_DROP] : [left, top];
}

// All places on the board for something of this size, the best ones first.
function listPlaces(kind, [width, height]) {
    const [firstLeft, firstTop] = firstPlace(kind, [width, height]);
    const [stepX, stepY] = kind === "not" ? [NOT_STEP, NOT_STEP] : [COLUMN, ROW];
    const places = [];
    for (let left = firstLeft % stepX; left <= board.offsetWidth - width; left += stepX) {
        for (let top = firstTop % stepY; top <= board.offsetHeight - height; top += stepY) {
            places.push({ left, top, width, height });
        }
    }
    // NOT blocks go outward from the middle. Nodes go down each column: first those to the right, then to the left,
    // and only then the columns of the other kind.
    const rank = ({ left, top }) => {
        if (kind === "not") return Math.hypot(left - firstLeft, top - firstTop);
        const isOwnColumn = ((left - firstLeft) / COLUMN) % 2 === 0;
        return (left >= firstLeft ? left - firstLeft : board.offsetWidth + firstLeft - left) + (isOwnColumn ? 0 : 2 * board.offsetWidth);
    };
    return places.sort((a, b) => rank(a) - rank(b));
}

// A place for a "state", "trigger" or "not" of this size: in view if possible, otherwise close to it.
// `except` is an element that takes no room, because it is the one to be placed.
export function findPlace(kind, size, except = null) {
    const taken = takenBoxes(except);
    const places = listPlaces(kind, size);
    const free = places.filter((place) => !taken.some((box) => isTooClose(place, box)));
    const closest = (boxes) => boxes
        .map((box) => ({ box, distance: Math.hypot(...getOffsetFromView(box)) }))
        .sort((a, b) => a.distance - b.distance)[0]?.box;
    const place = closest(free) ?? closest(places);
    return place ? [place.left, place.top] : [scale, scale]; // the board is hidden, so nothing can be measured
}
