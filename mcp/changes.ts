// The changes that an assistant can make to the open project. They are made one after the other, and nothing is saved if
// one of them fails.
import * as z from "zod";
import * as boards from "../src/core/boards.ts";
import { CAMERA_SETTINGS, cameraSettings, changeCamera, newCameraSettings } from "../src/core/cameras.ts";
import { nextPort } from "../src/core/devices.ts";
import { whyNotAbove } from "../src/core/machines.ts";
import { newMotorLook } from "../src/core/motors.ts";
import { addMachine, removeEntity, removeMachine } from "../src/core/project.ts";
import { TRIGGER_TEMPLATES, templatesFor, type Template } from "../src/core/registry.ts";
import { MECHANISMS, simulationOf } from "../src/core/simulation.ts";
import * as store from "../src/core/store.ts";
import { isSwerve } from "../src/core/swerve.ts";
import type {
    Assignments, CustomCode, DeviceType, FromTemplate, MechanismType, Motor, MotorModel, Sensor, State, Subsystem, Substate, Trigger, UnitBasis,
} from "../src/core/types.ts";
import { UNIT_BASES } from "../src/preview/pose.ts";
import { addPath, organize, placeState, removePath } from "./board.ts";
import { checkNotDefault, cleanName, find, findMachine, findSubstate, mustFind, pick } from "./find.ts";
import { changeMotorSettings, changeParams, switchParams, type Settings } from "./settings.ts";

// A record, so that TypeScript complains here when there is a new type.
export const SENSOR_TYPES: Readonly<Record<DeviceType, string>> = {
    DIO_DIGITAL_INPUT: "Beam break or switch on a DIO port", CANRANGE: "CANrange distance sensor", CANANDCOLOR: "Canandcolor color sensor",
    CANCODER: "CANcoder", PIGEON2: "Pigeon 2 gyro", PIGEON3: "Pigeon 3 gyro", VISION: "Camera",
};

/* ---- What can be sent ---- */
const name = z.string().trim().min(1);
const machine = name.optional().describe("The state machine. Needed only if there are several");
const port = z.number().int().optional().describe("Without it, a new device gets the lowest free one");
const settings = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
    .describe("Settings of the preset, see list_options. Those left out keep their value");
const notes = z.string().optional();
const source = {
    preset: z.string().optional().describe("ID of a preset, see list_options"),
    code: z.string().optional().describe("Instead of a preset: the name of a method in the robot code"),
    settings, notes,
};
const chosen = z.record(z.string(), z.string().nullable()).optional();
const steps = z.array(z.object({ trigger: name, not: z.boolean().optional().describe("Whether it must be false instead") })).default([])
    .describe("The triggers that must all be true at once. Without any, the robot goes on as soon as the state is finished");

const Change = z.discriminatedUnion("do", [
    z.object({
        do: z.literal("set_motor"), name, model: z.enum(["X60", "X44"]).optional(), port, canBus: z.string().optional(),
        settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional().describe('TalonFX settings, such as {"Slot0.kP": 10}. Null is the default'),
    }).describe("Adds a motor, or changes one"),
    z.object({
        do: z.literal("set_sensor"), name, type: z.enum(Object.keys(SENSOR_TYPES) as [DeviceType, ...DeviceType[]]).optional().describe("Needed for a new one"),
        port, canBus: z.string().optional(), inverted: z.boolean().optional(),
        camera: settings.describe("Only for a camera: its settings, see list_options"),
    }).describe("Adds a sensor, or changes one"),
    z.object({
        do: z.literal("set_subsystem"), name, motor: name.optional().describe("The leader"),
        followers: z.array(z.object({ motor: name, alignment: z.enum(["Aligned", "Opposed"]) })).optional().describe("Replaces all followers"),
        unitBasis: z.enum(UNIT_BASES as [UnitBasis, ...UnitBasis[]]).optional().describe("The unit of its setpoints"),
        positionTolerance: z.number().min(0).optional(), velocityTolerance: z.number().min(0).optional(),
        simulation: z.object({ mechanism: z.enum(Object.keys(MECHANISMS) as [MechanismType, ...MechanismType[]]), settings }).optional(),
    }).describe("Adds a subsystem, or changes one. A swerve drive can only be added in the editor"),
    z.object({ do: z.literal("set_substate"), subsystem: name, name, ...source }).describe("Adds something that a subsystem can do, or changes it"),
    z.object({
        do: z.literal("add_machine"), name, above: name.optional().describe("The state machine that the new one runs"), below: name.optional().describe("The state machine that runs the new one"),
    }).describe("Adds a state machine, with its state DEFAULT"),
    z.object({
        do: z.literal("set_state"), machine, name,
        substates: chosen.describe('What each subsystem does in it, such as {"ARM": "UP"}. Null leaves it as it was in the state before. Those not named do not change'),
        machineStates: chosen.describe("The same for the state machines below: which state each goes to"),
        notAwaited: z.array(name).optional().describe("The subsystems and state machines that need not be finished before the robot leaves the state"),
    }).describe("Adds a state, or changes one"),
    z.object({ do: z.literal("set_trigger"), machine, name, ...source }).describe("Adds a trigger, or changes one everywhere it is used. A path puts it on the board"),
    z.object({ do: z.literal("add_path"), machine, from: name, triggers: steps, to: name }).describe("Leads from one state to another"),
    z.object({ do: z.literal("remove_path"), machine, from: name, triggers: steps, to: name }).describe("Removes a path. Its states and triggers stay in the project"),
    z.object({
        do: z.literal("rename"), kind: z.enum(["motor", "sensor", "subsystem", "substate", "machine", "state", "trigger"]), name, newName: name, machine,
        subsystem: name.optional().describe("Needed for a substate"),
    }),
    z.object({
        do: z.literal("delete"), kind: z.enum(["motor", "sensor", "subsystem", "substate", "machine", "state", "trigger"]), name, machine,
        subsystem: name.optional().describe("Needed for a substate"),
    }).describe("Deletes it, with its paths. What still refers to it becomes a problem"),
    z.object({ do: z.literal("organize_board"), machine }).describe("Moves everything on the board of a state machine to tidy places. Only if the user wants that"),
]);
export const Changes = z.array(Change).min(1);
type Change = z.infer<typeof Change>;
type ChangeOf<D extends Change["do"]> = Extract<Change, { do: D }>;

/* ---- Making them ---- */
// Without the fields that were not sent, so that they keep their value.
const sent = <T extends object>(fields: T) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<T>;

// Changes the item if there is one, or else adds it.
type NewItem = Parameters<typeof store.add>[1];
function put(kind: "motor" | "sensor" | "subsystem" | "state" | "trigger", current: { readonly id: string } | undefined, fields: object) {
    if (current) store.update(current.id, fields);
    else store.add(kind, fields as NewItem);
}

function setMotor(change: ChangeOf<"set_motor">) {
    const current = find("motor", change.name);
    const { settings: config = {}, model, port: id, canBus } = change;
    const label = cleanName(change.name);
    const bus = canBus ?? store.list("motor").at(-1)?.canBus ?? "rio"; // most robots have all motors on one bus
    const start = current ? {} : { name: label, port: nextPort(bus, false), canBus: bus, ...newMotorLook() };
    put("motor", current, { ...start, ...sent<Partial<Motor>>({ model: model as MotorModel, port: id, canBus }), ...changeMotorSettings(current?.config, config, label) });
}

// The software goes first, because another one can change the camera's name.
function readCamera(current: Sensor | undefined, next: Settings, label: string) {
    const sensor = { camera: current?.camera ?? newCameraSettings() } as Sensor;
    const wanted = changeParams({ label: "Camera", params: CAMERA_SETTINGS }, cameraSettings(sensor), next, label);
    const keys = Object.keys(next).sort((a, b) => Number(b === "software") - Number(a === "software"));
    return keys.reduce((camera, key) => changeCamera({ ...sensor, camera }, key, wanted[key]), sensor.camera);
}

function setSensor(change: ChangeOf<"set_sensor">) {
    const current = find("sensor", change.name);
    const { type: deviceType, port: id, canBus, inverted } = change;
    if (!current && !deviceType) throw new Error(`Say which type ${change.name} is: ${Object.keys(SENSOR_TYPES).join(", ")}.`);
    const start = current ? {} : { name: cleanName(change.name), port: nextPort(canBus ?? "rio", deviceType === "DIO_DIGITAL_INPUT") };
    const isCamera = (deviceType ?? current?.deviceType) === "VISION";
    if (change.camera && !isCamera) throw new Error(`${cleanName(change.name)} is not a camera, so it has no camera settings.`);
    const camera = isCamera ? readCamera(current, change.camera ?? {}, cleanName(change.name)) : undefined;
    put("sensor", current, { ...start, ...sent<Partial<Sensor>>({ deviceType, port: id, canBus, inverted }), camera });
}

function readFollowers(followers: ChangeOf<"set_subsystem">["followers"], current: Subsystem | undefined) {
    return followers?.map(({ motor, alignment }) => {
        const motorId = mustFind("motor", motor).id;
        const old = current?.followers?.find((follower) => follower.motorId === motorId);
        return { id: old?.id ?? crypto.randomUUID(), motorId, motorAlignment: alignment };
    });
}

function setSubsystem(change: ChangeOf<"set_subsystem">) {
    const current = find("subsystem", change.name);
    const { motor, followers, unitBasis, positionTolerance, velocityTolerance, simulation } = change;
    if (current && isSwerve(current)) throw new Error(`${current.name} is a swerve drive. Its settings can only be changed in the editor. Its substates can be changed here.`);
    const label = cleanName(change.name);
    const start = current ? {} : { name: label, classId: "TalonFxSubsystem", motorId: "" };
    const fields = sent<Partial<Subsystem>>({
        motorId: motor === undefined ? undefined : mustFind("motor", motor).id, followers: readFollowers(followers, current), unitBasis, positionTolerance, velocityTolerance,
    });
    if (!simulation) return put("subsystem", current, { ...start, ...fields });
    const { mechanism, params } = simulationOf(simulation.mechanism, current?.simulation);
    const constants = changeParams(MECHANISMS[mechanism], params, simulation.settings ?? {}, `The simulation of ${label}`);
    put("subsystem", current, { ...start, ...fields, simulation: { mechanism, params: constants } });
}

// The fields of a substate or trigger that say what it is.
function sourceOf(
    current: Substate | Trigger | undefined, change: { name: string; preset?: string; code?: string; settings?: Settings; notes?: string },
    templates: Readonly<Record<string, Template>>,
): FromTemplate | CustomCode {
    const { preset, code, settings: next = {}, notes: description = current?.description } = change;
    if (preset !== undefined && code !== undefined) throw new Error("It can have a preset or code, not both.");
    if (code !== undefined || (preset === undefined && current?.source === "custom")) {
        if (Object.keys(next).length) throw new Error("Only a preset has settings.");
        return { source: "custom", symbol: code ?? current?.symbol, description, templateId: undefined, params: undefined };
    }
    const templateId = preset ?? current?.templateId;
    if (templateId === undefined || !Object.hasOwn(templates, templateId)) {
        throw new Error(`${templateId === undefined ? "A new one needs a preset or code" : `There is no preset ${templateId} for it`}. The presets are: ${Object.keys(templates).join(", ")}.`);
    }
    const template = templates[templateId];
    const params = templateId === current?.templateId ? changeParams(template, current.params!, next, change.name)
        : switchParams(template, templates[current?.templateId ?? ""], current?.params, next, change.name);
    return { source: "template", templateId, params, description, symbol: undefined };
}

function setSubstate(change: ChangeOf<"set_substate">) {
    const subsystem = mustFind("subsystem", change.subsystem);
    const { substates = [] } = subsystem;
    const current = pick(substates, change.name);
    const next: Substate = { id: current?.id ?? crypto.randomUUID(), name: current?.name ?? cleanName(change.name), ...sourceOf(current, change, templatesFor(subsystem)) };
    store.update(subsystem.id, { substates: current ? substates.map((substate) => (substate === current ? next : substate)) : [...substates, next] });
}

function newMachine({ name: text, above, below }: ChangeOf<"add_machine">) {
    if (above !== undefined && below !== undefined) throw new Error("It can go above or below another one, not both. Link the other with set_state.");
    if (above === undefined) {
        addMachine(cleanName(text), below === undefined ? undefined : { side: "below", machineId: mustFind("machine", below).id });
        return;
    }
    const lower = mustFind("machine", above);
    const reason = whyNotAbove(lower);
    if (reason) throw new Error(reason);
    addMachine(cleanName(text), { side: "above", machineId: lower.id });
}

// The assignments with these choices changed. `idsOf` gives the IDs of a subsystem or state machine and of its choice.
function choose(assignments: Assignments, choices: Readonly<Record<string, string | null>> = {}, idsOf: (owner: string, choice: string | null) => [string, string | undefined]) {
    const next: Record<string, string> = { ...assignments };
    for (const [owner, choice] of Object.entries(choices)) {
        const [id, chosenId] = idsOf(owner, choice);
        if (chosenId === undefined) delete next[id];
        else next[id] = chosenId;
    }
    return next;
}

function setState(change: ChangeOf<"set_state">) {
    const { id: machineId } = findMachine(change.machine);
    const current = find("state", change.name, machineId);
    const withSubstates = choose(current?.assignments ?? {}, change.substates, (owner, choice) => {
        const subsystem = mustFind("subsystem", owner);
        return [subsystem.id, choice === null ? undefined : findSubstate(subsystem, choice).id];
    });
    const assignments = choose(withSubstates, change.machineStates, (owner, choice) => {
        const { id } = mustFind("machine", owner);
        return [id, choice === null ? undefined : mustFind("state", choice, id).id];
    });
    const notAwaited = change.notAwaited?.map((owner) => (find("subsystem", owner) ?? mustFind("machine", owner)).id);
    put("state", current, { ...(current ? {} : { name: cleanName(change.name), machineId }), assignments, ...sent<Partial<State>>({ notAwaited }) });
    placeState(mustFind("state", change.name, machineId));
}

function setTrigger(change: ChangeOf<"set_trigger">) {
    const { id: machineId } = findMachine(change.machine);
    const current = find("trigger", change.name, machineId);
    put("trigger", current, { name: current?.name ?? cleanName(change.name), machineId, ...sourceOf(current, change, TRIGGER_TEMPLATES) });
}

function pathEnds({ machine: owner, from, to, triggers }: ChangeOf<"add_path" | "remove_path">) {
    const { id } = findMachine(owner);
    const states = [mustFind("state", from, id), mustFind("state", to, id)] as const;
    return { from: states[0], to: states[1], steps: triggers.map(({ trigger, not = false }) => ({ trigger: mustFind("trigger", trigger, id), not })) };
}

function targetOf({ kind, name: text, machine: owner, subsystem }: ChangeOf<"rename" | "delete">) {
    if (kind === "substate") {
        if (subsystem === undefined) throw new Error("Say which subsystem the substate belongs to.");
        const parent = mustFind("subsystem", subsystem);
        return { parent, item: findSubstate(parent, text) };
    }
    const item = mustFind(kind, text, kind === "state" || kind === "trigger" ? findMachine(owner).id : undefined);
    if (item.kind === "state") checkNotDefault(item);
    return { item };
}

function rename(change: ChangeOf<"rename">) {
    const { parent, item } = targetOf(change);
    const next = cleanName(change.newName);
    if (!parent) {
        const refusal = store.rename(item.id, next);
        if (refusal) throw new Error(refusal);
        return;
    }
    if (parent.substates!.some((other) => other.id !== item.id && other.name === next)) throw new Error(`"${next}" already exists.`);
    store.editItem(parent.id, "substates", item.id, (substate) => ({ ...substate, name: next }));
}

function remove(change: ChangeOf<"delete">) {
    const { parent, item } = targetOf(change);
    if (parent) return store.editItem(parent.id, "substates", item.id, () => null);
    if (change.kind !== "machine") return removeEntity(item.id);
    if (store.list("machine").length < 2) throw new Error("The last state machine stays.");
    removeMachine(item.id);
}

function make(change: Change): void {
    switch (change.do) {
        case "set_motor": return setMotor(change);
        case "set_sensor": return setSensor(change);
        case "set_subsystem": return setSubsystem(change);
        case "set_substate": return setSubstate(change);
        case "add_machine": return newMachine(change);
        case "set_state": return setState(change);
        case "set_trigger": return setTrigger(change);
        case "add_path": { const { from, steps: way, to } = pathEnds(change); return addPath(from, way, to); }
        case "remove_path": { const { from, steps: way, to } = pathEnds(change); return removePath(from, way, to); }
        case "rename": return rename(change);
        case "delete": return remove(change);
        case "organize_board": return organize(findMachine(change.machine));
    }
}

export function makeChanges(changes: readonly Change[]) {
    const isStarted = (machineId: string) => boards.boardOf(machineId).nodes.length > 1;
    const arranged = new Set(store.list("machine").filter(({ id }) => isStarted(id)).map(({ id }) => id));
    changes.forEach((change, i) => {
        try {
            make(change);
        } catch (error) {
            throw new Error(`Nothing was saved. Change ${i + 1} (${change.do}) failed: ${(error as Error).message}`);
        }
    });
    // The user has not arranged these boards yet, so nothing is lost.
    for (const machineOnBoard of store.list("machine")) if (!arranged.has(machineOnBoard.id) && isStarted(machineOnBoard.id)) organize(machineOnBoard);
}
