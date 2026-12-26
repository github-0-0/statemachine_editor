// The source of truth for what is on the boards of all state machines: nodes, arrows and NOT blocks, keyed by ID.
// They are frozen: change them through these functions. The page only draws them.
import { changed } from "./changes.ts";
import { freeze } from "./freeze.ts";
import * as store from "./store.ts";

// The lists and fields are those of a project file.
const FIELDS = {
    nodes: ["id", "itemId", "position", "notSide"],
    arrows: ["id", "startNodeId", "endNodeId", "waypoints"],
    notBlocks: ["id", "position", "machineId"],
};
const ID_PREFIXES = { nodes: "node", arrows: "arrow", notBlocks: "not-block" };
const lists = { nodes: new Map(), arrows: new Map(), notBlocks: new Map() };
let lastNumber = 0;

export const emptyBoard = () => ({ nodes: [], arrows: [], notBlocks: [] });

// Draws the open board. It runs at once, so the page never shows old data.
let draw = () => {};
export function onBoardChange(callback) {
    draw = callback;
}
export const redrawBoard = () => draw();

/* ---- Reading ---- */
const listOf = (id) => Object.values(lists).find((list) => list.has(id));
export const get = (id) => listOf(id)?.get(id);

// Everything on all boards, as in a project file.
export const allBoards = () => ({
    nodes: [...lists.nodes.values()], arrows: [...lists.arrows.values()], notBlocks: [...lists.notBlocks.values()],
});

// The part of a project that is on the board of one state machine.
export function boardIn({ items, nodes, arrows, notBlocks }, machineId) {
    const itemIds = new Set(items.filter((item) => item.machineId === machineId).map(({ id }) => id));
    const ownNodes = nodes.filter(({ itemId }) => itemIds.has(itemId));
    const nodeIds = new Set(ownNodes.map(({ id }) => id));
    return {
        nodes: ownNodes,
        arrows: arrows.filter(({ startNodeId }) => nodeIds.has(startNodeId)),
        notBlocks: notBlocks.filter((block) => block.machineId === machineId),
    };
}
export const boardOf = (machineId) => boardIn({ items: store.list(), ...allBoards() }, machineId);

// The places of a state or trigger: at most one for a state, any number for a trigger.
export const placesOf = (itemId) => [...lists.nodes.values()].filter((node) => node.itemId === itemId);

export const arrowBetween = (startNodeId, endNodeId) =>
    [...lists.arrows.values()].find((arrow) => arrow.startNodeId === startNodeId && arrow.endNodeId === endNodeId) ?? null;

/* ---- Changing ---- */
function put(type, item) {
    const known = Object.fromEntries(FIELDS[type].map((field) => [field, item[field]]));
    lists[type].set(item.id, freeze(structuredClone(known)));
}

function freeId(type) {
    let id;
    do id = `${ID_PREFIXES[type]}-${++lastNumber}`; while (get(id));
    return id;
}

// Without these checks, one mistake would make a project that cannot be loaded again.
function checkNew(type, { itemId, startNodeId, endNodeId }) {
    if (type === "nodes") {
        const item = store.get(itemId);
        if (!item) throw new Error(`No entity: ${itemId}`);
        if (item.kind === "state" && placesOf(itemId).length) throw new Error(`Already on the board: ${item.name}`);
    }
    if (type === "arrows") {
        if (!lists.nodes.has(startNodeId) || !lists.nodes.has(endNodeId)) throw new Error("An arrow needs two nodes");
        if (arrowBetween(startNodeId, endNodeId)) throw new Error("There is an arrow already");
    }
}

// `type` is "nodes", "arrows" or "notBlocks". Returns what was added.
export function add(type, fields) {
    checkNew(type, fields);
    const id = freeId(type);
    put(type, { ...fields, id });
    draw();
    changed();
    return get(id);
}

// Changes several at once: a list of [id, fields]. This is no undo step yet, because a drag has many of these.
// The end of the drag calls changed(). Leaves out what was deleted in the meantime.
export function move(changes) {
    for (const [id, fields] of changes) {
        const type = Object.keys(lists).find((name) => lists[name].has(id));
        if (type) put(type, { ...get(id), ...fields });
    }
    draw();
}

export function update(id, fields) {
    move([[id, fields]]);
    changed();
}

// Arrows go with their nodes.
export function remove(...ids) {
    const gone = new Set(ids);
    for (const { id, startNodeId, endNodeId } of lists.arrows.values()) {
        if (gone.has(startNodeId) || gone.has(endNodeId)) gone.add(id);
    }
    for (const id of gone) listOf(id)?.delete(id);
    draw();
    changed();
}

// Call this after the store has the entities.
export function replaceAll(project) {
    for (const [type, list] of Object.entries(lists)) {
        list.clear();
        for (const item of project[type]) put(type, item);
    }
    draw({ isReplaced: true });
    changed();
}
