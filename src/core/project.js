import { FORMAT, VERSION, parseProject } from "./validate.js";
import { selection, setSelected } from "../graph/selection.js";
// Converts the board to plain JSON and back.
import { graphObjects } from "../graph/board.js";
import { Node } from "../graph/node.js";
import { Arrow } from "../graph/arrow.js";
import { NotBlock } from "../graph/not-block.js";
import * as store from "./store.js";

function position(el) {
    const match = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px/.exec(el.style.transform);
    const [dx, dy] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
    return [parseFloat(el.style.left) + dx, parseFloat(el.style.top) + dy];
}

export function serializeGraph() {
    const graph = { format: FORMAT, version: VERSION, items: store.list(), templates: store.templates(), nodes: [], arrows: [], notBlocks: [] };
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

export function restoreGraph(json) {
    const { items, templates, nodes, arrows, notBlocks } = parseProject(json);

    const selected = [...selection].map((object) => object.id);
    for (const object of [...graphObjects.values()]) {
        if (graphObjects.has(object.id)) object.remove();
    }
    store.replaceAll(items, templates);
    for (const n of nodes) {
        new Node(store.get(n.itemId), n.position, n.id).setNot(n.notSide);
    }
    for (const a of arrows) new Arrow(a.startNodeId, a.waypoints, a.endNodeId, a.id);
    for (const block of notBlocks) new NotBlock(block.position, block.id);
    for (const id of selected) {
        if (graphObjects.has(id)) setSelected(graphObjects.get(id), true);
    }
}
