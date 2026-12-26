// The source of truth for what is on the boards of all state machines: nodes, arrows and NOT blocks, keyed by ID.
// They are frozen: change them through these functions. The page only draws them.
import { changed } from "./changes.ts";
import { freeze } from "./freeze.ts";
import * as store from "./store.ts";
import type { ArrowData, Boards, NodeData, NotBlockData, ProjectContents } from "./types.ts";

type ObjectByType = { nodes: NodeData; arrows: ArrowData; notBlocks: NotBlockData };
type BoardType = keyof ObjectByType;
export type BoardObject = ObjectByType[BoardType];
// New values for some fields of a node, arrow or NOT block.
export type BoardChanges = Partial<NodeData & ArrowData & NotBlockData>;
interface DrawOptions {
    isReplaced?: boolean; // whether another project was opened
}

// The lists and fields are those of a project file.
const TYPES: readonly BoardType[] = ["nodes", "arrows", "notBlocks"];
const FIELDS: Record<BoardType, readonly string[]> = {
    nodes: ["id", "itemId", "position", "notSide"],
    arrows: ["id", "startNodeId", "endNodeId", "waypoints"],
    notBlocks: ["id", "position", "machineId"],
};
const ID_PREFIXES = { nodes: "node", arrows: "arrow", notBlocks: "not-block" };
const lists = { nodes: new Map<string, NodeData>(), arrows: new Map<string, ArrowData>(), notBlocks: new Map<string, NotBlockData>() };
let lastNumber = 0;

export const emptyBoard = (): Boards => ({ nodes: [], arrows: [], notBlocks: [] });

// Draws the open board. It runs at once, so the page never shows old data.
let draw: (options?: DrawOptions) => void = () => {};
export function onBoardChange(callback: typeof draw) {
    draw = callback;
}
export const redrawBoard = () => draw();

/* ---- Reading ---- */
const listOf = (id: string) => Object.values(lists).find((list) => list.has(id));
export const get = (id: string): BoardObject | undefined => listOf(id)?.get(id);

// Everything on all boards, as in a project file.
export const allBoards = (): Boards => ({
    nodes: [...lists.nodes.values()], arrows: [...lists.arrows.values()], notBlocks: [...lists.notBlocks.values()],
});

// The part of a project that is on the board of one state machine.
export function boardIn({ items, nodes, arrows, notBlocks }: ProjectContents, machineId: string): Boards {
    const itemIds = new Set(items.filter((item) => store.machineIdOf(item) === machineId).map(({ id }) => id));
    const ownNodes = nodes.filter(({ itemId }) => itemIds.has(itemId));
    const nodeIds = new Set(ownNodes.map(({ id }) => id));
    return {
        nodes: ownNodes,
        arrows: arrows.filter(({ startNodeId }) => nodeIds.has(startNodeId)),
        notBlocks: notBlocks.filter((block) => block.machineId === machineId),
    };
}
export const boardOf = (machineId: string) => boardIn({ items: store.list(), ...allBoards() }, machineId);

// The places of a state or trigger: at most one for a state, any number for a trigger.
export const placesOf = (itemId: string) => [...lists.nodes.values()].filter((node) => node.itemId === itemId);

export const arrowBetween = (startNodeId: string, endNodeId: string) =>
    [...lists.arrows.values()].find((arrow) => arrow.startNodeId === startNodeId && arrow.endNodeId === endNodeId) ?? null;

/* ---- Changing ---- */
function put(type: BoardType, item: BoardObject) {
    const known = Object.fromEntries(FIELDS[type].map((field) => [field, item[field as keyof BoardObject]]));
    (lists[type] as Map<string, unknown>).set(item.id, freeze(structuredClone(known)));
}

function freeId(type: BoardType) {
    let id;
    do id = `${ID_PREFIXES[type]}-${++lastNumber}`; while (get(id));
    return id;
}

// Without these checks, one mistake would make a project that cannot be loaded again.
function checkNew(type: BoardType, fields: object) {
    if (type === "nodes") {
        const { itemId } = fields as NodeData;
        const item = store.get(itemId);
        if (!item) throw new Error(`No entity: ${itemId}`);
        if (item.kind === "state" && placesOf(itemId).length) throw new Error(`Already on the board: ${item.name}`);
    }
    if (type === "arrows") {
        const { startNodeId, endNodeId } = fields as ArrowData;
        if (!lists.nodes.has(startNodeId) || !lists.nodes.has(endNodeId)) throw new Error("An arrow needs two nodes");
        if (arrowBetween(startNodeId, endNodeId)) throw new Error("There is an arrow already");
    }
}

// Returns what was added.
export function add<T extends BoardType>(type: T, fields: Omit<ObjectByType[T], "id">) {
    checkNew(type, fields);
    const id = freeId(type);
    put(type, { ...fields, id } as ObjectByType[T]);
    draw();
    changed();
    return get(id) as ObjectByType[T];
}

// Changes several at once: a list of [id, fields]. This is no undo step yet, because a drag has many of these.
// The end of the drag calls changed(). Leaves out what was deleted in the meantime.
export function move(changes: readonly (readonly [id: string, fields: BoardChanges])[]) {
    for (const [id, fields] of changes) {
        const type = TYPES.find((name) => lists[name].has(id));
        if (type) put(type, { ...get(id), ...fields } as BoardObject);
    }
    draw();
}

export function update(id: string, fields: BoardChanges) {
    move([[id, fields]]);
    changed();
}

// Arrows go with their nodes.
export function remove(...ids: string[]) {
    const gone = new Set(ids);
    for (const { id, startNodeId, endNodeId } of lists.arrows.values()) {
        if (gone.has(startNodeId) || gone.has(endNodeId)) gone.add(id);
    }
    for (const id of gone) listOf(id)?.delete(id);
    draw();
    changed();
}

// Call this after the store has the entities.
export function replaceAll(project: Boards) {
    for (const type of TYPES) {
        lists[type].clear();
        for (const item of project[type]) put(type, item);
    }
    draw({ isReplaced: true });
    changed();
}
