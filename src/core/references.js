import { TRIGGER_TEMPLATES } from "./registry.js";

// Links to deleted entities, substates and options, and to sensors that do not fit, are kept, so they can be
// shown and fixed. Returns a description of each broken link. `get` looks up an entity by ID.
export function missingReferences({ assignments = {}, params = {}, templateId, options, defaultOptionId }, get) {
    const missing = [];
    const isDeleted = (optionId, list) => optionId && !list?.some((option) => option.id === optionId);
    for (const [subsystemId, substateId] of Object.entries(assignments)) {
        const subsystem = get(subsystemId);
        if (subsystem?.kind !== "subsystem") missing.push("a deleted subsystem");
        else if (!subsystem.substates?.some((s) => s.id === substateId)) missing.push(`a deleted substate of ${subsystem.name}`);
    }
    for (const kind of ["sensor", "subsystem", "decision", "request"]) {
        const id = params[`${kind}Id`];
        if (id && get(id)?.kind !== kind) missing.push(`a deleted ${kind}`);
    }
    // An option of a deleted decision is not reported on its own.
    const decision = get(params.decisionId);
    if ((!params.decisionId || decision?.kind === "decision") && isDeleted(params.optionId, decision?.options)) {
        missing.push(decision ? `a deleted option of ${decision.name}` : "a deleted option");
    }
    if (isDeleted(defaultOptionId, options)) missing.push("a deleted starting option");
    const sensor = get(params.sensorId);
    // Only a trigger has a sensor. Other items can hold any templateId, which is not checked.
    const types = sensor?.kind === "sensor" && TRIGGER_TEMPLATES[templateId]?.params?.find(([key]) => key === "sensorId")?.[4];
    if (types && !types.includes(sensor.deviceType)) {
        missing.push(`${sensor.name}, which is not a ${types.join(" or ")} sensor`);
    }
    return missing;
}

// The new fields of a state that gets the assignments of another one, without its broken links.
// No fields if both already do the same, whatever the order.
export function copiedAssignments({ assignments: old = {} }, { assignments = {} }, get) {
    const copied = Object.entries(assignments).filter(([subsystemId, substateId]) =>
        !missingReferences({ assignments: { [subsystemId]: substateId } }, get).length);
    const isSame = copied.length === Object.keys(old).length && copied.every(([id, substateId]) => old[id] === substateId);
    return isSame ? {} : { assignments: Object.fromEntries(copied) };
}
