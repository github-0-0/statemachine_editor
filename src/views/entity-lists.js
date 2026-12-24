import { missingReferences } from "../core/references.js";
import { conflicts, nextPort, strayFollowers } from "../core/devices.js";
import { selectHardware, selectedHardware } from "./hardware-view.js";
// Draws the sidebar lists and the hardware view from the store.
import * as store from "../core/store.js";
import { graphObjects } from "../graph/board.js";
import { Node } from "../graph/node.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { afterPress } from "../ui/press.js";
import { keyed, on, redraw } from "../ui/redraw.js";
import { clearError, showBanner } from "../ui/banner.js";
import { named } from "../ui/controls.js";

const byId = (id) => document.getElementById(id);
const nodesOf = (id) => [...graphObjects.values()].filter((o) => o instanceof Node && o.data.id === id);

export function renameEntity(entity, value) {
    if (!store.get(entity?.id)) return;
    const name = value.toUpperCase();
    if (store.isNameTaken(entity.kind, name, entity.id)) return showBanner(`"${name}" already exists.`);
    store.update(entity.id, { name });
    clearError();
    // Measured when the rename field is gone.
    afterPress(() => { for (const node of nodesOf(entity.id)) node.refreshLabel(); });
}

function button(label, title, onClick) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.title = title;
    on(el, "click", onClick);
    return keyed(title, el);
}

// Clicking a hardware row, or pressing Enter on its name, opens it in the editor.
function makeSelectable(el, name, entity) {
    const selected = selectedHardware()?.id === entity.id;
    el.classList.toggle("active", selected);
    name.className = "hw-item-name";
    name.tabIndex = 0;
    name.setAttribute("role", "button");
    name.setAttribute("aria-pressed", String(selected));
    on(el, "click", (event) => {
        if (!event.target.closest("button, .inline-rename-row")) selectHardware(entity.id);
    });
    on(name, "keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        selectHardware(entity.id);
    });
}

function row(entity) {
    const el = document.createElement("div");
    const isHardware = entity.kind === "subsystem" || entity.kind === "sensor";
    el.className = isHardware ? "hw-list-item" : `${entity.kind} ${entity.kind}s glass form-card-mb`;
    const name = document.createElement("span");
    name.textContent = entity.name;
    el.append(name);
    const missing = missingReferences(entity, store.get);
    if (missing.length) {
        const warning = document.createElement("span");
        warning.className = "missing-link";
        warning.textContent = "⚠";
        warning.title = `Uses ${missing.join(", ")}`;
        el.append(warning);
    }
    if (isHardware) makeSelectable(el, name, entity);
    el.append(
        named(`Rename ${entity.name}`, button("✎", "Rename", ({ currentTarget }) => startInlineRename(currentTarget.parentElement.firstElementChild,
            store.get(entity.id)?.name, (value) => renameEntity(entity, value)))),
        named(`Delete ${entity.name}`, button("×", "Delete", () => {
            for (const node of nodesOf(entity.id)) node.remove();
            store.remove(entity.id);
        })),
    );
    if (!isHardware && !nodesOf(entity.id).length) {
        const add = named(`Add ${entity.name} to board`, button("==>", "Add to board", () => {
            if (!store.get(entity.id) || nodesOf(entity.id).length) return;
            new Node(store.get(entity.id));
            store.update(entity.id, {});
            clearError();
        }));
        add.classList.add("add-to-board");
        el.append(add);
    }
    return keyed(entity.id, el);
}

export function renderLists() {
    const containers = { state: "statesList", trigger: "triggersList", subsystem: "hwSubsystemsList", sensor: "hwSensorsList" };
    for (const [kind, id] of Object.entries(containers)) redraw(byId(id), "", () => store.list(kind).map(row));
    const problems = [...conflicts().map((conflict) => `Duplicate ${conflict}`), ...strayFollowers()];
    for (const entity of store.list("state", "trigger")) {
        for (const missing of missingReferences(entity, store.get)) problems.push(`${entity.name} uses ${missing}`);
    }
    byId("hwConflictBar").textContent = problems.join(" · ");
    byId("hwConflictBar").classList.toggle("visible", problems.length > 0);
}

export function setupHardwareAdders() {
    byId("hwPresetSelect").replaceChildren(new Option("TalonFxSubsystem"));
    const types = ["DIO_DIGITAL_INPUT", "CANCODER", "PIGEON2", "VISION"];
    byId("hwSensorTypeSelect").replaceChildren(...types.map((type) => new Option(type)));

    function addHardware(kind, inputId, fields) {
        const input = byId(inputId);
        const name = input.value.trim().toUpperCase() || store.freeName(kind.toUpperCase(), store.list(kind).map((e) => e.name));
        if (store.isNameTaken(kind, name)) return showBanner(`"${name}" already exists.`);
        const dio = fields.deviceType === "DIO_DIGITAL_INPUT";
        const port = nextPort("rio", dio);
        selectHardware(store.add(kind, { ...fields, name, port }).id);
        input.value = "";
        clearError();
    }
    byId("hwAddSubsystemBtn").addEventListener("click", () =>
        addHardware("subsystem", "hwNewSubsystemName", { classId: "TalonFxSubsystem" }));
    byId("hwAddSensorBtn").addEventListener("click", () =>
        addHardware("sensor", "hwNewSensorName", { deviceType: byId("hwSensorTypeSelect").value }));
}
