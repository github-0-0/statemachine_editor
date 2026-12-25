// Converts the project to plain JSON and back. Only the open state machine is on the board. The boards of the others
// are kept as plain data, the way they are in the file.
import { FORMAT, VERSION, parseProject } from "./validate.js";
import { isDefaultState, withDefaultStates } from "./default-state.js";
import { MAIN_MACHINE, openMachine, setOpenMachine } from "./machines.js";
import { changed } from "./changes.js";
import { dropAddMenu } from "../graph/add-menu.js";
import { deselectAll, selection, setSelected } from "../graph/selection.js";
import { closedBoards, graphObjects, keepOnBoard } from "../graph/board.js";
import { frameBoard } from "../graph/viewport.js";
import { Node } from "../graph/node.js";
import { Arrow } from "../graph/arrow.js";
import { NotBlock } from "../graph/not-block.js";
import * as store from "./store.js";

function position(el) {
    const match = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px/.exec(el.style.transform);
    const [dx, dy] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
    return [parseFloat(el.style.left) + dx, parseFloat(el.style.top) + dy];
}

const emptyBoard = () => ({ nodes: [], arrows: [], notBlocks: [] });
const emptyGraph = (items) => ({ format: FORMAT, version: VERSION, items, ...emptyBoard() });
export const EMPTY_PROJECT = JSON.stringify(withDefaultStates(emptyGraph([MAIN_MACHINE])));

function readBoard() {
    const board = emptyBoard();
    for (const object of graphObjects.values()) {
        const { id } = object;
        if (object instanceof Node) {
            board.nodes.push({ id, itemId: object.data.id, position: position(object.el), notSide: object.notSide });
        } else if (object instanceof Arrow) {
            const { startNodeId, endNodeId, waypoints } = object;
            board.arrows.push({ id, startNodeId, endNodeId, waypoints });
        } else if (object instanceof NotBlock) {
            board.notBlocks.push({ id, position: position(object.el) });
        }
    }
    return board;
}

function clearBoard() {
    dropAddMenu();
    for (const object of [...graphObjects.values()]) {
        if (graphObjects.has(object.id)) object.remove();
    }
}

function drawBoard({ nodes, arrows, notBlocks }) {
    for (const n of nodes) new Node(store.get(n.itemId), n.position, n.id).setNot(n.notSide);
    Node.refreshLabels();
    for (const a of arrows) new Arrow(a.startNodeId, a.waypoints, a.endNodeId, a.id);
    for (const block of notBlocks) new NotBlock(block.position, block.id);
}

// The nodes, arrows and NOT blocks of a state machine.
export const boardOf = (machineId) => (machineId === openMachine()?.id ? readBoard() : closedBoards.get(machineId) ?? emptyBoard());

export function serializeGraph() {
    const graph = emptyGraph(store.list());
    for (const { id: machineId } of store.list("machine")) {
        const { nodes, arrows, notBlocks } = boardOf(machineId);
        graph.nodes.push(...nodes);
        graph.arrows.push(...arrows);
        graph.notBlocks.push(...notBlocks.map((block) => ({ ...block, machineId })));
    }
    return JSON.stringify(graph);
}

// Puts another state machine on the board.
export function showMachine(id) {
    const current = openMachine();
    if (id === current.id || store.get(id)?.kind !== "machine") return;
    const next = boardOf(id);
    deselectAll();
    closedBoards.set(current.id, readBoard());
    clearBoard();
    setOpenMachine(id);
    drawBoard(next);
    closedBoards.delete(id);
    frameBoard();
    changed(); // redraws; it is not an undo step
}

// Adds a state machine that has only its default state.
export function addMachine(name) {
    const machine = store.add("machine", { name });
    const { items, nodes } = withDefaultStates({ items: [machine], ...emptyBoard() });
    store.add("state", items.find(isDefaultState));
    closedBoards.set(machine.id, { ...emptyBoard(), nodes });
    return machine;
}

// Deletes a state machine with its states and triggers. The last one stays.
export function removeMachine(id) {
    const [next] = store.list("machine").filter((machine) => machine.id !== id);
    if (!next) return;
    if (openMachine().id === id) showMachine(next.id);
    closedBoards.delete(id);
    for (const { id: ownId, machineId } of store.list("state", "trigger")) if (machineId === id) store.remove(ownId);
    store.remove(id);
}

// The board of each state machine in a file or snapshot, by machine ID.
function splitBoards({ items, nodes, arrows, notBlocks }) {
    const machineOfItem = new Map(items.map(({ id, machineId }) => [id, machineId]));
    const machineOfNode = new Map(nodes.map(({ id, itemId }) => [id, machineOfItem.get(itemId)]));
    const boards = new Map(items.filter(({ kind }) => kind === "machine").map(({ id }) => [id, emptyBoard()]));
    for (const { id, itemId, position: at, notSide } of nodes) {
        boards.get(machineOfNode.get(id)).nodes.push({ id, itemId, position: at, notSide });
    }
    for (const { id, startNodeId, endNodeId, waypoints } of arrows) {
        boards.get(machineOfNode.get(startNodeId)).arrows.push({ id, startNodeId, endNodeId, waypoints });
    }
    for (const { id, position: at, machineId } of notBlocks) boards.get(machineId).notBlocks.push({ id, position: at });
    return boards;
}

// The state machine to show after an undo or redo: the open one, unless only another one changed.
function machineToShow(before, after) {
    const contents = (graph) => new Map([...splitBoards(graph)].map(([id, board]) =>
        [id, JSON.stringify([board, graph.items.filter(({ machineId }) => machineId === id)])]));
    const [old, next] = [contents(before), contents(after)];
    const openId = openMachine()?.id;
    const changedIds = [...next.keys()].filter((id) => next.get(id) !== old.get(id));
    return next.has(openId) && (changedIds.includes(openId) || !changedIds.length) ? openId : changedIds[0] ?? null;
}

// The smallest node, for a name of one letter. A longer one can stick out past the right edge.
const NODE_SIZE = [40, 60];
const NOT_SIZE = [60, 60];

// Loading moves anything off the board to its nearest edge. Undo and redo are exact: a snapshot
// that changes when it is restored would count as a new edit.
export function restoreGraph(json, { exact = false } = {}) {
    const project = parseProject(json);
    if (!exact) {
        for (const n of project.nodes) n.position = keepOnBoard(n.position, NODE_SIZE);
        for (const a of project.arrows) a.waypoints = a.waypoints.map((point) => keepOnBoard(point));
        for (const block of project.notBlocks) block.position = keepOnBoard(block.position, NOT_SIZE);
    }
    const oldId = openMachine()?.id;
    const nextId = exact ? machineToShow(JSON.parse(serializeGraph()), JSON.parse(json)) : null;

    const selected = [...selection].map((object) => object.id);
    const focused = [...graphObjects.values()].find(({ handle }) => handle && handle === document.activeElement);
    clearBoard();
    closedBoards.clear();
    store.replaceAll(project.items);
    setOpenMachine(nextId);
    for (const [id, board] of splitBoards(project)) {
        if (id === openMachine().id) continue;
        if (!exact) {
            // Drawing puts everything on the grid. Done now, or opening this machine later would count as an edit.
            drawBoard(board);
            closedBoards.set(id, readBoard());
            clearBoard();
        } else closedBoards.set(id, board);
    }
    drawBoard(splitBoards(project).get(openMachine().id));
    if (exact && openMachine().id !== oldId) frameBoard();
    for (const id of selected) {
        if (graphObjects.has(id)) setSelected(graphObjects.get(id), true);
    }
    graphObjects.get(focused?.id)?.handle?.focus({ preventScroll: true });
}
