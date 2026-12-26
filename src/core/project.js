// The whole project: to plain JSON and back, and what changes entities together with their boards.
import * as boards from "./boards.js";
import { changed } from "./changes.js";
import { isDefaultState, withDefaultStates } from "./default-state.js";
import { keepOnBoard, snap } from "./grid.js";
import { MAIN_MACHINE, openMachine, setOpenMachine } from "./machines.js";
import * as store from "./store.js";
import { FORMAT, VERSION, parseProject } from "./validate.js";

const emptyProject = { format: FORMAT, version: VERSION, items: [MAIN_MACHINE], ...boards.emptyBoard() };
export const EMPTY_PROJECT = JSON.stringify(withDefaultStates(emptyProject));

export const serializeGraph = () => JSON.stringify({ format: FORMAT, version: VERSION, items: store.list(), ...boards.allBoards() });

// The smallest node, for a name of one letter. A longer one can stick out past the right edge.
const NODE_SIZE = [40, 60];
const NOT_SIZE = [60, 60];

// Puts everything on the board and its grid.
function tidy({ items, nodes, arrows, notBlocks }) {
    const place = (point, size) => snap(keepOnBoard(point, size));
    return {
        items,
        nodes: nodes.map((node) => ({ ...node, position: place(node.position, NODE_SIZE) })),
        arrows: arrows.map((arrow) => ({ ...arrow, waypoints: arrow.waypoints.map((point) => place(point)) })),
        notBlocks: notBlocks.map((block) => ({ ...block, position: place(block.position, NOT_SIZE) })),
    };
}

// The state machine to show after an undo or redo: the open one, unless only another one changed.
function machineToShow(before, after) {
    const contents = (project) => new Map(project.items.filter(({ kind }) => kind === "machine").map(({ id }) =>
        [id, JSON.stringify([boards.boardIn(project, id), project.items.filter(({ machineId }) => machineId === id)])]));
    const [old, next] = [contents(before), contents(after)];
    const openId = openMachine().id;
    const changedIds = [...next.keys()].filter((id) => next.get(id) !== old.get(id));
    return next.has(openId) && (changedIds.includes(openId) || !changedIds.length) ? openId : changedIds[0] ?? null;
}

// Loading tidies the board. Undo and redo are exact: a snapshot that changes when it is restored would count as a new edit.
export function restoreGraph(json, { exact = false } = {}) {
    const parsed = parseProject(json);
    const project = exact ? parsed : tidy(parsed);
    const nextId = exact ? machineToShow(JSON.parse(serializeGraph()), JSON.parse(json)) : null;
    store.replaceAll(project.items);
    setOpenMachine(nextId);
    boards.replaceAll(project);
}

// Puts another state machine on the board.
export function showMachine(id) {
    if (id === openMachine().id || store.get(id)?.kind !== "machine") return;
    setOpenMachine(id);
    boards.redrawBoard();
    changed(); // redraws; it is not an undo step
}

// Adds a state machine that has only its default state.
export function addMachine(name) {
    const machine = store.add("machine", { name });
    const { items, nodes: [node] } = withDefaultStates({ items: [machine], ...boards.emptyBoard() });
    const { id: itemId } = store.add("state", items.find(isDefaultState));
    boards.add("nodes", { ...node, itemId });
    return machine;
}

// Deletes an entity and all its places on the board.
export function removeEntity(id) {
    boards.remove(...boards.placesOf(id).map((node) => node.id));
    store.remove(id);
}

// Deletes a state machine with its states and triggers. The last one stays.
export function removeMachine(id) {
    const [next] = store.list("machine").filter((machine) => machine.id !== id);
    if (!next) return;
    if (openMachine().id === id) showMachine(next.id);
    boards.remove(...boards.boardOf(id).notBlocks.map((block) => block.id));
    for (const { id: ownId, machineId } of store.list("state", "trigger")) if (machineId === id) removeEntity(ownId);
    store.remove(id);
}
