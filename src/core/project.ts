// The whole project: to plain JSON and back, and what changes entities together with their boards.
import * as boards from "./boards.ts";
import { changed } from "./changes.ts";
import { isDefaultState, withDefaultStates } from "./default-state.ts";
import { keepOnBoard, snap } from "./grid.ts";
import { MAIN_MACHINE, openMachine, pathToOpen, setOpenMachine, statesOf } from "./machines.ts";
import * as store from "./store.ts";
import type { Entity, Point, ProjectContents, Size, State } from "./types.ts";
import { FORMAT, VERSION, parseProject } from "./validate.ts";

const emptyProject = { format: FORMAT, version: VERSION, items: [MAIN_MACHINE], ...boards.emptyBoard() };
export const EMPTY_PROJECT = JSON.stringify(withDefaultStates(emptyProject));

export const serializeGraph = () => JSON.stringify({ format: FORMAT, version: VERSION, items: store.list(), ...boards.allBoards() });

// The smallest node, for a name of one letter. A longer one can stick out past the right edge.
const NODE_SIZE: Size = [40, 60];
const NOT_SIZE: Size = [60, 60];

// Puts everything on the board and its grid.
function tidy({ items, nodes, arrows, notBlocks }: ProjectContents): ProjectContents {
    const place = (point: Point, size?: Size) => snap(keepOnBoard(point, size));
    return {
        items,
        nodes: nodes.map((node) => ({ ...node, position: place(node.position, NODE_SIZE) })),
        arrows: arrows.map((arrow) => ({ ...arrow, waypoints: arrow.waypoints.map((point) => place(point)) })),
        notBlocks: notBlocks.map((block) => ({ ...block, position: place(block.position, NOT_SIZE) })),
    };
}

// The state machine to show after an undo or redo: the open one, unless only another one changed.
function machineToShow(before: ProjectContents, after: ProjectContents) {
    const itemsOf = (items: readonly Entity[], id: string) => items.filter((item) => store.machineIdOf(item) === id);
    const contents = (project: ProjectContents) => new Map(project.items.filter(({ kind }) => kind === "machine").map(({ id }) =>
        [id, JSON.stringify([boards.boardIn(project, id), itemsOf(project.items, id)])]));
    const [old, next] = [contents(before), contents(after)];
    const openId = openMachine().id;
    const changedIds = [...next.keys()].filter((id) => next.get(id) !== old.get(id));
    return next.has(openId) && (changedIds.includes(openId) || !changedIds.length) ? openId : changedIds[0] ?? null;
}

// Loading tidies the board. Undo and redo are exact: a snapshot that changes when it is restored would count as a new edit.
export function restoreGraph(json: string, { exact = false } = {}) {
    const parsed = parseProject(json);
    const project = exact ? parsed : tidy(parsed);
    const nextId = exact ? machineToShow(JSON.parse(serializeGraph()), JSON.parse(json)) : null;
    store.replaceAll(project.items);
    setOpenMachine(nextId);
    boards.replaceAll(project);
}

// Puts another state machine on the board. `aboveIds` are the machines that the user came through, from the top down.
export function showMachine(id: string, aboveIds: readonly string[] = []) {
    if (store.get(id)?.kind !== "machine") return;
    const isOpen = id === openMachine().id;
    if (isOpen && !aboveIds.length) return;
    setOpenMachine(id, aboveIds);
    if (!isOpen) boards.redrawBoard();
    changed(); // redraws; it is not an undo step
}

const defaultStateOf = (machineId: string) => statesOf(machineId).find(isDefaultState)!;

// Puts one machine below another: while the upper one is in its default state, so is the lower one.
function link(upperId: string, lowerId: string) {
    store.edit(defaultStateOf(upperId).id, ({ assignments }: State) => ({ assignments: { ...assignments, [lowerId]: defaultStateOf(lowerId).id } }));
}

// Removes what link() added, before the lower machine is deleted. What the user chose stays, to be shown as a problem.
function unlink(lowerId: string) {
    const { id: stateId } = defaultStateOf(lowerId);
    for (const { id, assignments } of store.list("state").filter(isDefaultState)) {
        if (assignments?.[lowerId] !== stateId) continue;
        store.edit(id, ({ assignments: { [lowerId]: _, ...others } = {}, notAwaited = [] }: State) => {
            const awaited = notAwaited.filter((other) => other !== lowerId);
            return { assignments: others, notAwaited: awaited.length ? awaited : undefined };
        });
    }
}

// Where a new machine goes in the tree.
export interface Place {
    readonly side: "above" | "below";
    readonly machineId: string;
}

// Adds a state machine that has only its default state. Without a place, it is not linked to another one.
export function addMachine(name: string, place?: Place) {
    const machine = store.add("machine", { name });
    const { items, nodes: [node] } = withDefaultStates<ProjectContents>({ items: [machine], ...boards.emptyBoard() });
    const { id: itemId } = store.add("state", items.find(isDefaultState) as State);
    boards.add("nodes", { ...node, itemId });
    if (place?.side === "above") link(machine.id, place.machineId);
    if (place?.side === "below") link(place.machineId, machine.id);
    return machine;
}

// Adds a copy of a state machine: its states and triggers with what they choose, and its board. No other machine runs
// the copy. Returns the copy.
export function duplicateMachine(id: string) {
    const source = store.getAs("machine", id)!;
    const board = boards.boardOf(id);
    const own = store.list("state", "trigger").filter(({ machineId }) => machineId === id);
    const name = store.nameOrNext(source.name, store.list("machine").map((machine) => machine.name));
    const copy = store.add("machine", { ...source, id: undefined, name });

    const newIds = new Map<string, string>(); // of the items and nodes, by the old ID
    for (const item of own) {
        const fields = { ...item, id: undefined, machineId: copy.id };
        newIds.set(item.id, store.add(item.kind, fields as Omit<State, "id">).id);
    }
    for (const node of board.nodes) newIds.set(node.id, boards.add("nodes", { ...node, itemId: newIds.get(node.itemId)! }).id);
    for (const { startNodeId, endNodeId, waypoints } of board.arrows) {
        boards.add("arrows", { startNodeId: newIds.get(startNodeId)!, endNodeId: newIds.get(endNodeId)!, waypoints });
    }
    for (const { position } of board.notBlocks) boards.add("notBlocks", { position, machineId: copy.id });
    return copy;
}

// Deletes an entity and all its places on the board.
export function removeEntity(id: string) {
    boards.remove(...boards.placesOf(id).map((node) => node.id));
    store.remove(id);
}

// Deletes a state machine with its states and triggers. The last one stays.
export function removeMachine(id: string) {
    const [next] = store.list("machine").filter((machine) => machine.id !== id);
    if (!next) return;
    if (openMachine().id === id) showMachine((pathToOpen().at(-2) ?? next).id);
    unlink(id);
    boards.remove(...boards.boardOf(id).notBlocks.map((block) => block.id));
    for (const { id: ownId, machineId } of store.list("state", "trigger")) if (machineId === id) removeEntity(ownId);
    store.remove(id);
}
