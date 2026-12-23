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
    const graph = { items: store.list(), nodes: [], arrows: [], notBlocks: [] };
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

const isText = (value) => typeof value === "string" && value !== "";
const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

// Returns the parsed graph, or throws. It never touches the board.
function parseGraph(json) {
    const graph = JSON.parse(json);
    const { nodes, arrows, notBlocks } = graph ?? {};
    const check = (ok) => {
        if (!ok) throw new Error("Invalid graph data");
    };
    check([nodes, arrows, notBlocks].every(Array.isArray));
    // Earlier drafts kept names on the nodes and had no item list.
    graph.items ??= nodes.map(({ itemId, type, name, symbol, description }) =>
        ({ id: itemId, kind: type, type, name, symbol, description }));
    const { items } = graph;
    check(Array.isArray(items) && items.every((e) =>
        isText(e?.id) && isText(e.name) && store.KINDS.includes(e.kind) &&
        (e.substates === undefined || (Array.isArray(e.substates) && e.substates.every((s) => isText(s?.id)))) &&
        (e.followers === undefined || (Array.isArray(e.followers) && e.followers.every((f) => isText(f?.id))))));
    const byItemId = new Map(items.map((e) => [e.id, e]));
    check(byItemId.size === items.length);
    check(nodes.every((node) => ["state", "trigger"].includes(byItemId.get(node?.itemId)?.kind)));
    for (const node of nodes) node.type = byItemId.get(node.itemId).kind;

    const all = [...nodes, ...arrows, ...notBlocks];
    check(all.every((object) => isText(object?.id)));
    check(new Set(all.map((object) => object.id)).size === all.length);

    check(nodes.every((n) =>
        isPoint(n.position) && [null, "left", "right"].includes(n.notSide) &&
        (n.type === "trigger" || n.notSide === null)));
    check(notBlocks.every((block) => isPoint(block.position)));

    const types = new Map(nodes.map((n) => [n.id, n.type]));
    const edges = new Set();
    for (const { startNodeId: from, endNodeId: to, waypoints } of arrows) {
        check(types.has(from) && types.has(to) && from !== to);
        check(types.get(from) === "trigger" || types.get(to) === "trigger");
        check(Array.isArray(waypoints) && waypoints.every(isPoint));
        edges.add(JSON.stringify([from, to]));
    }
    check(edges.size === arrows.length);
    return graph;
}

export function restoreGraph(json) {
    const { items, nodes, arrows, notBlocks } = parseGraph(json);

    const selected = [...selection].map((object) => object.id);
    for (const object of [...graphObjects.values()]) {
        if (graphObjects.has(object.id)) object.remove();
    }
    store.replaceAll(items);
    for (const n of nodes) {
        new Node(store.get(n.itemId), n.position, n.id).setNot(n.notSide);
    }
    for (const a of arrows) new Arrow(a.startNodeId, a.waypoints, a.endNodeId, a.id);
    for (const block of notBlocks) new NotBlock(block.position, block.id);
    for (const id of selected) {
        if (graphObjects.has(id)) setSelected(graphObjects.get(id), true);
    }
}
