// The source of truth for states, triggers, motors, subsystems, sensors and state machines, keyed by ID.
// Entities are frozen: change them through update().
import { changed } from "./changes.ts";
import { freeze } from "./freeze.ts";
import type { Entity, EntityByKind, Kind, Subsystem } from "./types.ts";

export const KINDS: readonly Kind[] = ["state", "trigger", "motor", "subsystem", "sensor", "machine"];
const entities = new Map<string, Entity>();

// What add() needs. The ID is optional.
type NewFields<E> = E extends Entity ? Omit<E, "id" | "kind"> & { id?: string } : never;

export const get = (id: string | null | undefined) => entities.get(id as string);
export const list = <K extends Kind>(...kinds: K[]) =>
    [...entities.values()].filter((e): e is EntityByKind[K] => !kinds.length || kinds.includes(e.kind as K));
// The entity with this ID if it is of this kind.
export function getAs<K extends Kind>(kind: K, id: string | null | undefined) {
    const entity = get(id);
    return entity?.kind === kind ? entity as EntityByKind[K] : undefined;
}
// The state machine that a state or trigger belongs to.
export const machineIdOf = (entity: Entity | undefined) => (entity && "machineId" in entity ? entity.machineId : undefined);

// Each kind has its own set of names, and so do the states and triggers of each state machine.
// Leave out the ID for an entity that is still to be added.
export function isNameTaken({ id, kind, name, machineId }: { id?: string; kind: Kind; name: string; machineId?: string }) {
    return list(kind).some((e) => e.id !== id && e.name === name && machineIdOf(e) === machineId);
}

// A default name with the first free number, such as "SENSOR 2".
export function freeName(prefix: string, names: readonly string[], first = 1) {
    let n = first;
    while (names.includes(`${prefix} ${n}`)) n++;
    return `${prefix} ${n}`;
}

// The name itself if it is free, or else with a number, such as "BEAM BREAK", then "BEAM BREAK 2".
export const nameOrNext = (name: string, names: readonly string[]) => (names.includes(name) ? freeName(name, names, 2) : name);

function put(entity: Entity) {
    if (!KINDS.includes(entity.kind)) throw new Error(`Unknown kind: ${entity.kind}`);
    if (!entity.id || !entity.name) throw new Error("An entity needs an ID and a name");
    if (isNameTaken(entity)) throw new Error(`Name taken: ${entity.name}`);
    const copy = structuredClone(entity);
    if (copy.kind === "state" || copy.kind === "trigger") Object.assign(copy, { type: copy.kind }); // for older editors
    entities.set(copy.id, freeze(copy));
    changed();
    return copy;
}

export function add<K extends Kind>(kind: K, fields: NewFields<EntityByKind[K]>) {
    const id = fields.id ?? crypto.randomUUID();
    if (entities.has(id)) throw new Error(`Duplicate ID: ${id}`);
    return put({ ...fields, id, kind } as Entity) as EntityByKind[K];
}

export function update(id: string, fields: Partial<Entity>) {
    const current = entities.get(id);
    if (!current) throw new Error(`No entity: ${id}`);
    put({ ...current, ...fields, id, kind: current.kind } as Entity);
}

// For controls, which can outlive what they show. `change` gets the entity as it is now and returns
// the new fields. Does nothing if the entity is gone. An ID never changes its kind, so `change` can say which it expects.
export function edit<E extends Entity>(id: string, change: (current: E) => Partial<E>) {
    const current = entities.get(id);
    if (current) update(id, change(current as E));
}

// Gives an entity the name that was typed, or returns the reason why it cannot have it.
export function rename(id: string, text: string) {
    const name = text.toUpperCase();
    if (!name) return "A name cannot be empty.";
    const entity = entities.get(id);
    if (entity && isNameTaken({ ...entity, name })) return `"${name}" already exists.`;
    edit(id, () => ({ name }));
}

// The same for one item of a list in an entity, such as a follower. `change` returns the new item, or null to delete it.
export function editItem<F extends "followers" | "substates">(
    id: string, field: F, itemId: string, change: (item: ItemOf<F>) => ItemOf<F> | null,
) {
    edit(id, (subsystem: Subsystem) => {
        const items = (subsystem[field] ?? []) as readonly ItemOf<F>[];
        if (!items.some((item) => item.id === itemId)) return {};
        return { [field]: items.flatMap((item) => (item.id === itemId ? change(item) ?? [] : item)) };
    });
}
type ItemOf<F extends "followers" | "substates"> = NonNullable<Subsystem[F]>[number];

export function remove(id: string) {
    if (entities.delete(id)) changed();
}

export function replaceAll(items: readonly Entity[]) {
    entities.clear();
    changed(); // also when there is nothing to add
    for (const item of items) add(item.kind, item);
}
