// The settings of presets, such as the setpoint of a substate: what there is to choose, checking what an assistant sends,
// and showing it. A setting that holds an ID in the project file is called by a name here.
import { choicesOf, defaultParams, isParamValue, type Limits, type Param, type Template } from "../src/core/registry.ts";
import * as store from "../src/core/store.ts";
import { TALON_FX_CONFIG_SCHEMA, changeConfig, fits, isChoice, type ConfigField } from "../src/core/talonfx-config.ts";
import type { ConfigValue, DeviceType, Kind, MotorConfig, Params, ParamValue } from "../src/core/types.ts";
import { settingLabel } from "../src/views/config-names.ts";
import { mustFind } from "./find.ts";

export type Settings = Readonly<Record<string, ParamValue>>;

const LINKS: readonly string[] = ["sensor", "subsystem", "machine"];
const linkKind = ([, , type]: Param) => (LINKS.includes(type) ? type as Kind & ("sensor" | "subsystem" | "machine") : undefined);
const nameOfSetting = (param: Param) => linkKind(param) ?? param[0]; // "sensor" instead of "sensorId"

function describeLimits({ min, max, integer, notZero }: Limits = {}) {
    return [integer ? "whole number" : "", min === undefined ? "" : `at least ${min}`, max === undefined ? "" : `at most ${max}`, notZero ? "not 0" : ""]
        .filter(Boolean).join(", ");
}

function allowedBy(param: Param): string {
    const [, , type, , limits] = param;
    const choices = choicesOf(type);
    if (choices) return `one of: ${Object.keys(choices).join(", ")}`;
    if (type === "choice") return `one of: ${limits!.join(", ")}`;
    if (type === "sensor") return `name of a sensor${limits ? ` of type ${(limits as readonly DeviceType[]).join(" or ")}` : ""}`;
    if (type === "subsystem") return "name of a subsystem";
    if (type === "machine") return "name of a state machine";
    if (type === "path") return "name of a PathPlanner path";
    if (type === "number") return ["number", describeLimits(limits)].filter(Boolean).join(", ");
    return "true or false";
}

/* ---- What there is ---- */
export const describeTemplates = (templates: Readonly<Record<string, Template>>) => Object.fromEntries(Object.entries(templates).map(([id, { label, params, hint }]) =>
    [id, { label, ...(hint && { hint }), settings: Object.fromEntries(params.map((param) => [nameOfSetting(param), `${param[1]}: ${allowedBy(param)}. Default: ${JSON.stringify(param[3])}`])) }]));

export const describeMotorSettings = () => Object.fromEntries(Object.entries(TALON_FX_CONFIG_SCHEMA).flatMap(([group, fields]) =>
    fields.map(([name, fallback, allowed]) => {
        const values = isChoice(allowed) ? `one of: ${allowed.join(", ")}` : ["number", describeLimits(allowed)].filter(Boolean).join(", ");
        return [`${group}.${name}`, `${settingLabel(`${group}.${name}`)}: ${values}. Default: ${fallback}`];
    })));

/* ---- Showing ---- */
export function showParams({ params: schema }: Template, params: Params = {}): Settings {
    return Object.fromEntries(schema.map((param) => {
        const value = params[param[0]];
        return [nameOfSetting(param), linkKind(param) && value ? store.get(value as string)?.name ?? "(deleted)" : value];
    }));
}

/* ---- Changing ---- */
function readValue(param: Param, value: ParamValue, owner: string): ParamValue {
    const refuse = () => new Error(`${owner}: ${nameOfSetting(param)} cannot be ${JSON.stringify(value)}. It must be: ${allowedBy(param)}.`);
    const kind = linkKind(param);
    if (kind) {
        if (typeof value !== "string") throw refuse();
        return value === "" ? "" : mustFind(kind, value).id; // "" is still to be chosen
    }
    const choices = choicesOf(param[2]);
    if (!isParamValue(param, value) || (choices && !Object.hasOwn(choices, value as string))) throw refuse();
    return value;
}

// The params with these settings changed. `owner` is named if one of them is refused.
export function changeParams(template: Template, params: Params, settings: Settings, owner: string): Params {
    const next: Record<string, ParamValue> = { ...params };
    for (const [name, value] of Object.entries(settings)) {
        const param = template.params.find((other) => nameOfSetting(other) === name);
        if (!param) throw new Error(`${owner} has no setting ${name}. It has: ${template.params.map(nameOfSetting).join(", ") || "none"}.`);
        next[param[0]] = readValue(param, value, owner);
    }
    return next;
}

// The same for another template. Settings that mean the same in both keep their value.
export const switchParams = (template: Template, previous: Template | undefined, params: Params | undefined, settings: Settings, owner: string) =>
    changeParams(template, defaultParams(template, previous, params), settings, owner);

// Null sets a TalonFX setting back to its default.
export function changeMotorSettings(config: MotorConfig | undefined, settings: Readonly<Record<string, ConfigValue | null>>, owner: string) {
    const allowed = new Map<string, ConfigField[2]>(Object.entries(TALON_FX_CONFIG_SCHEMA).flatMap(([group, fields]) => fields.map((field) => [`${group}.${field[0]}`, field[2]] as const)));
    for (const [key, value] of Object.entries(settings)) {
        const values = allowed.get(key);
        if (!values) throw new Error(`${owner} has no setting ${key}. It has: ${[...allowed.keys()].join(", ")}.`);
        if (value !== null && !fits(values, value)) throw new Error(`${owner}: ${key} cannot be ${JSON.stringify(value)}. ${describeMotorSettings()[key]}`);
    }
    const next = Object.fromEntries(Object.entries({ ...config, ...settings }).map(([key, value]) => [key, value ?? undefined]));
    return changeConfig(config, next);
}
