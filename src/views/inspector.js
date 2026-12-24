import { graphObjects } from "../graph/board.js";
import { Arrow } from "../graph/arrow.js";
// Right sidebar for the selected node, and the substate editor in the hardware view.
import { element, field, textInput, numberInput, select, checkbox, button } from "../ui/controls.js";
import { motorCard, configCard, sensorCard, selectedHardware, nameInput, buttonRow, editorRow } from "./hardware-view.js";
import { followSubstate, previewPanel, previewedSubstate, refreshPreview, renderPreviewTab } from "./preview-view.js";
import * as store from "../core/store.js";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, defaultParams } from "../core/registry.js";
import { selection } from "../graph/selection.js";
import { Node } from "../graph/node.js";

const byId = (id) => document.getElementById(id);

function stateFields(state) {
    const assignments = state.assignments ?? {};
    const assign = (subsystemId, substateId) => {
        const { [subsystemId]: old, ...others } = assignments;
        store.update(state.id, { assignments: substateId ? { ...others, [subsystemId]: substateId } : others });
    };
    const subsystems = store.list("subsystem");
    const rows = subsystems.map((subsystem) => {
        const current = assignments[subsystem.id];
        const options = [["", "Unchanged"], ...(subsystem.substates ?? []).map((s) => [s.id, s.name])];
        return field(subsystem.name, select(withDeleted(options, current, "substate"), current,
            (substateId) => assign(subsystem.id, substateId)));
    });
    for (const id of Object.keys(assignments).filter((key) => !subsystems.some((s) => s.id === key))) {
        rows.push(field("⚠ Deleted subsystem", button("Remove", "Remove this assignment", () => assign(id, ""))));
    }
    return rows.length ? rows : [element("p", "Add a subsystem in Hardware & Subsystems first.", "inspector-hint")];
}

// Keeps a link to something deleted visible in its dropdown.
function withDeleted(options, value, kind) {
    return !value || options.some(([id]) => id === value) ? options : [...options, [value, `⚠ Deleted ${kind}`]];
}

function paramControl([, , type, , limits], value, save) {
    if (type === "sensor" || type === "subsystem") {
        const options = [["", "Choose…"], ...store.list(type).map((entity) => [entity.id, entity.name])];
        return select(withDeleted(options, value, type), value, save);
    }
    if (type === "boolean") return checkbox(value, save);
    return type === "number" ? numberInput(value, limits, save) : textInput(value, save);
}

// One labelled control per template parameter.
function paramFields({ params }, template, labelOf, save) {
    return template.params.map((param) => {
        const row = field(labelOf(param), paramControl(param, params[param[0]], (next) => save({ ...params, [param[0]]: next })));
        row.dataset.param = param[0];
        return row;
    });
}

// The tolerance is measured in the chosen subsystem's unit basis.
function triggerLabel(trigger, [key, label]) {
    const subsystem = store.get(trigger.params?.subsystemId);
    return key === "tolerance" && subsystem ? `${label} (${subsystem.unitBasis ?? "rot"})` : label;
}

function substateLabel({ unitBasis = "rot" }, [, label]) {
    const [position, velocity] = unitBasis === "rot_rpm" ? ["rot", "rpm"] : [unitBasis, `${unitBasis}/s`];
    return label.replace("(position)", `(${position})`).replace("(velocity)", `(${velocity})`);
}

function triggerFields(trigger, node) {
    const inverted = element("input");
    inverted.type = "checkbox";
    inverted.checked = node.isInverted;
    inverted.addEventListener("change", () => node.setNot(inverted.checked ? "left" : null));
    return [
        ...(trigger.source === "template"
            ? paramFields(trigger, TRIGGER_TEMPLATES[trigger.templateId], (param) => triggerLabel(trigger, param),
                (params) => store.update(trigger.id, { params }))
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
    const preview = entity.kind === "state" && store.list("subsystem").length ? [previewPanel()] : [];
    byId("inspectorContent").replaceChildren(element("h3", entity.name), ...preview, ...fields);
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
    const save = (next) => store.update(subsystem.id, { substates: next });
    const templates = [...Object.entries(SUBSTATE_TEMPLATES).map(([key, t]) => [key, t.label]), ["custom", "Custom code"]];

    const card = element("div", "", "subsystem glass no-active");
    card.append(element("h3", `${subsystem.name} substates`));
    for (const substate of substates) {
        const replace = (next) => save(substates.map((s) => (s.id === substate.id ? next : s)));
        const edit = (changes) => replace({ ...substate, ...changes });
        const isCustom = substate.source === "custom";
        const box = editorRow([
            nameInput(substate.name, (name) => edit({ name })),
            select(templates, isCustom ? "custom" : substate.templateId, (id) => replace(withTemplate(substate, id))),
            button("×", "Delete substate", () => save(substates.filter((s) => s.id !== substate.id))),
        ], isCustom
            ? [field("Java symbol", textInput(substate.symbol, (symbol) => edit({ symbol })))]
            : paramFields(substate, SUBSTATE_TEMPLATES[substate.templateId], (param) => substateLabel(subsystem, param),
                (params) => edit({ params })));
        box.classList.toggle("previewed", previewedSubstate(subsystem) === substate);
        followSubstate(box, substate);
        card.append(box);
    }
    card.append(buttonRow(button("+ Add substate", "Add a substate", () => save([...substates, {
        id: crypto.randomUUID(), name: `SUBSTATE ${substates.length + 1}`,
        source: "template", templateId: "talonfx.neutral", params: {},
    }]))));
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
    // Keep each column where it was scrolled to while its fields are edited.
    const pane = byId("hwDetailPane");
    const id = selectedHardware()?.id ?? "";
    const scrolled = pane.dataset.entity === id ? [...pane.children].map((el) => el.scrollTop) : [];
    pane.replaceChildren(...hardwareColumns());
    pane.dataset.entity = id;
    [...pane.children].forEach((el, index) => { el.scrollTop = scrolled[index] ?? 0; });
    renderPreviewTab();
    refreshPreview();
}
