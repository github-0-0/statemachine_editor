// The source of truth for states, triggers, subsystems, sensors, decisions and requests, keyed by ID.
// Entities are frozen: change them through update().
import { changed } from "./changes.js";

export const KINDS = ["state", "trigger", "subsystem", "sensor", "decision", "request"];
const entities = new Map();

export const get = (id) => entities.get(id);
export const list = (...kinds) => [...entities.values()].filter((e) => !kinds.length || kinds.includes(e.kind));

// Each kind has its own set of names.
export function isNameTaken(kind, name, exceptId) {
    return list(kind).some((e) => e.id !== exceptId && e.name === name);
}

// A default name with the first free number, such as "SENSOR 2".
export function freeName(prefix, names, first = 1) {
    let n = first;
    while (names.includes(`${prefix} ${n}`)) n++;
    return `${prefix} ${n}`;
}

// The name itself if it is free, or else with a number, such as "BEAM BREAK", then "BEAM BREAK 2".
export const nameOrNext = (name, names) => (names.includes(name) ? freeName(name, names, 2) : name);

function freeze(value) {
    if (value && typeof value === "object") Object.values(value).forEach(freeze);
    return Object.freeze(value);
}

function put(entity) {
    if (!KINDS.includes(entity.kind)) throw new Error(`Unknown kind: ${entity.kind}`);
    if (!entity.id || !entity.name) throw new Error("An entity needs an ID and a name");
    if (isNameTaken(entity.kind, entity.name, entity.id)) throw new Error(`Name taken: ${entity.name}`);
    const copy = structuredClone(entity);
    if (copy.kind === "state" || copy.kind === "trigger") copy.type = copy.kind;
    // The only place with this default, for new requests and for files without the field.
    if (copy.kind === "request") copy.remember ??= true;
    entities.set(copy.id, freeze(copy));
    changed();
    return copy;
}

export function add(kind, fields) {
    const id = fields.id ?? crypto.randomUUID();
    if (entities.has(id)) throw new Error(`Duplicate ID: ${id}`);
    return put({ ...fields, id, kind });
}

export function update(id, fields) {
    const current = entities.get(id);
    if (!current) throw new Error(`No entity: ${id}`);
    put({ ...current, ...fields, id, kind: current.kind });
}

// For controls, which can outlive what they show. `change` gets the entity as it is now and returns
// the new fields. Does nothing if the entity is gone.
export function edit(id, change) {
    const current = entities.get(id);
    if (current) update(id, change(current));
}

// The same for one item of a list in an entity, such as a follower. `change` returns the new item, or null to delete it.
export function editItem(id, field, itemId, change) {
    edit(id, ({ [field]: items = [] }) => (items.some((item) => item.id === itemId)
        ? { [field]: items.flatMap((item) => (item.id === itemId ? change(item) ?? [] : item)) }
        : {}));
}

export function remove(id) {
    if (entities.delete(id)) changed();
}

export function replaceAll(items) {
    entities.clear();
    changed(); // also when there is nothing to add
    for (const item of items) add(item.kind, item);
}
