// The parts of the page that make up the board, and what is drawn on it.
import * as boards from "../core/boards.ts";

export const board = document.getElementById("board");
export const svg = document.getElementById("edges");
const SVG_NS = "http://www.w3.org/2000/svg";

// The nodes, arrows and NOT blocks on the page, by ID and in the order of the data. draw-board.js keeps them up to date.
export const graphObjects = new Map();
const drawn = (isWanted) => [...graphObjects.values()].filter(isWanted);

export const isNode = ({ kind }) => kind === "state" || kind === "trigger";
export const drawnNodes = () => drawn(isNode);
export const drawnArrows = () => drawn(({ kind }) => kind === "arrow");

// The places of an entity on the open board: at most one for a state, any number for a trigger.
export const nodesOf = (entityId) => drawnNodes().filter((node) => node.entityId === entityId);

// What nodes, arrows and NOT blocks on the page have in common. `kind` is "state", "trigger", "arrow" or "not".
export class GraphObject {
    constructor(id, kind) {
        this.id = id;
        this.kind = kind;
    }

    // Its data, which is where changes go. This object only draws it.
    get item() {
        return boards.get(this.id);
    }

    remove() {
        boards.remove(this.id);
    }
}

export function placeElement(el, [left, top]) {
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
}

export function setAttributes(el, attributes) {
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    return el;
}
export const svgElement = (tag, attributes = {}) => setAttributes(document.createElementNS(SVG_NS, tag), attributes);
