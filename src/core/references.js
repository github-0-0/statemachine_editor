// Links to deleted sensors, subsystems and substates are kept, so they can be shown and fixed.
// Returns a description of each broken link. `get` looks up an entity by ID.
export function missingReferences({ assignments = {}, params = {} }, get) {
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
    return missing;
}
