import { graphObjects } from "../graph/board.js";
import { Arrow } from "../graph/arrow.js";
// Right sidebar for the selected node, and the substate editor in the hardware view.
import { element, field, textInput, select, checkbox, button } from "../ui/controls.js";
import { motorCard, sensorCard } from "./hardware-view.js";
import * as store from "../core/store.js";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES } from "../core/registry.js";
import { selection } from "../graph/selection.js";
import { Node } from "../graph/node.js";

const byId = (id) => document.getElementById(id);

function stateFields(state) {
    const subsystems = store.list("subsystem");
    if (!subsystems.length) return [element("p", "Add a subsystem in Hardware & Subsystems first.", "inspector-hint")];
    return subsystems.map((subsystem) => {
        const options = [["", "Unchanged"], ...(subsystem.substates ?? []).map((s) => [s.id, s.name])];
        return field(subsystem.name, select(options, state.assignments?.[subsystem.id], (substateId) => {
            store.update(state.id, { assignments: { ...state.assignments, [subsystem.id]: substateId } });
        }));
    });
}

function paramControl(trigger, [key, , type]) {
    const value = trigger.params?.[key];
    const save = (next) => store.update(trigger.id, { params: { ...trigger.params, [key]: next } });
    if (type === "sensor" || type === "subsystem") {
        const options = store.list(type).map((entity) => [entity.id, entity.name]);
        return select([["", "Choose…"], ...options], value, save);
    }
    if (type === "boolean") return checkbox(value, save);
    return textInput(value, (text) => save(type === "number" ? Number(text) || 0 : text), type);
}

// The tolerance is measured in the chosen subsystem's unit basis.
function paramLabel(trigger, [key, label]) {
    const subsystem = store.get(trigger.params?.subsystemId);
    return key === "tolerance" && subsystem ? `${label} (${subsystem.unitBasis ?? "rot"})` : label;
}

function triggerFields(trigger, node) {
    const inverted = element("input");
    inverted.type = "checkbox";
    inverted.checked = node.isInverted;
    inverted.addEventListener("change", () => node.setNot(inverted.checked ? "left" : null));
    return [
        ...(TRIGGER_TEMPLATES[trigger.templateId]
            ? TRIGGER_TEMPLATES[trigger.templateId].params.map((param) => field(paramLabel(trigger, param), paramControl(trigger, param)))
            : [
                field("Symbol", textInput(trigger.symbol, (symbol) => store.update(trigger.id, { symbol }))),
                field("Notes", textInput(trigger.description, (description) => store.update(trigger.id, { description }))),
            ]),
        field("Inverted (NOT)", inverted),
    ];
}

function edgeFields(arrow) {
    const nameOf = (nodeId) => graphObjects.get(nodeId)?.data.name ?? "?";
    return [
        element("h3", "Edge"),
        element("p", `From ${nameOf(arrow.startNodeId)} to ${nameOf(arrow.endNodeId)}`),
        element("p", `Waypoints: ${arrow.waypoints.length}. Click the selected edge to add one.`, "inspector-hint"),
        button("Delete edge", "Delete this edge", () => arrow.remove()),
    ];
}

function renderInspector() {
    const [only] = selection;
    if (selection.size === 1 && only instanceof Arrow) {
        return byId("inspectorContent").replaceChildren(...edgeFields(only));
    }
    const [node, ...others] = [...selection].filter((object) => object instanceof Node);
    if (!node || others.length) {
        return byId("inspectorContent").replaceChildren(element("p", "Select one state or trigger.", "inspector-hint"));
    }
    const entity = node.data;
    const fields = entity.kind === "state" ? stateFields(entity) : triggerFields(entity, node);
    byId("inspectorContent").replaceChildren(element("h3", entity.name), ...fields);
}

function substateCard(subsystem) {
    const substates = subsystem.substates ?? [];
    const save = (next) => store.update(subsystem.id, { substates: next });
    const edit = (id, changes) => save(substates.map((s) => (s.id === id ? { ...s, ...changes } : s)));
    const templates = Object.entries(SUBSTATE_TEMPLATES).map(([key, t]) => [key, t.label]);

    const card = element("div", "", "subsystem glass form-card-mb");
    card.append(element("h3", `${subsystem.name} substates`));
    for (const substate of substates) {
        const { unit } = SUBSTATE_TEMPLATES[substate.templateId] ?? {};
        const row = element("div", "", "leftright form-row-mt");
        row.append(
            textInput(substate.name, (name) => name && edit(substate.id, { name: name.toUpperCase() })),
            select(templates, substate.templateId, (templateId) => edit(substate.id, { templateId })),
        );
        if (unit) {
            const input = textInput(substate.setpoint, (text) => edit(substate.id, { setpoint: Number(text) || 0 }), "number");
            input.title = `Setpoint (${unit})`;
            row.append(input);
        }
        if (substate.templateId === "custom") {
            const input = textInput(substate.symbol, (symbol) => edit(substate.id, { symbol }));
            input.placeholder = "Java symbol";
            row.append(input);
        }
        const remove = element("button", "×", "form-btn");
        remove.title = "Delete substate";
        remove.addEventListener("click", () => save(substates.filter((s) => s.id !== substate.id)));
        row.append(remove);
        card.append(row);
    }
    const add = element("button", "+ Add substate", "form-btn");
    add.addEventListener("click", () => save([...substates, {
        id: crypto.randomUUID(), name: `SUBSTATE ${substates.length + 1}`, templateId: "talonfx.neutral",
    }]));
    card.append(add);
    return card;
}

export function renderDetails() {
    renderInspector();
    byId("hwDetailPane").replaceChildren(
        ...store.list("subsystem").flatMap((subsystem) => [motorCard(subsystem), substateCard(subsystem)]),
        ...store.list("sensor").map(sensorCard),
    );
}
