import { graphObjects } from "../graph/board.js";
import { Arrow } from "../graph/arrow.js";
// Right sidebar for what is selected, or else for the open state machine, and the substate editor in the hardware view.
import { element, field, textInput, numberInput, select, checkbox, button, ignoreHeldKeys, named } from "../ui/controls.js";
import { clearError } from "../ui/banner.js";
import { keyed, redraw } from "../ui/redraw.js";
import {
    motorCard, configCard, sensorCard, selectedHardware, nameInput, buttonRow, editorRow, withLinked,
} from "./hardware-view.js";
import { machineFields } from "./machine-view.js";
import { assignmentFields } from "./assignments-view.js";
import { followSubstate, previewPanel, previewedSubstate, refreshPreview, renderPreviewTab } from "./preview-view.js";
import * as store from "../core/store.js";
import { offeredTo, openMachine } from "../core/machines.js";
import { BUTTONS, SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, defaultParams } from "../core/registry.js";
import { jointOf } from "../preview/pose.js";
import { selectedEntity, selection } from "../graph/selection.js";
import { nodesOf } from "../graph/node.js";

const byId = (id) => document.getElementById(id);

function stateFields(state) {
    const rows = assignmentFields(state);
    return [
        startField(state),
        ...(rows.length ? rows : [element("p", "Add a subsystem in Hardware & Subsystems first.", "inspector-hint")]),
    ];
}

// Says that this is the default state, or offers to make it that.
function startField({ id, machineId }) {
    const machine = store.get(machineId);
    if (machine.defaultStateId === id) return element("p", `START: ${machine.name} begins in this state.`, "inspector-hint");
    return keyed("start", buttonRow(button("Start here", "Make this the default state",
        () => store.edit(machineId, () => ({ defaultStateId: id })))));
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
function paramFields({ params, templateId }, template, labelOf, change) {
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

function renderInspector() {
    const area = byId("inspectorContent");
    const [only] = selection;
    if (selection.size === 1 && only instanceof Arrow) return redraw(area, only.id, () => edgeFields(only));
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
    const add = button("+ Add substate", "Add a substate", () => {
        store.edit(subsystem.id, ({ substates: current = [] }) => ({ substates: [...current, {
            id: crypto.randomUUID(), name: store.freeName("SUBSTATE", current.map((s) => s.name)),
            source: "template", templateId: "talonfx.neutral", params: {},
        }] }));
        clearError();
    });
    card.append(buttonRow(ignoreHeldKeys(add)));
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
    if (entity.kind === "sensor") return [column(sensorCard(entity))];
    return [column(motorCard(entity), configCard(entity)), column(previewPanel(), substateCard(entity))];
}

export function renderDetails() {
    renderInspector();
    redraw(byId("hwDetailPane"), selectedHardware()?.id ?? "", hardwareColumns);
    renderPreviewTab();
    refreshPreview();
}
