// What a new state or trigger of the open state machine starts with.
import { openMachine, statesOf } from "./machines.js";
import { TRIGGER_TEMPLATES, defaultParams } from "./registry.js";
import * as store from "./store.js";

const triggerNames = () => store.list("trigger").filter(({ machineId }) => machineId === openMachine().id).map(({ name }) => name);

export const presetFields = (templateId) => ({ source: "template", templateId, params: defaultParams(TRIGGER_TEMPLATES[templateId]) });

// A free name for a trigger, such as "BEAM BREAK 2".
export const freeTriggerName = (label) => store.nameOrNext(label.toUpperCase(), triggerNames());

// Adds a state or trigger. The first state becomes the default one. Returns { entity }, or the { reason } why the name cannot be used.
export function addNamed(kind, text, fields = {}) {
    const name = text.trim().toUpperCase();
    const machineId = openMachine().id;
    if (!name) return { reason: "Enter a name first." };
    if (store.isNameTaken({ kind, name, machineId })) return { reason: `"${name}" already exists.` };
    const isFirstState = kind === "state" && !statesOf(machineId).length;
    const entity = store.add(kind, { ...fields, name, machineId });
    if (isFirstState) store.edit(machineId, () => ({ defaultStateId: entity.id }));
    return { entity };
}
