// What a new state or trigger of the open state machine starts with.
import { openMachine } from "./machines.ts";
import { TRIGGER_TEMPLATES, defaultParams } from "./registry.ts";
import * as store from "./store.ts";
import type { FromTemplate, CustomCode, State, Trigger } from "./types.ts";

const triggerNames = () => store.list("trigger").filter(({ machineId }) => machineId === openMachine().id).map(({ name }) => name);

export const presetFields = (templateId: string): FromTemplate => ({ source: "template", templateId, params: defaultParams(TRIGGER_TEMPLATES[templateId]) });

// A free name for a trigger, such as "BEAM BREAK 2".
export const freeTriggerName = (label: string) => store.nameOrNext(label.toUpperCase(), triggerNames());

export type Added = { entity: State | Trigger; reason?: undefined } | { entity?: undefined; reason: string };

// Adds a state or trigger. Returns { entity }, or the { reason } why the name cannot be used. A trigger needs `fields`.
export function addNamed(kind: "state" | "trigger", text: string, fields: Partial<FromTemplate | CustomCode> = {}): Added {
    const name = text.trim().toUpperCase();
    const machineId = openMachine().id;
    if (!name) return { reason: "Enter a name first." };
    if (store.isNameTaken({ kind, name, machineId })) return { reason: `"${name}" already exists.` };
    return { entity: store.add(kind, { ...fields, name, machineId } as Omit<Trigger, "id" | "kind">) };
}
