// What is still missing before the state machines can work. Not wrong, only unfinished: what contradicts itself is
// in problems.js.
import { statesOf } from "./machines.js";
import { BUTTONS, TRIGGER_TEMPLATES } from "./registry.js";
import * as store from "./store.js";

const isLink = ([, , type]) => store.KINDS.includes(type);

// The settings that a trigger cannot work without: { path, text }.
function missingSettings({ name, source, symbol, templateId, params }) {
    if (source === "custom") return symbol ? [] : [{ path: ["symbol"], text: `${name}: enter its symbol` }];
    return (TRIGGER_TEMPLATES[templateId]?.params ?? []).flatMap((param) => {
        const [key, label, type] = param;
        const value = params[key];
        if (!value && (isLink(param) || type === "button")) return [{ path: [key], text: `${name}: choose a ${label.toLowerCase()}` }];
        if (type === "button" && !Object.hasOwn(BUTTONS, value)) return [{ path: [key], text: `${name}: "${value}" is not a button` }];
        return [];
    });
}

// The IDs of these nodes and of all that can be reached from them.
function withReachable(nodeIds, arrows) {
    const reached = new Set(nodeIds);
    for (const id of reached) { // also visits what is added on the way
        for (const { startNodeId, endNodeId } of arrows) if (startNodeId === id) reached.add(endNodeId);
    }
    return reached;
}

// Nodes without a way in or out: { nodeId, itemId, text }. Of several that hang together, only the first one is named.
function looseEnds({ nodes, arrows }, defaultStateId) {
    if (nodes.length < 2) return []; // just started
    const hasWayIn = new Set(arrows.map(({ endNodeId }) => endNodeId));
    const hasWayOut = new Set(arrows.map(({ startNodeId }) => startNodeId));
    const nameOf = ({ itemId }) => store.get(itemId).name;
    const isStart = ({ itemId }) => itemId === defaultStateId;
    const loose = [];
    const report = (node, text) => loose.push({ nodeId: node.id, itemId: node.itemId, text: `${nameOf(node)} ${text}` });

    for (const node of nodes) {
        const [isIn, isOut] = [hasWayIn.has(node.id) || isStart(node), hasWayOut.has(node.id)];
        if (!isOut) report(node, isIn ? "leads nowhere yet" : "is not connected yet");
        // Without a default state, it could be the state to start in.
        else if (!isIn && (defaultStateId || store.get(node.itemId).kind === "trigger")) report(node, "has no way in yet");
    }

    const start = nodes.find(isStart);
    if (!start) return loose;
    const reached = withReachable([start.id, ...nodes.filter(({ id }) => !hasWayIn.has(id)).map(({ id }) => id)], arrows);
    for (const node of nodes) { // what is left goes round in a circle
        if (reached.has(node.id) || store.get(node.itemId).kind !== "state") continue;
        report(node, `cannot be reached from ${nameOf(start)}`);
        for (const id of withReachable([node.id], arrows)) reached.add(id);
    }
    return loose;
}

function unfinishedIn(machine, board) {
    const { id, name, defaultStateId } = machine;
    const used = new Set(board.nodes.map(({ itemId }) => itemId));
    const triggers = store.list("trigger").filter((trigger) => used.has(trigger.id)); // others are only kept for later
    return [
        ...(statesOf(id).length && !defaultStateId ? [{ text: `${name} has no default state`, entityId: id, path: ["defaultStateId"] }] : []),
        ...triggers.flatMap((trigger) => missingSettings(trigger).map((missing) => ({ ...missing, entityId: trigger.id }))),
        ...looseEnds(board, defaultStateId).map(({ nodeId, itemId, text }) => ({ text, entityId: itemId, nodeId, path: [] })),
        ...board.notBlocks.map((block) => ({ text: "A NOT block is not on a trigger", entityId: id, nodeId: block.id, path: [] })),
    ];
}

// Has the same form as findProblems(), and also the `nodeId` if it is about one place on the board.
export function findUnfinished(boardOf) {
    const machines = store.list("machine");
    return machines.flatMap((machine) => unfinishedIn(machine, boardOf(machine.id))
        .map((item) => (machines.length < 2 || item.entityId === machine.id && !item.nodeId ? item : { ...item, text: `${item.text} (${machine.name})` })));
}
