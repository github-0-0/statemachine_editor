// What is still missing before the state machines can work. Not wrong, only unfinished: what contradicts itself is
// in problems.ts.
import { unnamedCameras } from "./cameras.ts";
import { DEFAULT_STATE, isDefaultState } from "./default-state.ts";
import { TRIGGER_TEMPLATES, choicesOf, type Param } from "./registry.ts";
import { missingConstants } from "./simulation.ts";
import { missingSettings as missingDriveSettings, isSwerve, slotsOf, type SwerveSubsystem } from "./swerve.ts";
import * as store from "./store.ts";
import type { ArrowData, Boards, Finding, Kind, NodeData, Trigger } from "./types.ts";

const isLink = ([, , type]: Param) => type === "point" || store.KINDS.includes(type as Kind);

// The settings that a trigger cannot work without: { path, text }.
function missingSettings({ name, source, symbol, templateId, params }: Trigger): Pick<Finding, "path" | "text">[] {
    if (source === "custom") return symbol ? [] : [{ path: ["symbol"], text: `${name}: enter its symbol` }];
    return (TRIGGER_TEMPLATES[templateId]?.params ?? []).flatMap((param) => {
        const [key, label, type] = param;
        const value = params[key];
        const choices = choicesOf(type);
        if (!value && (isLink(param) || choices)) return [{ path: [key], text: `${name}: choose a ${label.toLowerCase()}` }];
        if (choices && !Object.hasOwn(choices, value as string)) return [{ path: [key], text: `${name}: "${value}" is not a ${type}` }];
        return [];
    });
}

// The IDs of these nodes and of all that can be reached from them.
function withReachable(nodeIds: readonly string[], arrows: readonly ArrowData[]) {
    const reached = new Set(nodeIds);
    for (const id of reached) { // also visits what is added on the way
        for (const { startNodeId, endNodeId } of arrows) if (startNodeId === id) reached.add(endNodeId);
    }
    return reached;
}

interface LooseEnd {
    nodeId: string;
    itemId: string;
    text: string;
}

// Nodes without a way in or out. Of several that hang together, only the first one is named.
function looseEnds({ nodes, arrows }: Boards): LooseEnd[] {
    if (nodes.length < 2) return []; // just started
    const hasWayIn = new Set(arrows.map(({ endNodeId }) => endNodeId));
    const hasWayOut = new Set(arrows.map(({ startNodeId }) => startNodeId));
    const isStart = ({ itemId }: NodeData) => isDefaultState(store.get(itemId));
    const loose: LooseEnd[] = [];
    const report = (node: NodeData, text: string) =>
        loose.push({ nodeId: node.id, itemId: node.itemId, text: `${store.get(node.itemId)!.name} ${text}` });

    for (const node of nodes) {
        const [isIn, isOut] = [hasWayIn.has(node.id), hasWayOut.has(node.id)];
        if (!isOut) report(node, isIn ? "leads nowhere yet" : "is not connected yet");
        else if (!isIn && !isStart(node)) report(node, "has no way in yet");
    }

    const starts = nodes.filter((node) => isStart(node) || !hasWayIn.has(node.id));
    const reached = withReachable(starts.map(({ id }) => id), arrows);
    for (const node of nodes) { // what is left goes round in a circle
        if (reached.has(node.id) || store.get(node.itemId)!.kind !== "state") continue;
        report(node, `cannot be reached from ${DEFAULT_STATE}`);
        for (const id of withReachable([node.id], arrows)) reached.add(id);
    }
    return loose;
}

// A subsystem or follower whose motor is still to be chosen.
function missingMotors(): Finding[] {
    return store.list("subsystem").filter((subsystem) => !isSwerve(subsystem)).flatMap(({ id, name, motorId, followers = [] }) => [
        ...(motorId ? [] : [{ text: `${name}: choose its motor`, entityId: id, path: ["motorId"] }]),
        ...followers.filter((follower) => !follower.motorId).map((follower) =>
            ({ text: `${name}: choose a motor for its follower`, entityId: id, path: [follower.id, "motorId"] })),
    ]);
}

// "Speed at 12 V (m/s)" becomes "speed at 12 V".
export const shortLabel = (label: string) => label[0].toLowerCase() + label.slice(1).replace(/ \(.*/, "");

const labelsOf = (settings: readonly Param[]) => settings.map(([, label]) => shortLabel(label)).join(", ");

function unfinishedSimulations(): Finding[] {
    return store.list("subsystem").flatMap(({ id, name, simulation }) => {
        const missing = simulation ? missingConstants(simulation) : [];
        if (!missing.length) return [];
        return [{ text: `${name}: enter ${labelsOf(missing)} for its simulation`, entityId: id, path: ["simulation", missing[0][0]] }];
    });
}

// A swerve drive has so many devices and settings that each kind is one item, which leads to the first of them.
function unfinishedDrive({ id, name, swerve, substates = [] }: SwerveSubsystem): Finding[] {
    const devices = slotsOf(swerve).filter((slot) => !slot.id);
    const settings = missingDriveSettings(swerve);
    const withoutPath = substates.filter(({ templateId, params }) => templateId === "swerve.follow_path" && !params?.pathName);
    return [
        ...(devices.length ? [{ text: `${name}: choose its ${devices[0].role.toLowerCase()}${devices.length > 1 ? ` and ${devices.length - 1} more` : ""}`,
            entityId: id, path: devices[0].path }] : []),
        ...(settings.length ? [{ text: `${name}: enter ${labelsOf(settings)}`,
            entityId: id, path: [settings[0][0]] }] : []),
        ...withoutPath.map((substate) => ({ text: `${name}: enter the path name of ${substate.name}`, entityId: id, path: [substate.id, "pathName"] })),
    ];
}

function unfinishedIn(machineId: string, board: Boards): Finding[] {
    const used = new Set(board.nodes.map(({ itemId }) => itemId));
    const triggers = store.list("trigger").filter((trigger) => used.has(trigger.id)); // others are only kept for later
    return [
        ...triggers.flatMap((trigger) => missingSettings(trigger).map((missing) => ({ ...missing, entityId: trigger.id }))),
        ...looseEnds(board).map(({ nodeId, itemId, text }) => ({ text, entityId: itemId, nodeId, path: [] })),
        ...board.notBlocks.map((block) => ({ text: "A NOT block is not on a trigger", entityId: machineId, nodeId: block.id, path: [] })),
    ];
}

// `boardOf` gives the nodes, arrows and NOT blocks of a state machine.
export function findUnfinished(boardOf: (machineId: string) => Boards): Finding[] {
    const machines = store.list("machine");
    return [...missingMotors(), ...unnamedCameras(), ...unfinishedSimulations(), ...store.list("subsystem").filter(isSwerve).flatMap(unfinishedDrive), ...machines.flatMap(({ id, name }) => unfinishedIn(id, boardOf(id))
        .map((item) => (machines.length < 2 ? item : { ...item, text: `${item.text} (${name})` })))];
}
