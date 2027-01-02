// Finds what an assistant names. It works with names, because the IDs in the project file mean nothing to it.
import { DEFAULT_STATE } from "../src/core/default-state.ts";
import * as store from "../src/core/store.ts";
import type { EntityByKind, Kind, Machine, State, Subsystem } from "../src/core/types.ts";

// The editor writes all names in capital letters. Names in older projects can have small ones.
export const cleanName = (name: string) => name.trim().toUpperCase();

export const KIND_NAMES: Readonly<Record<Kind, string>> = {
    state: "state", trigger: "trigger", motor: "motor", subsystem: "subsystem", sensor: "sensor", machine: "state machine",
};

export function pick<T extends { readonly name: string }>(items: readonly T[], name: string) {
    return items.find((item) => item.name === name) ?? items.find((item) => cleanName(item.name) === cleanName(name));
}

export function mustPick<T extends { readonly name: string }>(items: readonly T[], name: string, what: string): T {
    const found = pick(items, name);
    if (found) return found;
    const names = items.map((item) => item.name).join(", ");
    throw new Error(`There is no ${what} "${name}". ${names ? `There is: ${names}.` : "There is none yet."}`);
}

const itemsOf = <K extends Kind>(kind: K, machineId?: string) => store.list(kind).filter((item) => store.machineIdOf(item) === machineId);

// States and triggers belong to a state machine, so they need its ID.
export const find = <K extends Kind>(kind: K, name: string, machineId?: string): EntityByKind[K] | undefined => pick(itemsOf(kind, machineId), name);

export function mustFind<K extends Kind>(kind: K, name: string, machineId?: string): EntityByKind[K] {
    const place = machineId && store.list("machine").length > 1 ? ` in ${store.get(machineId)!.name}` : "";
    return mustPick(itemsOf(kind, machineId), name, `${KIND_NAMES[kind]}${place}`);
}

// Without a name, it is the only one.
export function findMachine(name: string | undefined): Machine {
    if (name !== undefined) return mustFind("machine", name);
    const machines = store.list("machine");
    if (machines.length > 1) throw new Error(`Say which state machine: ${machines.map((machine) => machine.name).join(", ")}.`);
    return machines[0];
}

export const findSubstate = (subsystem: Subsystem, name: string) => mustPick(subsystem.substates ?? [], name, `substate of ${subsystem.name}`);

export function checkNotDefault({ name }: State) {
    if (name === DEFAULT_STATE) throw new Error(`${DEFAULT_STATE} can be neither renamed nor deleted, because each state machine starts in it.`);
}
