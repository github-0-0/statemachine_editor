// Adding to the board, in a place that is free, and deleting from it.
import * as boards from "../core/boards.ts";
import { DEFAULT_STAYS, isDefaultState } from "../core/default-state.ts";
import { snap } from "../core/grid.ts";
import { openMachine } from "../core/machines.ts";
import { showRefusal } from "../ui/banner.ts";
import { graphObjects, isNode } from "./board.ts";
import { findPlace, placeNear } from "./placement.ts";
import { selectNodes, selection } from "./selection.ts";
import { scrollIntoView } from "./viewport.ts";

// It can only be measured on the page, so it is added first and then gets its place.
function addAndPlace(type, fields, findPosition) {
    const { id } = boards.add(type, { ...fields, position: [0, 0] });
    const added = graphObjects.get(id);
    boards.update(id, { position: snap(findPosition(added)) });
    scrollIntoView(added.box);
    return added;
}

// Puts a state or trigger on the board, close to `point`, or else in a free place in view.
export const addNode = ({ id: itemId }, point = null) => addAndPlace("nodes", { itemId, notSide: null },
    (node) => (point ? placeNear(point, node) : findPlace(node)));

export const addNotBlock = () => addAndPlace("notBlocks", { machineId: openMachine().id }, findPlace);

export const addArrow = (from, to) => boards.add("arrows", { startNodeId: from.id, endNodeId: to.id, waypoints: [] });

// Puts each selected trigger on the board once more, and selects these copies.
export function copySelectedTriggers() {
    const triggers = [...selection].filter(({ kind }) => kind === "trigger");
    if (triggers.length) selectNodes(triggers.map(({ data }) => addNode(data)));
}

// Removes what the user chose, except for the default state.
export function removeFromBoard(objects) {
    const left = objects.filter((object) => !(isNode(object) && isDefaultState(object.data)));
    if (objects.length && !left.length) showRefusal(DEFAULT_STAYS);
    if (left.length) boards.remove(...left.map(({ id }) => id));
}
