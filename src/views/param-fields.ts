// The controls for the parameters of a trigger or substate.
import { offeredTo, openMachine } from "../core/machines.ts";
import { GO_TO_POINT, drivesWith } from "../core/path-substates.ts";
import { choicesOf, type Param, type Template } from "../core/registry.ts";
import { arePathsOpen, pathNames } from "../core/robot-paths.ts";
import { isSwerve } from "../core/swerve.ts";
import * as store from "../core/store.ts";
import type { FromTemplate, Kind, Params, ParamValue, Sensor } from "../core/types.ts";
import { checkbox, field, numberInput, select, textInput, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";

// Keeps a link to something deleted, or to a sensor that does not fit, visible in its dropdown.
export function withLinked(options: readonly SelectOption[], value: string | undefined, kind: string): readonly SelectOption[] {
    if (!value || options.some(([id]) => id === value)) return options;
    const entity = store.get(value);
    return [...options, [value, entity?.kind === kind ? `⚠ ${entity.name} does not fit` : `⚠ Deleted ${kind}`]];
}

// A value from a file that is not one of the choices stays, until another one is chosen.
function choiceSelect(choices: Readonly<Record<string, string>>, value: string, save: (value: string) => void) {
    const options = Object.entries(choices);
    return select(Object.hasOwn(choices, value) ? options : [[value, value ? `⚠ ${value}` : "Choose…"], ...options], value, save);
}

// The paths of the open robot project. Without one, the name is typed.
function pathControl(value: string, save: (value: string) => void) {
    if (!arePathsOpen()) return textInput(value, save);
    const names = pathNames();
    const missing: SelectOption[] = value && !names.includes(value) ? [[value, `⚠ ${value} is not in the robot project`]] : [];
    return select([["", "Choose…"], ...missing, ...names.map((name) => [name, name] as const)], value, save);
}

// What a parameter that holds an ID can link to, or null for one that holds a value.
function linkTargets([, , type, , limits]: Param) {
    if (type === "point") return drivesWith(GO_TO_POINT).map(({ substate }) => substate);
    if (!store.KINDS.includes(type as Kind)) return null;
    // The inspector shows only triggers of the open state machine.
    if (type === "machine") return offeredTo(openMachine()).filter(({ kind }) => kind === "machine");
    if (type === "sensor") return store.list(type).filter((entity: Sensor) => !limits || limits.includes(entity.deviceType));
    if (type === "subsystem") return store.list(type).filter((subsystem) => !isSwerve(subsystem)); // it has no single motor to measure
    return store.list(type as Kind);
}

export function paramControl(param: Param, params: Params, save: (value: ParamValue) => void) {
    const [key, , type, , limits] = param;
    const value = params[key];
    const targets = linkTargets(param);
    if (targets) {
        const options: SelectOption[] = [["", "Choose…"], ...targets.map(({ id, name }) => [id, name] as const)];
        return select(withLinked(options, value as string, type === "machine" ? "state machine" : type), value as string, save);
    }
    if (type === "text") return textInput(value as string, save);
    if (type === "boolean") return checkbox(value, save);
    if (type === "choice") return select(limits!.map((choice) => [choice, choice]), value as string, save);
    const choices = choicesOf(type);
    if (choices) return choiceSelect(choices, value as string, save);
    if (type === "number") return numberInput(value as number, limits, save);
    return pathControl(value as string, save);
}

// One labelled control per template parameter. `change` gets a function from the trigger or substate as it is now to the new one.
export function paramFields<T extends FromTemplate>(
    { params, templateId }: T, template: Template, labelOf: (param: Param) => string, change: (next: (current: T) => T) => void,
) {
    return template.params.map((param) => {
        const [key] = param;
        const save = (value: ParamValue) => change((current) => {
            if (current.templateId !== templateId || current.params[key] === value) return current;
            return { ...current, params: { ...current.params, [key]: value } };
        });
        const row = field(labelOf(param), paramControl(param, params, save));
        row.dataset.param = key;
        return keyed(key, row);
    });
}
