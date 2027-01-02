// Parses a saved project, or throws. Pure: it never touches the store or board.
import { KINDS, machineIdOf } from "./store.ts";
import { CAMERA_SETTINGS, cameraSettings } from "./cameras.ts";
import { isPort } from "./devices.ts";
import { MOTOR_COLORS, MOTOR_MODELS, withMotorLooks } from "./motors.ts";
import {
    SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, defaultParams, inRange, isParamValue, templatesFor, type Param, type Template,
} from "./registry.ts";
import { isIntake } from "./intake.ts";
import { seasonOf } from "./season-fields.ts";
import { MECHANISMS, isMechanism } from "./simulation.ts";
import { CORNERS, MODULE_SETTINGS, MOTION_SETTINGS, SWERVE_SETTINGS } from "./swerve.ts";
import { TALON_FX_CONFIG_SCHEMA, fits, upgradeConfig } from "./talonfx-config.ts";
import { parseTunerConstants } from "./tuner-constants.ts";
import { UNIT_BASES } from "../preview/pose.ts";
import { withDefaultStates } from "./default-state.ts";
import { OLD_KINDS, addMainMachine, convertDecisions, separateMotors } from "./old-formats.ts";
import type { Entity, NodeData, Params, Point, Project, Unchecked } from "./types.ts";

// Raise VERSION when the format changes in a way that older files need converting for.
export const FORMAT = "monophonic-project";
export const VERSION = 6;
const OLDEST_VERSION = 2; // before it, files had no version
const MAX_DEPTH = 100; // real projects have fewer than 10 levels; thousands overflow the stack later on

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const isPoint = (p: unknown): p is Point => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const isAddress = ({ port, canBus, deviceType }: Unchecked) =>
    isPort(port, deviceType) && (canBus === undefined || typeof canBus === "string");
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;

function check(ok: unknown, problem: string): asserts ok {
    if (!ok) throw new Error(`Invalid project: ${problem}`);
}

const fields = Object.fromEntries(Object.entries(TALON_FX_CONFIG_SCHEMA).flatMap(([group, list]) =>
    list.map(([name, , allowed]) => [`${group}.${name}`, allowed])));

// Settings that a project from before them does not have get these values. The others stay as they are, in their order.
const withNew = (params: Unchecked, added: Params): Unchecked => ({ ...params, ...added, ...params });

// The robot library has one limit for the whole drive, so these are no longer chosen for each substate. The deadband is fixed there.
const NOW_OF_THE_DRIVE = ["deadband", "turnRate", "maxVelocity", "maxAcceleration", "maxTurnRate", "maxTurnAcceleration"];
const without = (params: Unchecked, keys: readonly string[]): Unchecked => Object.fromEntries(Object.entries(params ?? {}).filter(([key]) => !keys.includes(key)));

function upgradeDrive(swerve: Unchecked, substates: Unchecked): Unchecked {
    const added = defaultParams({ label: "", params: MOTION_SETTINGS });
    const driving = Array.isArray(substates) ? substates.find((substate) => substate?.templateId === "swerve.drive") : undefined;
    if (driving?.params?.turnRate > 0) added.maxTurnRate = driving.params.turnRate;
    return { ...swerve, params: withNew(without(swerve.params, ["pathPositionGain", "pathRotationGain"]), added) };
}

// Early drafts had no `source`. They marked custom entries by a missing or "custom" templateId.
function upgradeSubstate(substate: Unchecked): Unchecked {
    if (substate?.params === null) {
        const { params, ...others } = substate;
        return upgradeSubstate(others);
    }
    if (substate?.templateId === "swerve.follow_path") return { ...substate, params: withNew(substate.params, { startsHere: false }) };
    if (["swerve.drive", "swerve.go_to_point"].includes(substate?.templateId)) return { ...substate, params: without(substate.params, NOW_OF_THE_DRIVE) };
    if (!substate || substate.source) return substate;
    const { id, name, templateId, setpoint, symbol = "" } = substate;
    if (templateId === "custom") return { id, name, source: "custom", symbol };
    if (typeof templateId !== "string") return { ...substate, source: "template" }; // refused by checkSource
    const params = defaultParams(SUBSTATE_TEMPLATES[templateId]);
    if (setpoint !== undefined && "setpoint" in params) params.setpoint = setpoint;
    return { id, name, source: "template", templateId, params };
}

// The only kind that has each of these fields. The views do not expect null, or a field on another kind.
const OWNERS: Record<string, string> = {
    assignments: "state", notAwaited: "state", defaultStateId: "machine", params: "trigger", substates: "subsystem", motorId: "subsystem",
    followers: "subsystem", config: "motor", model: "motor", color: "motor", unitBasis: "subsystem", positionTolerance: "subsystem", velocityTolerance: "subsystem", visualization: "subsystem",
    swerve: "subsystem", simulation: "subsystem", intake: "subsystem", camera: "sensor",
};

// "Vision aligned" compared the distance and angle of a camera's target. Now the drive has to be at a point, which is still to be chosen.
const upgradeTrigger = (trigger: Unchecked): Unchecked => (trigger.templateId === "vision_aligned"
    ? { ...trigger, templateId: "drive_aligned", params: defaultParams(TRIGGER_TEMPLATES.drive_aligned) } : trigger);

function upgrade(source: Record<string, unknown>): Unchecked {
    const entity: Unchecked = Object.fromEntries(Object.entries(source).filter(([key, value]) =>
        !Object.hasOwn(OWNERS, key) || (OWNERS[key] === source.kind && (value !== null || key === "unitBasis"))));
    if (entity.kind === "trigger" && !entity.source) entity.source = entity.templateId === undefined ? "custom" : "template";
    if (isObject(entity.swerve?.params)) entity.swerve = upgradeDrive(entity.swerve, entity.substates);
    if (Array.isArray(entity.substates)) entity.substates = entity.substates.map(upgradeSubstate);
    if (isObject(entity.config)) entity.config = upgradeConfig(entity.config);
    if (entity.unitBasis !== undefined && !UNIT_BASES.includes(entity.unitBasis)) entity.unitBasis = "rot";
    // Text, lists and the like never had an effect. Empty values were always refused, and still are.
    if (entity.visualization && !isObject(entity.visualization)) delete entity.visualization;
    // The first draft stored "" for "Unchanged".
    if (isObject(entity.assignments)) {
        entity.assignments = Object.fromEntries(Object.entries(entity.assignments).filter(([, substateId]) => substateId !== ""));
    }
    return upgradeTrigger(entity);
}

// Checks a trigger or substate against its template.
function checkSource({ name, source, templateId, params, symbol, description }: Unchecked, templates: Readonly<Record<string, Template>>): void {
    check(description === undefined || typeof description === "string", `notes of ${name}`);
    check(["template", "custom"].includes(source), `source of ${name}`);
    if (source === "custom") {
        check(templateId === undefined && params === undefined, `${name} is custom but has a template`);
        return check(symbol === undefined || typeof symbol === "string", `symbol of ${name}`);
    }
    check(typeof templateId === "string" && Object.hasOwn(templates, templateId), `template of ${name}`);
    checkParams(name, params, templates[templateId].params);
}

function checkParams(name: string, params: Unchecked, schema: readonly Param[]) {
    for (const param of schema) check(isParamValue(param, params?.[param[0]]), `parameter ${param[0]} of ${name}`);
    for (const key of Object.keys(params ?? {})) check(schema.some((p) => p[0] === key), `unknown parameter ${key} of ${name}`);
}

function isTunerFile(java: unknown) {
    try {
        return typeof java === "string" && !!parseTunerConstants(java);
    } catch {
        return false;
    }
}

const isSize = (value: unknown) => Number.isFinite(value) && (value as number) > 0;
const isChosenField = (field: Unchecked) => isObject(field) && ("season" in field
    ? seasonOf(field.season as number) !== undefined
    : isText(field.id) && isText(field.name) && isSize(field.length) && isSize(field.width));

function checkSwerve({ name, swerve }: Unchecked) {
    if (swerve === undefined) return;
    check(isObject(swerve) && typeof swerve.gyroId === "string" && isObject(swerve.modules), `swerve drive ${name}`);
    const { loadedPaths = [], tunerFile, field } = swerve;
    check(field === undefined || isChosenField(field), `field of ${name}`);
    check(tunerFile === undefined || isTunerFile(tunerFile), `TunerConstants.java of ${name}`);
    check(Array.isArray(loadedPaths) && loadedPaths.every(isText), `paths of ${name}`);
    checkParams(name, swerve.params, SWERVE_SETTINGS);
    for (const { corner, label } of CORNERS) {
        const module: Unchecked = swerve.modules[corner];
        const place = `${label.toLowerCase()} of ${name}`;
        check([module?.driveMotorId, module?.steerMotorId, module?.encoderId].every((id) => typeof id === "string"), place);
        checkParams(place, module.params, MODULE_SETTINGS);
    }
}

function checkSimulation({ name, simulation, swerve }: Unchecked) {
    if (simulation === undefined) return;
    check(isObject(simulation) && isMechanism(simulation.mechanism) && !swerve, `simulation of ${name}`);
    checkParams(`the simulation of ${name}`, simulation.params, MECHANISMS[simulation.mechanism].params);
}

function checkIntake({ name, intake }: Unchecked) {
    check(intake === undefined || isIntake(intake), `intake of ${name}`);
}

function checkVisualization({ name, visualization }: Unchecked) {
    if (visualization === undefined) return;
    const { motion, axis, scale, offset, jointName } = visualization;
    check(isObject(visualization) && [undefined, "linear", "rotational"].includes(motion) && [undefined, "x", "y", "z"].includes(axis) &&
        (jointName === undefined || isText(jointName)) &&
        [scale, offset].every((n) => n === undefined || Number.isFinite(n)), `3D setup of ${name}`);
}

// Only files up to format 5 have motors inside their subsystem.
function checkOldMotors({ followers, substates }: Unchecked) {
    check([followers, substates].every((list) => Array.isArray(list ?? [])), "lists");
    check((followers ?? []).every((f: Unchecked) => isText(f?.id) && isText(f.name)), "follower");
}

// A motor or sensor.
function checkDevice(device: Unchecked) {
    check(isAddress(device), `address of ${device.name}`);
    const { model, color, camera, deviceType } = device;
    if (camera !== undefined) {
        check(isObject(camera) && deviceType === "VISION", `camera settings of ${device.name}`);
        checkParams(device.name, cameraSettings(device), CAMERA_SETTINGS);
    }
    check(model === undefined || (isText(model) && Object.hasOwn(MOTOR_MODELS, model)), `model of ${device.name}`);
    check(color === undefined || MOTOR_COLORS.includes(color), `color of ${device.name}`);
    for (const [key, value] of Object.entries(device.config ?? {})) {
        const allowed = Object.hasOwn(fields, key) && fields[key];
        check(allowed && fits(allowed, value), `config ${key} of ${device.name}`);
    }
}

// "" is a motor that is still to be chosen.
function checkSubsystem(subsystem: Unchecked) {
    checkVisualization(subsystem);
    checkSwerve(subsystem);
    checkSimulation(subsystem);
    checkIntake(subsystem);
    const { name, motorId = "", followers = [], substates = [], positionTolerance = 0, velocityTolerance = 0 } = subsystem;
    check([positionTolerance, velocityTolerance].every((tolerance) => inRange(tolerance, { min: 0 })), `tolerance of ${name}`);
    check(typeof motorId === "string", `motor of ${name}`);
    check(Array.isArray(followers) && Array.isArray(substates), "lists");
    check(followers.every((f: Unchecked) => isText(f?.id) && typeof f.motorId === "string" && ["Aligned", "Opposed"].includes(f.motorAlignment)), "follower");
    check(substates.every((s: Unchecked) => isText(s?.id) && isText(s.name)), "substate");
    for (const substate of substates) checkSource(substate, templatesFor(subsystem));
}

function checkState({ name, assignments = {}, notAwaited = [] }: Unchecked) {
    check(assignments && typeof assignments === "object" && Object.values(assignments).every(isText), `assignments of ${name}`);
    check(Array.isArray(notAwaited) && notAwaited.every(isText), `what ${name} waits for`);
}

// Only files of format 2 have options.
function checkOptions({ name, options = [] }: Unchecked) {
    check(Array.isArray(options ?? []), "lists");
    check((options ?? []).every((option: Unchecked) => isText(option?.id) && isText(option.name)), `option of ${name}`);
}

export function readJson(json: string): Unchecked {
    try {
        return JSON.parse(json);
    } catch {
        throw new Error("It is not valid JSON.");
    }
}

// Goes level by level, because a recursive check would overflow the stack itself.
function checkDepth(value: unknown) {
    let level = [value];
    for (let depth = 0; level.length; depth++) {
        check(depth <= MAX_DEPTH, "it is nested too deeply");
        level = level.flatMap((item) => (item && typeof item === "object" ? Object.values(item) : []));
    }
}

// Early drafts have neither a format nor a version.
function checkVersion({ format, version }: Unchecked) {
    if (format === undefined && version === undefined) return;
    if (format !== FORMAT) throw new Error("It is not a Monophonic project.");
    if (Number.isFinite(version) && version > VERSION) throw new Error(`It was made by a newer version of this editor (format ${version}).`);
    check(Number.isInteger(version) && version >= OLDEST_VERSION, `unknown format version ${JSON.stringify(version)}`);
}

export function parseProject(json: string): Project {
    let graph = readJson(json);
    checkDepth(graph);
    checkVersion(graph ?? {});
    const { nodes, arrows, version = 0 } = graph ?? {};
    check([nodes, arrows, graph?.notBlocks].every(Array.isArray), "missing lists");
    const all = [...nodes, ...arrows, ...graph.notBlocks];
    check(all.every((object) => isText(object?.id)), "object ID");
    // Earlier drafts kept names on the nodes and had no item list.
    graph.items ??= nodes.map(({ itemId, type, name, symbol, description }: Unchecked) =>
        ({ id: itemId, kind: type, name, symbol, description }));

    const hasDecisions = version < 5;
    const kinds = hasDecisions ? [...KINDS, ...OLD_KINDS] : KINDS;
    check(Array.isArray(graph.items) && graph.items.every((e: Unchecked) => isText(e?.id) && isText(e.name) && kinds.includes(e.kind)), "item");
    if (hasDecisions) graph.items.filter(({ kind }: Unchecked) => kind === "decision").forEach(checkOptions);
    if (version < 4) graph = addMainMachine(graph);
    if (hasDecisions) graph = convertDecisions(graph);
    if (version < 6) {
        graph.items.filter(({ kind }: Unchecked) => kind === "subsystem").forEach(checkOldMotors);
        graph = separateMotors(graph);
    }
    const { notBlocks } = graph;
    const items: Unchecked[] = graph.items.map(upgrade);
    for (const e of items) {
        if (e.kind === "motor" || e.kind === "sensor") checkDevice(e);
        if (e.kind === "subsystem") checkSubsystem(e);
        if (e.kind === "trigger") checkSource(e, TRIGGER_TEMPLATES);
        if (e.kind === "state") checkState(e);
    }

    const nested = items.flatMap((e) => [...(e.followers ?? []), ...(e.substates ?? [])]);
    check(unique([...items, ...nested].map((e) => e.id)), "duplicate item ID");
    check(unique(all.map((object) => object.id)), "duplicate object ID");
    check(unique(items.map((e) => `${e.kind}:${e.kind === "state" || e.kind === "trigger" ? e.machineId : ""}:${e.name}`)), "duplicate name");

    const byItemId = new Map<string, Entity>(items.map((e) => [e.id, e]));
    const isMachine = (id: string) => byItemId.get(id)?.kind === "machine";
    check(items.some((e) => e.kind === "machine"), "no state machine");
    for (const e of items) if (e.kind === "state" || e.kind === "trigger") check(isMachine(e.machineId), `state machine of ${e.name}`);
    // Only a trigger can be on the board several times.
    check(unique(nodes.map((n: NodeData) => n.itemId).filter((id: string) => byItemId.get(id)?.kind !== "trigger")), "two nodes for one item");
    for (const node of nodes) {
        node.type = byItemId.get(node.itemId)?.kind;
        check(["state", "trigger"].includes(node.type) && isPoint(node.position), "node");
        check([null, "left", "right"].includes(node.notSide) && (node.type === "trigger" || node.notSide === null), "NOT");
    }
    check(notBlocks.every((block: Unchecked) => isPoint(block.position) && isMachine(block.machineId)), "NOT block");

    const types = new Map<string, string>(nodes.map((n: Unchecked) => [n.id, n.type]));
    const machines = new Map<string, string>(nodes.map((n: NodeData) => [n.id, machineIdOf(byItemId.get(n.itemId))]));
    for (const { startNodeId: from, endNodeId: to, waypoints } of arrows) {
        check(types.has(from) && types.has(to) && from !== to, "arrow end");
        check(machines.get(from) === machines.get(to), "arrow between two state machines");
        check(Array.isArray(waypoints) && waypoints.every(isPoint), "waypoint");
    }
    check(unique(arrows.map((a: Unchecked) => `${a.startNodeId}>${a.endNodeId}`)), "duplicate arrow");

    return withDefaultStates({ ...graph, items: withMotorLooks(items as Entity[]) });
}
