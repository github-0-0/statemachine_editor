// The source of truth for states, triggers, subsystems and sensors, keyed by ID.
// Board nodes only point at these entities.
import { changed } from "./changes.js";

export const KINDS = ["state", "trigger", "subsystem", "sensor"];
const entities = new Map();

// States and triggers share one set of names.
const namespace = (kind) => (kind === "trigger" ? "state" : kind);

export const get = (id) => entities.get(id);
export const list = (...kinds) => [...entities.values()].filter((e) => !kinds.length || kinds.includes(e.kind));

export function isNameTaken(kind, name) {
    return list().some((e) => namespace(e.kind) === namespace(kind) && e.name === name);
}

export function add(kind, fields) {
    const entity = { ...fields, id: fields.id ?? crypto.randomUUID(), kind };
    if (kind === "state" || kind === "trigger") entity.type = kind;
    entities.set(entity.id, entity);
    changed();
    return entity;
}

export function update(id, fields) {
    Object.assign(entities.get(id), fields);
    changed();
}

export function remove(id) {
    entities.delete(id);
    changed();
}

export function replaceAll(items) {
    entities.clear();
    for (const item of items) add(item.kind, item);
}
