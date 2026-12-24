import { graphObjects } from "../graph/board.js";
import { Arrow } from "../graph/arrow.js";
// Right sidebar for the selected node, and the substate editor in the hardware view.
import { element, field, textInput, numberInput, select, checkbox, button, named } from "../ui/controls.js";
import { clearError } from "../ui/banner.js";
import { keyed, redraw } from "../ui/redraw.js";
import {
    motorCard, configCard, sensorCard, decisionCard, requestCard, selectedHardware, nameInput, buttonRow, editorRow, withLinked,
} from "./hardware-view.js";
import { followSubstate, previewPanel, previewedSubstate, refreshPreview, renderPreviewTab } from "./preview-view.js";
import * as store from "../core/store.js";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, defaultParams } from "../core/registry.js";
import { jointOf } from "../preview/pose.js";
import { selection } from "../graph/selection.js";
import { Node, nodesOf } from "../graph/node.js";

const byId = (id) => document.getElementById(id);

function stateFields(state) {
    const assignments = state.assignments ?? {};
    const assign = (subsystemId, substateId) => store.edit(state.id, ({ assignments: { [subsystemId]: old = "", ...others } = {} }) =>
        (old === substateId ? {} : { assignments: substateId ? { ...others, [subsystemId]: substateId } : others }));
    const subsystems = store.list("subsystem");
    const rows = subsystems.map((subsystem) => {
        const current = assignments[subsystem.id];
        const options = [["", "Unchanged"], ...(subsystem.substates ?? []).map((s) => [s.id, s.name])];
        return keyed(subsystem.id, field(subsystem.name, select(withLinked(options, current, "substate"), current,
            (substateId) => assign(subsystem.id, substateId))));
    });
    for (const id of Object.keys(assignments).filter((key) => !subsystems.some((s) => s.id === key))) {
        rows.push(keyed(id, field("⚠ Deleted subsystem", button("Remove", "Remove this assignment", () => assign(id, "")))));
    }
    return rows.length ? rows : [element("p", "Add a subsystem in Hardware & Subsystems first.", "inspector-hint")];
}

// What a parameter that holds an ID can link to, or null for one that holds a value.
function linkTargets([, , type, , limits], { decisionId }) {
    if (type === "option") return store.list("decision").find(({ id }) => id === decisionId)?.options ?? [];
    if (!store.KINDS.includes(type)) return null;
    return store.list(type).filter((entity) => !limits || limits.includes(entity.deviceType));
}

function paramControl(param, params, save) {
    const [key, , type, , limits] = param;
    const value = params[key];
    const targets = linkTargets(param, params);
    if (targets) {
        const options = [["", "Choose…"], ...targets.map(({ id, name }) => [id, name])];
        return select(withLinked(options, value, type), value, save);
    }
    if (type === "boolean") return checkbox(value, save);
    return type === "number" ? numberInput(value, limits, save) : textInput(value, save);
}

// One labelled control per template parameter. `change` gets a function from the trigger or substate as it is now to the new one.
function paramFields({ params, templateId }, template, labelOf, change) {
    return template.params.map((param) => {
        const [key] = param;
        const save = (value) => change((current) => {
            if (current.templateId !== templateId || current.params[key] === value) return current;
            // An option belongs to its decision.
            const cleared = key === "decisionId" ? { optionId: "" } : {};
            return { ...current, params: { ...current.params, ...cleared, [key]: value } };
        });
        const row = field(labelOf(param), paramControl(param, params, save));
        row.dataset.param = key;
        return keyed(key, row);
    });
}

// The tolerance is measured in the chosen subsystem's unit. The trigger does not say if it is for a position or a velocity.
function triggerLabel(trigger, [key, label]) {
    const subsystem = store.get(trigger.params?.subsystemId);
    if (key !== "tolerance" || !subsystem) return label;
    const { unit, velocityUnit } = jointOf(subsystem);
    return `${label} (${unit}, or ${velocityUnit} for velocity)`;
}

function substateLabel(subsystem, [, label]) {
    const { unit, velocityUnit } = jointOf(subsystem);
    return label.replace("(position)", `(${unit})`).replace("(velocity)", `(${velocityUnit})`);
}

function triggerFields(trigger, node) {
    const invert = (inverted) => graphObjects.get(node.id)?.setNot(inverted ? "left" : null);
    const { length: copies } = nodesOf(trigger.id);
    return [
        ...(copies > 1 ? [keyed("copies", element("p", `On the board ${copies} times. Name and settings are shared. NOT and arrows belong to this copy.`,
            "inspector-hint"))] : []),
        ...(trigger.source === "template"
            ? paramFields(trigger, TRIGGER_TEMPLATES[trigger.templateId], (param) => triggerLabel(trigger, param),
                (change) => store.edit(trigger.id, change))
            : [
                field("Symbol", textInput(trigger.symbol, (symbol) => store.edit(trigger.id, () => ({ symbol })))),
                field("Notes", textInput(trigger.description, (description) => store.edit(trigger.id, () => ({ description })))),
            ]),
        field("Inverted (NOT)", checkbox(node.isInverted, invert)),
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

function renderInspector() {
    const area = byId("inspectorContent");
    const [only] = selection;
    if (selection.size === 1 && only instanceof Arrow) return redraw(area, only.id, () => edgeFields(only));
    if (selection.size !== 1 || !(only instanceof Node)) {
        return redraw(area, "", () => [element("p", "Select one state or trigger.", "inspector-hint")]);
    }
    redraw(area, `${only.id} ${only.entityId}`, () => {
        const entity = only.data;
        const fields = entity.kind === "state" ? stateFields(entity) : triggerFields(entity, only);
        const preview = entity.kind === "state" && store.list("subsystem").length ? [previewPanel()] : [];
        return [element("h3", entity.name), ...preview, ...fields];
    });
}

// Switching keeps the ID and name, plus any parameter both templates share.
function withTemplate({ id, name, templateId, params }, nextId) {
    if (nextId === "custom") return { id, name, source: "custom", symbol: "" };
    return {
        id, name, source: "template", templateId: nextId,
        params: defaultParams(SUBSTATE_TEMPLATES[nextId], SUBSTATE_TEMPLATES[templateId], params),
    };
}

function substateCard(subsystem) {
    const substates = subsystem.substates ?? [];
    const templates = [...Object.entries(SUBSTATE_TEMPLATES).map(([key, t]) => [key, t.label]), ["custom", "Custom code"]];

    const card = element("div", "", "subsystem glass no-active");
    card.append(element("h3", `${subsystem.name} substates`));
    for (const substate of substates) {
        const change = (next) => store.editItem(subsystem.id, "substates", substate.id, next);
        const edit = (changes) => change((current) => ({ ...current, ...changes }));
        const isCustom = substate.source === "custom";
        const box = editorRow([
            nameInput(subsystem.id, "substates", substate),
            named(`Template of ${substate.name}`, select(templates, isCustom ? "custom" : substate.templateId,
                (id) => change((current) => withTemplate(current, id)))),
            named(`Delete ${substate.name}`, button("×", "Delete substate", () => change(() => null))),
        ], isCustom
            ? [field("Java symbol", textInput(substate.symbol, (symbol) => edit({ symbol })))]
            : paramFields(substate, SUBSTATE_TEMPLATES[substate.templateId], (param) => substateLabel(subsystem, param),
                change));
        keyed(substate.id, box).classList.toggle("previewed", previewedSubstate(subsystem) === substate);
        followSubstate(box, substate);
        card.append(box);
    }
    card.append(buttonRow(button("+ Add substate", "Add a substate", () => {
        store.edit(subsystem.id, ({ substates: current = [] }) => ({ substates: [...current, {
            id: crypto.randomUUID(), name: store.freeName("SUBSTATE", current.map((s) => s.name)),
            source: "template", templateId: "talonfx.neutral", params: {},
        }] }));
        clearError();
    })));
    return card;
}

function column(...cards) {
    const el = element("div", "", "hw-column");
    el.append(...cards);
    return el;
}

function hardwareColumns() {
    const entity = selectedHardware();
    if (!entity) return [column(element("p", "Add a subsystem or sensor to start.", "inspector-hint"))];
    const card = { sensor: sensorCard, decision: decisionCard, request: requestCard }[entity.kind];
    if (card) return [column(card(entity))];
    return [column(motorCard(entity), configCard(entity)), column(previewPanel(), substateCard(entity))];
}

export function renderDetails() {
    renderInspector();
    redraw(byId("hwDetailPane"), selectedHardware()?.id ?? "", hardwareColumns);
    renderPreviewTab();
    refreshPreview();
}
