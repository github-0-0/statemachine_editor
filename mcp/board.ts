// Changes what is on the board of a state machine. An assistant thinks in paths, from a state through triggers to a state,
// and not in nodes and arrows.
import * as boards from "../src/core/boards.ts";
import { freePlaceNear, isDefaultState, widthOf } from "../src/core/default-state.ts";
import { GRID } from "../src/core/grid.ts";
import * as store from "../src/core/store.ts";
import type { Boards, Machine, NodeData, Point, State, Trigger } from "../src/core/types.ts";
import { layoutNode, layoutNotBlock, organizedPlaces } from "../src/layout/organize.ts";

const BELOW = 100; // from the top of a node to that of the next one

// A trigger on a path. With a NOT, the path is open while the trigger is false.
export interface Step {
    readonly trigger: Trigger;
    readonly not: boolean;
}
type Route = readonly NodeData[]; // a state, any number of triggers, and a state

const itemOf = ({ itemId }: NodeData) => store.get(itemId) as State | Trigger;
const isState = (node: NodeData) => itemOf(node).kind === "state";
const labelOf = ({ name }: Trigger, not: boolean) => (not ? `NOT ${name}` : name);

/* ---- Reading ---- */
function routesOn({ nodes, arrows }: Boards): Route[] {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    function* from(route: Route): Generator<Route> {
        for (const { startNodeId, endNodeId } of arrows) {
            if (startNodeId !== route.at(-1)!.id) continue;
            const next = byId.get(endNodeId)!;
            if (isState(next)) yield [...route, next];
            else if (!route.includes(next)) yield* from([...route, next]); // going round in a circle adds nothing
        }
    }
    return nodes.filter(isState).flatMap((node) => [...from([node])]);
}

export const describePaths = (machineId: string) => routesOn(boards.boardOf(machineId)).map((route) => ({
    from: itemOf(route[0]).name,
    triggers: route.slice(1, -1).map((node) => labelOf(itemOf(node) as Trigger, node.notSide !== null)),
    to: itemOf(route.at(-1)!).name,
}));

const isRouteOf = (route: Route, from: State, steps: readonly Step[], to: State) => {
    const inner = route.slice(1, -1);
    return route[0].itemId === from.id && route.at(-1)!.itemId === to.id && inner.length === steps.length
        && inner.every((node, i) => node.itemId === steps[i].trigger.id && (node.notSide !== null) === steps[i].not);
};

/* ---- Places ---- */
// Text can only be measured in a browser. This is close for most names, and nodes have even widths in squares of the grid.
const guessWidth = (node: NodeData) => Math.ceil((35 + 9 * itemOf(node).name.length) / GRID / 2) * 2 * GRID;

function boxesOn(machineId: string) {
    const { nodes, notBlocks } = boards.boardOf(machineId);
    return [...nodes.map((node) => ({ position: node.position, width: widthOf(itemOf(node).name) })), ...notBlocks.map(({ position }) => ({ position, width: 60 }))];
}

function addNode(item: State | Trigger, near: NodeData | undefined, not = false) {
    const point: Point = near ? [near.position[0], near.position[1] + BELOW] : [GRID, GRID];
    const position = freePlaceNear(point, boxesOn(item.machineId), widthOf(item.name));
    return boards.add("nodes", { itemId: item.id, position, notSide: not ? "left" : null });
}

// A state is on the board only once.
export const placeState = (state: State, near?: NodeData) => boards.placesOf(state.id)[0] ?? addNode(state, near);

// Moves everything on the board, like the Organize button.
export function organize({ id, name }: Machine) {
    const { nodes, arrows, notBlocks } = boards.boardOf(id);
    const start = nodes.find((node) => isDefaultState(itemOf(node)));
    const items = [...nodes.map((node) => layoutNode(node.id, itemOf(node).kind, guessWidth(node), node.notSide)), ...notBlocks.map((block) => layoutNotBlock(block.id))];
    const places = organizedPlaces(items, arrows, start?.id);
    if (!places) throw new Error(`There is not enough room on the board to organize ${name}.`);
    boards.move(places);
}

/* ---- Paths ---- */
// Each path goes through its own copies of its triggers. With shared ones, any way in could take any way out.
export function addPath(from: State, steps: readonly Step[], to: State) {
    if (from === to && !steps.length) throw new Error("A path from a state to itself needs a trigger.");
    if (routesOn(boards.boardOf(from.machineId)).some((route) => isRouteOf(route, from, steps, to))) throw new Error("There is such a path already.");
    const route = [placeState(from)];
    for (const { trigger, not } of steps) route.push(looseCopy(trigger, not, route) ?? addNode(trigger, route.at(-1), not));
    route.push(placeState(to, route.at(-1)));
    route.slice(1).forEach((node, i) => boards.add("arrows", { startNodeId: route[i].id, endNodeId: node.id, waypoints: [] }));
}

// A copy that is on the board already, but not connected yet.
function looseCopy({ id }: Trigger, not: boolean, route: Route) {
    const { arrows } = boards.allBoards();
    return boards.placesOf(id).find((node) => (node.notSide !== null) === not && !route.includes(node)
        && !arrows.some(({ startNodeId, endNodeId }) => [startNodeId, endNodeId].includes(node.id)));
}

const arrowsOf = (route: Route) => route.slice(1).map((node, i) => boards.arrowBetween(route[i].id, node.id)!.id);

// Removes the arrows that no other path uses, and the copies of triggers that then have none.
export function removePath(from: State, steps: readonly Step[], to: State) {
    const routes = routesOn(boards.boardOf(from.machineId));
    const gone = routes.filter((route) => isRouteOf(route, from, steps, to));
    if (!gone.length) throw new Error("There is no such path. Name its triggers in their order, and those with a NOT.");
    const kept = new Set(routes.filter((route) => !gone.includes(route)).flatMap(arrowsOf));
    const ownArrows = gone.map((route) => arrowsOf(route).filter((id) => !kept.has(id)));
    if (ownArrows.some((own) => !own.length)) {
        throw new Error("Its triggers are shared with other paths, so it cannot be removed alone. Remove those too, and add again what should stay.");
    }
    boards.remove(...ownArrows.flat());
    const { arrows } = boards.allBoards();
    const isLoose = ({ id }: NodeData) => !arrows.some(({ startNodeId, endNodeId }) => [startNodeId, endNodeId].includes(id));
    const triggers = new Set(gone.flatMap((route) => route.slice(1, -1)));
    boards.remove(...[...triggers].filter(isLoose).map(({ id }) => id));
}
