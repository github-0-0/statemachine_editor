// Right sidebar for what is selected, or else for the open state machine.
import { graphObjects, nodesOf } from "../graph/board.js";
import { element, field, textInput, checkbox, button } from "../ui/controls.js";
import { keyed, redraw } from "../ui/redraw.js";
import { machineFields } from "./machine-view.js";
import { assignmentFields } from "./assignments-view.js";
import { paramFields } from "./param-fields.js";
import { previewPanel } from "./preview-view.js";
import * as store from "../core/store.js";
import { openMachine } from "../core/machines.js";
import { isDefaultState } from "../core/default-state.js";
import { TRIGGER_TEMPLATES } from "../core/registry.js";
import { jointOf } from "../preview/pose.js";
import { selectedEntity, selection } from "../graph/selection.js";

const byId = (id) => document.getElementById(id);

function stateFields(state) {
    const rows = assignmentFields(state);
    return [
        ...(isDefaultState(state) ? [element("p", "The state machine starts in this state.", "inspector-hint")] : []),
        ...(rows.length ? rows : [element("p", "Add a subsystem on the Subsystems tab first.", "inspector-hint")]),
    ];
}

// The tolerance is measured in the chosen subsystem's unit. The trigger does not say if it is for a position or a velocity.
function triggerLabel(trigger, [key, label]) {
    const subsystem = store.get(trigger.params?.subsystemId);
    if (key !== "tolerance" || !subsystem) return label;
    const { unit, velocityUnit } = jointOf(subsystem);
    return `${label} (${unit}, or ${velocityUnit} for velocity)`;
}

// Without a node, when several copies are selected or it is not on the board: only what they share.
function triggerFields(trigger, node) {
    const invert = (inverted) => graphObjects.get(node.id)?.setNot(inverted ? "left" : null);
    const { length: copies } = nodesOf(trigger.id);
    const template = TRIGGER_TEMPLATES[trigger.templateId];
    return [
        ...(copies > 1 ? [keyed("copies", element("p", `On the board ${copies} times. Name and settings are shared. NOT and arrows belong to ${
            node ? "this copy" : "each copy"}.`, "inspector-hint"))] : []),
        ...(trigger.source === "template"
            ? [
                ...(template.hint ? [element("p", template.hint, "inspector-hint")] : []),
                ...paramFields(trigger, template, (param) => triggerLabel(trigger, param), (change) => store.edit(trigger.id, change)),
            ]
            : [
                keyed("symbol", field("Symbol", textInput(trigger.symbol, (symbol) => store.edit(trigger.id, () => ({ symbol }))))),
                field("Notes", textInput(trigger.description, (description) => store.edit(trigger.id, () => ({ description })))),
            ]),
        ...(node ? [field("Inverted (NOT)", checkbox(node.isInverted, invert))] : []),
    ];
}

function edgeFields(arrow) {
    const nameOf = (nodeId) => {
        const { kind, name } = graphObjects.get(nodeId)?.data ?? {};
        return name ? `${kind} ${name}` : "?";
    };
    return [
        element("h3", "Edge"),
        element("p", `From ${nameOf(arrow.startNodeId)} to ${nameOf(arrow.endNodeId)}`),
        element("p", `Waypoints: ${arrow.waypoints.length}. Click the selected edge to add one.`, "inspector-hint"),
        ...(arrow.getLane().length ? [element("p", "Drawn around both nodes, because another edge goes the other way.", "inspector-hint")] : []),
        button("Delete edge", "Delete this edge", () => graphObjects.get(arrow.id)?.remove()),
    ];
}

export function renderInspector() {
    const area = byId("inspectorContent");
    const [only] = selection;
    if (selection.size === 1 && only.kind === "arrow") return redraw(area, only.id, () => edgeFields(only));
    const selected = selectedEntity();
    if (!selected && !selection.size) return redraw(area, `settings ${openMachine().id}`, () => machineFields(openMachine()));
    if (!selected) return redraw(area, "", () => [element("p", "Select one state or trigger.", "inspector-hint")]);
    const { entity, node } = selected;
    redraw(area, `${node?.id} ${entity.id}`, () => {
        const fields = entity.kind === "state" ? stateFields(entity) : triggerFields(entity, node);
        const preview = entity.kind === "state" && store.list("subsystem").length ? [previewPanel()] : [];
        const place = nodesOf(entity.id).length ? [] : [element("p", "Not on the board.", "inspector-hint")];
        return [element("h3", entity.name), ...place, ...preview, ...fields];
    });
}
