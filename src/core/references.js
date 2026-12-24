import { TRIGGER_TEMPLATES } from "./registry.js";

// Links to deleted sensors, subsystems and substates, and to sensors that do not fit, are kept, so they can be
// shown and fixed. Returns a description of each broken link. `get` looks up an entity by ID.
export function missingReferences({ assignments = {}, params = {}, templateId }, get) {
    const missing = [];
    for (const [subsystemId, substateId] of Object.entries(assignments)) {
        const subsystem = get(subsystemId);
        if (subsystem?.kind !== "subsystem") missing.push("a deleted subsystem");
        else if (!subsystem.substates?.some((s) => s.id === substateId)) missing.push(`a deleted substate of ${subsystem.name}`);
    }
    for (const kind of ["sensor", "subsystem"]) {
        const id = params[`${kind}Id`];
        if (id && get(id)?.kind !== kind) missing.push(`a deleted ${kind}`);
    }
    const sensor = get(params.sensorId);
    // Only a trigger has a sensor. Other items can hold any templateId, which is not checked.
    const types = sensor?.kind === "sensor" && TRIGGER_TEMPLATES[templateId]?.params?.find(([key]) => key === "sensorId")?.[4];
    if (types && !types.includes(sensor.deviceType)) {
        missing.push(`${sensor.name}, which is not a ${types.join(" or ")} sensor`);
    }
    return missing;
}
