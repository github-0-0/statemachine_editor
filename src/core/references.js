// Returns entities with links to deleted sensors, subsystems and substates cleared.
export function pruneReferences(entities) {
    const byId = new Map(entities.map((e) => [e.id, e]));

    return entities.map((entity) => {
        if (entity.assignments) {
            const assignments = Object.fromEntries(Object.entries(entity.assignments).filter(([subsystemId, substateId]) =>
                byId.get(subsystemId)?.substates?.some((s) => s.id === substateId)));
            return { ...entity, assignments };
        }
        if (entity.params) {
            const params = { ...entity.params };
            for (const kind of ["sensor", "subsystem"]) {
                const key = `${kind}Id`;
                if (params[key] && byId.get(params[key])?.kind !== kind) params[key] = "";
            }
            return { ...entity, params };
        }
        return entity;
    });
}
