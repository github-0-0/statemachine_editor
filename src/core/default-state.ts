import * as store from "./store.ts";
import type { Entity, Machine, NodeData, Point, ProjectContents, Size, State } from "./types.ts";

// Each state machine has one state with this name, always on the board. The machine starts in it. It can be neither
// renamed nor deleted.
export const DEFAULT_STATE = "DEFAULT";
export const DEFAULT_STAYS = `${DEFAULT_STATE} stays as it is: each state machine starts in it.`;

export const isDefaultState = (entity: Entity | undefined) => entity?.kind === "state" && entity.name === DEFAULT_STATE;

const FIRST_PLACE: Point = [20, 20]; // where placement.ts puts the first state too
const SIZE: Size = [120, 60];
const LAST_PLACE: Point = [3000, 3800]; // still on the board
const GAP = 40;
const STEP = 40;

// Something on the board. Its width is only a guess.
export interface Place {
    position: Point;
    width: number;
}
// Up to version 5, a machine could have any state as its default one.
type OldMachine = Machine & { defaultStateId?: string };

export const widthOf = (name: string) => 40 + 14 * name.length; // rather too wide, because text cannot be measured here

function* allPlaces(): Generator<Point> {
    for (let x = FIRST_PLACE[0]; x <= LAST_PLACE[0]; x += STEP) for (let y = FIRST_PLACE[1]; y <= LAST_PLACE[1]; y += STEP) yield [x, y];
}

// The free place closest to a point, for something of this width.
export function freePlaceNear(point: Point, boxes: readonly Place[], ownWidth = SIZE[0]): Point {
    const isFree = ([x, y]: Point) => boxes.every(({ position: [left, top], width }) =>
        x >= left + width + GAP || left >= x + ownWidth + GAP || y >= top + SIZE[1] + GAP || top >= y + SIZE[1] + GAP);
    const distance = ([x, y]: Point) => Math.hypot(x - point[0], y - point[1]);
    return [...allPlaces()].filter(isFree).sort((a, b) => distance(a) - distance(b))[0] ?? FIRST_PLACE;
}

// A free place close to the top left corner of what is on the board.
function freePlace(boxes: readonly Place[]): Point {
    if (!boxes.length) return FIRST_PLACE;
    const smallest = (axis: 0 | 1) => Math.min(...boxes.map(({ position }) => position[axis]));
    return freePlaceNear([smallest(0), smallest(1)], boxes);
}

function freeId(id: string, project: ProjectContents) {
    const partsOf = (item: Entity) => (item.kind === "subsystem" ? [...item.followers ?? [], ...item.substates ?? []] : []);
    const taken = new Set([...project.items, ...project.nodes, ...project.arrows, ...project.notBlocks,
        ...project.items.flatMap(partsOf)].map((object) => object.id));
    while (taken.has(id)) id += "-2";
    return id;
}

function withDefaultState<P extends ProjectContents>(project: P, { id: machineId, defaultStateId }: OldMachine): P {
    const states = project.items.filter((item): item is State => item.kind === "state" && item.machineId === machineId);
    let state = states.find(isDefaultState);
    let { items } = project;
    if (!state) {
        // Before, any state could be the default one. It keeps its arrows and substates, and gets the name.
        const chosen = states.find(({ id }) => id === defaultStateId);
        const next: State = { ...(chosen ?? { id: freeId(`${machineId}-default`, project), kind: "state", machineId }), name: DEFAULT_STATE };
        // A new one goes before the other states.
        const place = states.length ? items.indexOf(states[0]) : items.length;
        items = chosen ? items.map((item) => (item === chosen ? next : item)) : items.toSpliced(place, 0, next);
        state = next;
    }
    const { id: stateId } = state;
    if (project.nodes.some(({ itemId }) => itemId === stateId)) return { ...project, items };

    const byId = new Map(items.map((item) => [item.id, item]));
    const boxes = [
        ...project.nodes.map(({ itemId, position }) => ({ position, item: byId.get(itemId)! }))
            .filter(({ item }) => store.machineIdOf(item) === machineId).map(({ item, position }) => ({ position, width: widthOf(item.name) })),
        ...project.notBlocks.filter((block) => block.machineId === machineId).map(({ position }) => ({ position, width: SIZE[1] })),
    ];
    const node: NodeData = { id: freeId(`${stateId}-node`, project), itemId: stateId, position: freePlace(boxes), notSide: null };
    return { ...project, items, nodes: [node, ...project.nodes] };
}

// Gives each state machine of a project its default state, if it has none on the board yet.
export function withDefaultStates<P extends ProjectContents>(project: P): P {
    const machines = project.items.filter((item): item is OldMachine => item.kind === "machine");
    const result = machines.reduce<P>(withDefaultState, project);
    const withoutOldField = ({ defaultStateId: _, ...item }: Entity & { defaultStateId?: string }) => item as Entity;
    return { ...result, items: result.items.map(withoutOldField) };
}
