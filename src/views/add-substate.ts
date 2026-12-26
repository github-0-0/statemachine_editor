// The dialog that adds a substate to a subsystem without leaving the Substates tab.
import { SUBSTATE_TEMPLATES, defaultParams, type Param } from "../core/registry.ts";
import * as store from "../core/store.ts";
import type { Substate, Subsystem } from "../core/types.ts";
import { clearError } from "../ui/banner.ts";
import { element, field, numberProblem, select } from "../ui/controls.ts";
import { fillIn } from "../ui/modal.ts";
import { substateLabel, templateOptions } from "./subsystems-view.ts";

// The one setting that the dialog asks for.
const MAIN_SETTINGS = ["setpoint", "pathName"];
const mainSettingOf = (templateId: string): Param | undefined => SUBSTATE_TEMPLATES[templateId]?.params.find(([key]) => MAIN_SETTINGS.includes(key));

function newSubstate(name: string, templateId: string, value: string): Substate {
    const id = crypto.randomUUID();
    if (templateId === "custom") return { id, name, source: "custom", symbol: value };
    const params = defaultParams(SUBSTATE_TEMPLATES[templateId]);
    const [key, , type] = mainSettingOf(templateId) ?? [];
    return { id, name, source: "template", templateId, params: key ? { ...params, [key]: type === "number" ? Number(value) : value } : params };
}

export async function addSubstate(subsystemId: string) {
    const subsystem = store.getAs("subsystem", subsystemId);
    if (!subsystem) return;
    const { substates = [] } = subsystem;
    const last = substates.at(-1);
    const nameField = element("input", "", "form-input-65");
    nameField.value = store.freeName("SUBSTATE", substates.map(({ name }) => name));
    const valueField = element("input", "", "form-input-65"); // the setpoint, the name of a path, or the symbol of custom code
    const valueRow = field("", valueField);

    const options = templateOptions(subsystem);
    // The substates of a subsystem are often of the same kind.
    const template = select(options, last?.source === "custom" ? "custom" : last?.templateId ?? options[0][0], showValueRow);
    function showValueRow() {
        const setting = mainSettingOf(template.value);
        const isCustom = template.value === "custom";
        valueRow.hidden = !setting && !isCustom;
        valueRow.firstChild!.textContent = setting ? substateLabel(subsystem!, setting) : "Java symbol";
        const type = setting?.[2] === "number" ? "number" : "text";
        if (valueField.type === type && valueField.value) return; // keeps what was typed
        valueField.type = type;
        valueField.step = "any";
        valueField.value = type === "number" ? "0" : "";
    }
    showValueRow();

    const nameOf = () => nameField.value.trim().toUpperCase();
    const findProblem = () => {
        if (!nameOf()) return "A name cannot be empty.";
        if (substates.some(({ name }) => name === nameOf())) return `"${nameOf()}" already exists.`;
        const setting = mainSettingOf(template.value);
        return setting?.[2] === "number" ? numberProblem("The setpoint", valueField.value, setting[4]) : undefined;
    };
    const isAdded = await fillIn(`Add a substate to ${subsystem.name}`, [field("Name", nameField), field("Template", template), valueRow], findProblem);
    if (!isAdded) return;
    const substate = newSubstate(nameOf(), template.value, valueField.value.trim());
    store.edit(subsystemId, ({ substates: current = [] }: Subsystem): Partial<Subsystem> => ({ substates: [...current, substate] }));
    clearError();
}
