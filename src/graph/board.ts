// The parts of the page that make up the board, and what is drawn on it.
import * as boards from "../core/boards.ts";
import type { ArrowData, NodeData, NotBlockData, Point } from "../core/types.ts";
import { byId } from "../ui/by-id.ts";
import type { Arrow } from "./arrow.ts";
import type { Node } from "./node.ts";
import type { NotBlock } from "./not-block.ts";

export type DrawnObject = Node | Arrow | NotBlock;
export type ObjectKind = DrawnObject["kind"];

export const board = byId("board");
export const svg = document.querySelector<SVGSVGElement>("#edges")!;
const SVG_NS = "http://www.w3.org/2000/svg";

// The nodes, arrows and NOT blocks on the page, by ID and in the order of the data. draw-board.ts keeps them up to date.
export const graphObjects = new Map<string, DrawnObject>();
const drawn = <T extends DrawnObject>(isWanted: (object: DrawnObject) => object is T) => [...graphObjects.values()].filter(isWanted);

export const isNode = (object: DrawnObject): object is Node => object.kind === "state" || object.kind === "trigger";
const isArrow = (object: DrawnObject): object is Arrow => object.kind === "arrow";
export const drawnNodes = () => drawn(isNode);
export const drawnArrows = () => drawn(isArrow);

// The places of an entity on the open board: at most one for a state, any number for a trigger.
export const nodesOf = (entityId: string) => drawnNodes().filter((node) => node.entityId === entityId);

// What nodes, arrows and NOT blocks on the page have in common.
export class GraphObject<K extends "state" | "trigger" | "arrow" | "not", Data extends NodeData | ArrowData | NotBlockData> {
    readonly id: string;
    readonly kind: K;

    constructor(id: string, kind: K) {
        this.id = id;
        this.kind = kind;
    }

    // Its data, which is where changes go. This object only draws it.
    get item() {
        return boards.get(this.id) as Data;
    }

    remove() {
        boards.remove(this.id);
    }
}

export function placeElement(el: HTMLElement, [left, top]: Point) {
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
}

type Attributes = Readonly<Record<string, string | number>>;

export function setAttributes<T extends Element>(el: T, attributes: Attributes) {
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
    return el;
}
export const svgElement = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Attributes = {}) => setAttributes(document.createElementNS(SVG_NS, tag), attributes);
