import { FORMAT, VERSION, parseProject } from "./validate.js";
import { selection, setSelected } from "../graph/selection.js";
// Converts the board to plain JSON and back.
import { graphObjects, keepOnBoard } from "../graph/board.js";
import { Node } from "../graph/node.js";
import { Arrow } from "../graph/arrow.js";
import { NotBlock } from "../graph/not-block.js";
import * as store from "./store.js";

function position(el) {
    const match = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px/.exec(el.style.transform);
    const [dx, dy] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
    return [parseFloat(el.style.left) + dx, parseFloat(el.style.top) + dy];
}

const emptyGraph = () => ({ format: FORMAT, version: VERSION, items: [], nodes: [], arrows: [], notBlocks: [] });
export const EMPTY_PROJECT = JSON.stringify(emptyGraph());

export function serializeGraph() {
    const graph = { ...emptyGraph(), items: store.list() };
    for (const object of graphObjects.values()) {
        const { id } = object;
        if (object instanceof Node) {
            graph.nodes.push({ id, itemId: object.data.id, position: position(object.el), notSide: object.notSide });
        } else if (object instanceof Arrow) {
            const { startNodeId, endNodeId, waypoints } = object;
            graph.arrows.push({ id, startNodeId, endNodeId, waypoints });
        } else if (object instanceof NotBlock) {
            graph.notBlocks.push({ id, position: position(object.el) });
        }
    }
    return JSON.stringify(graph);
}

// The smallest node, for a name of one letter. A longer one can stick out past the right edge.
const NODE_SIZE = [40, 60];
const NOT_SIZE = [60, 60];

// Loading moves anything off the board to its nearest edge. Undo and redo are exact: a snapshot
// that changes when it is restored would count as a new edit.
export function restoreGraph(json, { exact = false } = {}) {
    const { items, nodes, arrows, notBlocks } = parseProject(json);
    if (!exact) {
        for (const n of nodes) n.position = keepOnBoard(n.position, NODE_SIZE);
        for (const a of arrows) a.waypoints = a.waypoints.map((point) => keepOnBoard(point));
        for (const block of notBlocks) block.position = keepOnBoard(block.position, NOT_SIZE);
    }

    const selected = [...selection].map((object) => object.id);
    const focused = [...graphObjects.values()].find(({ handle }) => handle && handle === document.activeElement);
    for (const object of [...graphObjects.values()]) {
        if (graphObjects.has(object.id)) object.remove();
    }
    store.replaceAll(items);
    for (const n of nodes) {
        new Node(store.get(n.itemId), n.position, n.id).setNot(n.notSide);
    }
    Node.refreshLabels();
    for (const a of arrows) new Arrow(a.startNodeId, a.waypoints, a.endNodeId, a.id);
    for (const block of notBlocks) new NotBlock(block.position, block.id);
    for (const id of selected) {
        if (graphObjects.has(id)) setSelected(graphObjects.get(id), true);
    }
    graphObjects.get(focused?.id)?.handle?.focus({ preventScroll: true });
}
