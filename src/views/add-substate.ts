// The dialog that adds a substate to a subsystem without leaving the Substates tab.
import { SUBSTATE_TEMPLATES, defaultParams, type Limits, type Param } from "../core/registry.ts";
import * as store from "../core/store.ts";
import type { Substate, Subsystem } from "../core/types.ts";
import { clearError } from "../ui/banner.ts";
import { element, field, numberProblem, select } from "../ui/controls.ts";
import { fillIn } from "../ui/modal.ts";
import { TEMPLATE_OPTIONS, substateLabel } from "./subsystems-view.ts";

const setpointOf = (templateId: string): Param | undefined => SUBSTATE_TEMPLATES[templateId]?.params.find(([key]) => key === "setpoint");

function newSubstate(name: string, templateId: string, value: string): Substate {
    const id = crypto.randomUUID();
    if (templateId === "custom") return { id, name, source: "custom", symbol: value };
    const params = defaultParams(SUBSTATE_TEMPLATES[templateId]);
    return { id, name, source: "template", templateId, params: setpointOf(templateId) ? { ...params, setpoint: Number(value) } : params };
}

export async function addSubstate(subsystemId: string) {
    const subsystem = store.getAs("subsystem", subsystemId);
    if (!subsystem) return;
    const { substates = [] } = subsystem;
    const last = substates.at(-1);
    const nameField = element("input", "", "form-input-65");
    nameField.value = store.freeName("SUBSTATE", substates.map(({ name }) => name));
    const valueField = element("input", "", "form-input-65"); // the setpoint, or the symbol of custom code
    const valueRow = field("", valueField);

    // The substates of a subsystem are often of the same kind.
    const template = select(TEMPLATE_OPTIONS, last?.source === "custom" ? "custom" : last?.templateId ?? "talonfx.neutral", showValueRow);
    function showValueRow() {
        const setpoint = setpointOf(template.value);
        const isCustom = template.value === "custom";
        valueRow.hidden = !setpoint && !isCustom;
        valueRow.firstChild!.textContent = setpoint ? substateLabel(subsystem!, setpoint) : "Java symbol";
        const type = setpoint ? "number" : "text";
        if (valueField.type === type && valueField.value) return; // keeps what was typed
        valueField.type = type;
        valueField.step = "any";
        valueField.value = setpoint ? "0" : "";
    }
    showValueRow();

    const nameOf = () => nameField.value.trim().toUpperCase();
    const findProblem = () => {
        if (!nameOf()) return "A name cannot be empty.";
        if (substates.some(({ name }) => name === nameOf())) return `"${nameOf()}" already exists.`;
        const setpoint = setpointOf(template.value);
        return setpoint && numberProblem("The setpoint", valueField.value, setpoint[4] as Limits | undefined);
    };
    const isAdded = await fillIn(`Add a substate to ${subsystem.name}`, [field("Name", nameField), field("Template", template), valueRow], findProblem);
    if (!isAdded) return;
    const substate = newSubstate(nameOf(), template.value, valueField.value.trim());
    store.edit(subsystemId, ({ substates: current = [] }: Subsystem): Partial<Subsystem> => ({ substates: [...current, substate] }));
    clearError();
}
