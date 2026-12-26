// The controls for the parameters of a trigger or substate.
import { offeredTo, openMachine } from "../core/machines.js";
import { BUTTONS } from "../core/registry.js";
import * as store from "../core/store.js";
import { checkbox, field, numberInput, select, textInput } from "../ui/controls.js";
import { keyed } from "../ui/redraw.js";

// Keeps a link to something deleted, or to a sensor that does not fit, visible in its dropdown.
export function withLinked(options, value, kind) {
    if (!value || options.some(([id]) => id === value)) return options;
    const entity = store.get(value);
    return [...options, [value, entity?.kind === kind ? `⚠ ${entity.name} does not fit` : `⚠ Deleted ${kind}`]];
}

// A name from an old file that is no button stays, until another one is chosen.
function buttonSelect(value, save) {
    const options = Object.entries(BUTTONS);
    return select(Object.hasOwn(BUTTONS, value) ? options : [[value, value ? `⚠ ${value}` : "Choose…"], ...options], value, save);
}

// What a parameter that holds an ID can link to, or null for one that holds a value.
function linkTargets([, , type, , limits]) {
    if (!store.KINDS.includes(type)) return null;
    // The inspector shows only triggers of the open state machine.
    if (type === "machine") return offeredTo(openMachine()).filter(({ kind }) => kind === "machine");
    return store.list(type).filter((entity) => !limits || limits.includes(entity.deviceType));
}

function paramControl(param, params, save) {
    const [key, , type, , limits] = param;
    const value = params[key];
    const targets = linkTargets(param);
    if (targets) {
        const options = [["", "Choose…"], ...targets.map(({ id, name }) => [id, name])];
        return select(withLinked(options, value, type === "machine" ? "state machine" : type), value, save);
    }
    if (type === "boolean") return checkbox(value, save);
    if (type === "button") return buttonSelect(value, save);
    return type === "number" ? numberInput(value, limits, save) : textInput(value, save);
}

// One labelled control per template parameter. `change` gets a function from the trigger or substate as it is now to the new one.
export function paramFields({ params, templateId }, template, labelOf, change) {
    return template.params.map((param) => {
        const [key] = param;
        const save = (value) => change((current) => {
            if (current.templateId !== templateId || current.params[key] === value) return current;
            return { ...current, params: { ...current.params, [key]: value } };
        });
        const row = field(labelOf(param), paramControl(param, params, save));
        row.dataset.param = key;
        return keyed(key, row);
    });
}
