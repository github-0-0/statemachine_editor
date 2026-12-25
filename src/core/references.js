import { TRIGGER_TEMPLATES } from "./registry.js";

// Links to deleted entities and substates, and to sensors that do not fit, are kept, so they can be
// shown and fixed. Returns the text that describes each broken link, and the key of its field. `get` looks up an entity by ID.
export function brokenLinks({ assignments = {}, params = {}, templateId, defaultStateId }, get) {
    const broken = [];
    const report = (key, text) => broken.push({ key, text });
    for (const [subsystemId, substateId] of Object.entries(assignments)) {
        const subsystem = get(subsystemId);
        if (subsystem?.kind === "machine") {
            if (get(substateId)?.machineId !== subsystemId) report(subsystemId, `a deleted state of ${subsystem.name}`);
        } else if (subsystem?.kind !== "subsystem") report(subsystemId, "a deleted subsystem");
        else if (!subsystem.substates?.some((s) => s.id === substateId)) report(subsystemId, `a deleted substate of ${subsystem.name}`);
    }
    for (const kind of ["sensor", "subsystem", "decision", "machine"]) {
        const id = params[`${kind}Id`];
        if (id && get(id)?.kind !== kind) report(`${kind}Id`, `a deleted ${kind === "machine" ? "state machine" : kind}`);
    }
    if (defaultStateId && get(defaultStateId)?.kind !== "state") report("defaultStateId", "a deleted state");
    const sensor = get(params.sensorId);
    // Only a trigger has a sensor. Other items can hold any templateId, which is not checked.
    const types = sensor?.kind === "sensor" && TRIGGER_TEMPLATES[templateId]?.params?.find(([key]) => key === "sensorId")?.[4];
    if (types && !types.includes(sensor.deviceType)) {
        report("sensorId", `${sensor.name}, which is not a ${types.join(" or ")} sensor`);
    }
    return broken;
}

export const missingReferences = (entity, get) => brokenLinks(entity, get).map(({ text }) => text);

// The new fields of a state that gets the assignments of another one, without its broken links.
// No fields if both already do the same, whatever the order.
export function copiedAssignments({ assignments: old = {} }, { assignments = {} }, get) {
    const copied = Object.entries(assignments).filter(([subsystemId, substateId]) =>
        !missingReferences({ assignments: { [subsystemId]: substateId } }, get).length);
    const isSame = copied.length === Object.keys(old).length && copied.every(([id, substateId]) => old[id] === substateId);
    return isSame ? {} : { assignments: Object.fromEntries(copied) };
}
