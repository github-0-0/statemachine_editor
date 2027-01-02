import { pointWithId } from "./path-substates.ts";
import { TRIGGER_TEMPLATES } from "./registry.ts";
import * as store from "./store.ts";
import { slotsOf } from "./swerve.ts";
import type { Assignments, DeviceType, Entity, Follower, State, Swerve } from "./types.ts";

type GetEntity = (id: string) => Entity | undefined;
// What of an entity can hold links. Each kind has only some of these.
interface Links {
    assignments?: Assignments;
    params?: Readonly<Record<string, unknown>>;
    templateId?: string;
    motorId?: string;
    followers?: readonly Follower[];
    swerve?: Swerve;
}
interface BrokenLink {
    path: string[];
    text: string;
}

// Links to deleted entities and substates, and to sensors that do not fit, are kept, so they can be
// shown and fixed. Returns the text that describes each broken link, and the path to its field, see problems.ts. `get` looks up an entity by ID.
export function brokenLinks(entity: Entity | Links, get: GetEntity): BrokenLink[] {
    const { assignments = {}, params = {}, templateId, motorId, followers = [], swerve } = entity as Links;
    const broken: BrokenLink[] = [];
    const report = (key: string | string[], text: string) => broken.push({ path: [key].flat(), text });
    for (const [subsystemId, substateId] of Object.entries(assignments)) {
        const subsystem = get(subsystemId);
        if (subsystem?.kind === "machine") {
            if (store.machineIdOf(get(substateId)) !== subsystemId) report(subsystemId, `a deleted state of ${subsystem.name}`);
        } else if (subsystem?.kind !== "subsystem") report(subsystemId, "a deleted subsystem");
        else if (!subsystem.substates?.some((s) => s.id === substateId)) report(subsystemId, `a deleted substate of ${subsystem.name}`);
    }
    for (const kind of ["sensor", "subsystem", "machine"]) {
        const id = params[`${kind}Id`] as string;
        if (id && get(id)?.kind !== kind) report(`${kind}Id`, `a deleted ${kind === "machine" ? "state machine" : kind}`);
    }
    if (params.pointId && !pointWithId(params.pointId as string)) report("pointId", "a deleted point");
    const isMotor = (id: string | undefined) => !id || get(id)?.kind === "motor"; // none is chosen yet, or it is there
    if (!isMotor(motorId)) report("motorId", "a deleted motor");
    for (const follower of followers) if (!isMotor(follower.motorId)) report([follower.id, "motorId"], "a deleted motor");
    for (const { id, path, deviceTypes } of swerve ? slotsOf(swerve) : []) {
        const device = id ? get(id) : undefined;
        if (!id || (device?.kind === "motor" && !deviceTypes)) continue;
        if (!deviceTypes) report([...path], "a deleted motor");
        else if (device?.kind !== "sensor") report([...path], "a deleted sensor");
        else if (!deviceTypes.includes(device.deviceType)) report([...path], `${device.name}, which is not a ${deviceTypes.join(" or ")} sensor`);
    }
    const measured = get(params.subsystemId as string);
    if (measured?.kind === "subsystem" && measured.swerve) report("subsystemId", `${measured.name}, which is a swerve drive`);
    const sensor = get(params.sensorId as string);
    if (sensor?.kind === "sensor") {
        // Only a trigger has a sensor. Other items can hold any templateId, which is not checked, such as "constructor".
        const param = TRIGGER_TEMPLATES[templateId as string]?.params?.find(([key]) => key === "sensorId");
        const types = param?.[4] as readonly DeviceType[] | undefined;
        if (types && !types.includes(sensor.deviceType)) {
            report("sensorId", `${sensor.name}, which is not a ${types.join(" or ")} sensor`);
        }
    }
    return broken;
}

export const missingReferences = (entity: Entity | Links, get: GetEntity) => brokenLinks(entity, get).map(({ text }) => text);

// The new fields of a state that gets the assignments of another one, without its broken links.
// No fields if both already do the same, whatever the order.
export function copiedAssignments({ assignments: old = {} }: Pick<State, "assignments">, { assignments = {} }: Pick<State, "assignments">, get: GetEntity) {
    const copied = Object.entries(assignments).filter(([subsystemId, substateId]) =>
        !missingReferences({ assignments: { [subsystemId]: substateId } }, get).length);
    const isSame = copied.length === Object.keys(old).length && copied.every(([id, substateId]) => old[id] === substateId);
    return isSame ? {} : { assignments: Object.fromEntries(copied) };
}
