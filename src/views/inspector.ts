// Right sidebar for what is selected, or else for the open state machine.
import { graphObjects, nodesOf } from "../graph/board.ts";
import type { Arrow } from "../graph/arrow.ts";
import type { Node } from "../graph/node.ts";
import { byId } from "../ui/by-id.ts";
import { element, field, textInput, checkbox, button } from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { machineFields } from "./machine-view.ts";
import { assignmentFields } from "./assignments-view.ts";
import { paramFields } from "./param-fields.ts";
import { movingSubsystems, previewPanel } from "./preview-view.ts";
import * as store from "../core/store.ts";
import { openMachine } from "../core/machines.ts";
import { isDefaultState } from "../core/default-state.ts";
import { TRIGGER_TEMPLATES, type Param } from "../core/registry.ts";
import type { FromTemplate, State, Trigger } from "../core/types.ts";
import { jointOf } from "../preview/pose.ts";
import { selectedEntity, selection } from "../graph/selection.ts";

function stateFields(state: State) {
    const rows = assignmentFields(state);
    return [
        ...(isDefaultState(state) ? [element("p", "The state machine starts in this state.", "inspector-hint")] : []),
        ...(rows.length ? rows : [element("p", "Add a subsystem on the Subsystems tab first.", "inspector-hint")]),
    ];
}

// The tolerance is measured in the chosen subsystem's unit. The trigger does not say if it is for a position or a velocity.
function triggerLabel(trigger: Trigger, [key, label]: Param) {
    const subsystem = store.getAs("subsystem", trigger.params?.subsystemId as string | undefined);
    if (key !== "tolerance" || !subsystem) return label;
    const { unit, velocityUnit } = jointOf(subsystem);
    return `${label} (${unit}, or ${velocityUnit} for velocity)`;
}

// Without a node, when several copies are selected or it is not on the board: only what they share.
function triggerFields(trigger: Trigger, node: Node | null) {
    const { length: copies } = nodesOf(trigger.id);
    return [
        ...(copies > 1 ? [keyed("copies", element("p", `On the board ${copies} times. Name and settings are shared. NOT and arrows belong to ${
            node ? "this copy" : "each copy"}.`, "inspector-hint"))] : []),
        ...(trigger.source === "template"
            ? templateFields(trigger)
            : [
                keyed("symbol", field("Symbol", textInput(trigger.symbol, (symbol) => store.edit(trigger.id, () => ({ symbol }))))),
                field("Notes", textInput(trigger.description, (description) => store.edit(trigger.id, () => ({ description })))),
            ]),
        ...(node ? [field("Inverted (NOT)", checkbox(node.isInverted, (inverted) => drawnNode(node.id)?.setNot(inverted ? "left" : null)))] : []),
    ];
}

function templateFields(trigger: Trigger & FromTemplate) {
    const template = TRIGGER_TEMPLATES[trigger.templateId];
    return [
        ...(template.hint ? [element("p", template.hint, "inspector-hint")] : []),
        ...paramFields(trigger, template, (param) => triggerLabel(trigger, param), (change) => store.edit(trigger.id, change)),
    ];
}

const drawnNode = (id: string) => graphObjects.get(id) as Node | undefined;

function edgeFields(arrow: Arrow) {
    const [start, end] = [arrow.startNodeId, arrow.endNodeId].map((id) => drawnNode(id)?.data);
    const isWaiting = start?.kind === "state";
    const nameOf = (entity: typeof start) => {
        return entity?.name ? `${entity.kind} ${entity.name}` : "?";
    };
    return [
        element("h3", "Edge"),
        element("p", `From ${nameOf(start)} to ${nameOf(end)}`),
        ...(isWaiting ? [element("p", `Waits until ${start.name} is finished${end?.kind === "trigger" ? `, and then for ${end.name}` : ""}.`, "inspector-hint")] : []),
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
        const preview = entity.kind === "state" && movingSubsystems().length ? [previewPanel()] : [];
        const place = nodesOf(entity.id).length ? [] : [element("p", "Not on the board.", "inspector-hint")];
        return [element("h3", entity.name), ...place, ...preview, ...fields];
    });
}
