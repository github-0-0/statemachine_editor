// What is still missing before the state machines can work. Not wrong, only unfinished: what contradicts itself is
// in problems.js.
import { DEFAULT_STATE, isDefaultState } from "./default-state.ts";
import { BUTTONS, TRIGGER_TEMPLATES } from "./registry.ts";
import * as store from "./store.ts";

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
function looseEnds({ nodes, arrows }) {
    if (nodes.length < 2) return []; // just started
    const hasWayIn = new Set(arrows.map(({ endNodeId }) => endNodeId));
    const hasWayOut = new Set(arrows.map(({ startNodeId }) => startNodeId));
    const isStart = ({ itemId }) => isDefaultState(store.get(itemId));
    const loose = [];
    const report = (node, text) => loose.push({ nodeId: node.id, itemId: node.itemId, text: `${store.get(node.itemId).name} ${text}` });

    for (const node of nodes) {
        const [isIn, isOut] = [hasWayIn.has(node.id), hasWayOut.has(node.id)];
        if (!isOut) report(node, isIn ? "leads nowhere yet" : "is not connected yet");
        else if (!isIn && !isStart(node)) report(node, "has no way in yet");
    }

    const starts = nodes.filter((node) => isStart(node) || !hasWayIn.has(node.id));
    const reached = withReachable(starts.map(({ id }) => id), arrows);
    for (const node of nodes) { // what is left goes round in a circle
        if (reached.has(node.id) || store.get(node.itemId).kind !== "state") continue;
        report(node, `cannot be reached from ${DEFAULT_STATE}`);
        for (const id of withReachable([node.id], arrows)) reached.add(id);
    }
    return loose;
}

// A subsystem or follower whose motor is still to be chosen.
function missingMotors() {
    return store.list("subsystem").flatMap(({ id, name, motorId, followers = [] }) => [
        ...(motorId ? [] : [{ text: `${name}: choose its motor`, entityId: id, path: ["motorId"] }]),
        ...followers.filter((follower) => !follower.motorId).map((follower) =>
            ({ text: `${name}: choose a motor for its follower`, entityId: id, path: [follower.id, "motorId"] })),
    ]);
}

function unfinishedIn(machineId, board) {
    const used = new Set(board.nodes.map(({ itemId }) => itemId));
    const triggers = store.list("trigger").filter((trigger) => used.has(trigger.id)); // others are only kept for later
    return [
        ...triggers.flatMap((trigger) => missingSettings(trigger).map((missing) => ({ ...missing, entityId: trigger.id }))),
        ...looseEnds(board).map(({ nodeId, itemId, text }) => ({ text, entityId: itemId, nodeId, path: [] })),
        ...board.notBlocks.map((block) => ({ text: "A NOT block is not on a trigger", entityId: machineId, nodeId: block.id, path: [] })),
    ];
}

// Has the same form as findProblems(), and also the `nodeId` if it is about one place on the board. `boardOf` gives the
// nodes, arrows and NOT blocks of a state machine.
export function findUnfinished(boardOf) {
    const machines = store.list("machine");
    return [...missingMotors(), ...machines.flatMap(({ id, name }) => unfinishedIn(id, boardOf(id))
        .map((item) => (machines.length < 2 ? item : { ...item, text: `${item.text} (${name})` })))];
}
