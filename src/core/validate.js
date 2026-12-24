// Parses a saved project, or throws. Pure: it never touches the store or board.
import { KINDS } from "./store.js";
import { isPort } from "./devices.js";
import { pruneReferences } from "./references.js";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES } from "./registry.js";
import { TALON_FX_CONFIG_SCHEMA } from "./talonfx-config.js";

const isText = (value) => typeof value === "string" && value !== "";
const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const isAddress = ({ port, canBus, deviceType }) =>
    isPort(port, deviceType) && (canBus === undefined || typeof canBus === "string");
const unique = (values) => new Set(values).size === values.length;

function check(ok, problem) {
    if (!ok) throw new Error(`Invalid project: ${problem}`);
}

const fields = Object.fromEntries(Object.entries(TALON_FX_CONFIG_SCHEMA).flatMap(([group, list]) =>
    list.map(([name, fallback, options]) => [`${group}.${name}`, { fallback, options }])));

function checkHardware(entity) {
    check(isAddress(entity), `address of ${entity.name}`);
    const followers = entity.followers ?? [];
    const substates = entity.substates ?? [];
    check(Array.isArray(followers) && Array.isArray(substates), "lists");
    check(followers.every((f) => isText(f?.id) && isText(f.name) &&
        ["Aligned", "Opposed"].includes(f.motorAlignment)), "follower");
    for (const f of followers) check(isAddress(f), `address of ${f.name}`);
    check(substates.every((s) => isText(s?.id) && isText(s.name) && Object.hasOwn(SUBSTATE_TEMPLATES, s.templateId) &&
        (s.setpoint === undefined || Number.isFinite(s.setpoint))), "substate");
    for (const [key, value] of Object.entries(entity.config ?? {})) {
        const field = fields[key];
        check(field && (field.options ? field.options.includes(value) : Number.isFinite(value)), `config ${key}`);
    }
}

function checkTrigger({ templateId, params }) {
    if (templateId === undefined) return;
    check(Object.hasOwn(TRIGGER_TEMPLATES, templateId), "trigger template");
    const types = { number: "number", boolean: "boolean" };
    for (const [key, , type] of TRIGGER_TEMPLATES[templateId].params) {
        check(typeof params?.[key] === (types[type] ?? "string"), `parameter ${key}`);
    }
}

export function parseProject(json) {
    const graph = JSON.parse(json);
    const { nodes, arrows, notBlocks } = graph ?? {};
    check([nodes, arrows, notBlocks].every(Array.isArray), "missing lists");
    // Earlier drafts kept names on the nodes and had no item list.
    graph.items ??= nodes.map(({ itemId, type, name, symbol, description }) =>
        ({ id: itemId, kind: type, name, symbol, description }));

    const { items } = graph;
    check(Array.isArray(items) && items.every((e) => isText(e?.id) && isText(e.name) && KINDS.includes(e.kind)), "item");
    for (const e of items) {
        if (e.kind === "subsystem" || e.kind === "sensor") checkHardware(e);
        if (e.kind === "trigger") checkTrigger(e);
    }

    const all = [...nodes, ...arrows, ...notBlocks];
    check(all.every((object) => isText(object?.id)), "object ID");
    const nested = items.flatMap((e) => [...(e.followers ?? []), ...(e.substates ?? [])]);
    check(unique([...items, ...nested].map((e) => e.id)), "duplicate item ID");
    check(unique(all.map((object) => object.id)), "duplicate object ID");
    check(unique(items.map((e) => `${e.kind === "trigger" ? "state" : e.kind}:${e.name}`)), "duplicate name");

    const byItemId = new Map(items.map((e) => [e.id, e]));
    check(unique(nodes.map((n) => n.itemId)), "two nodes for one item");
    for (const node of nodes) {
        node.type = byItemId.get(node.itemId)?.kind;
        check(["state", "trigger"].includes(node.type) && isPoint(node.position), "node");
        check([null, "left", "right"].includes(node.notSide) && (node.type === "trigger" || node.notSide === null), "NOT");
    }
    check(notBlocks.every((block) => isPoint(block.position)), "NOT block");

    const types = new Map(nodes.map((n) => [n.id, n.type]));
    for (const { startNodeId: from, endNodeId: to, waypoints } of arrows) {
        check(types.has(from) && types.has(to) && from !== to, "arrow end");
        check(types.get(from) === "trigger" || types.get(to) === "trigger", "state to state");
        check(Array.isArray(waypoints) && waypoints.every(isPoint), "waypoint");
    }
    check(unique(arrows.map((a) => `${a.startNodeId}>${a.endNodeId}`)), "duplicate arrow");

    return { ...graph, items: pruneReferences(items) };
}
