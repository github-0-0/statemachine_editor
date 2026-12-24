import { missingReferences } from "../core/references.js";
import { conflicts, nextPort, strayFollowers } from "../core/devices.js";
import { selectHardware, selectedHardware } from "./hardware-view.js";
// Draws the sidebar lists and the hardware view from the store.
import * as store from "../core/store.js";
import { changed } from "../core/changes.js";
import { Node, nodesOf } from "../graph/node.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { afterPress } from "../ui/press.js";
import { keyed, on, redraw } from "../ui/redraw.js";
import { clearError, showBanner, showRefusal } from "../ui/banner.js";
import { addOnEnter, emptyField, ignoreHeldKeys, named } from "../ui/controls.js";

const byId = (id) => document.getElementById(id);

export function renameEntity(entity, value) {
    if (!store.get(entity?.id)) return;
    const name = value.toUpperCase();
    if (store.isNameTaken(entity.kind, name, entity.id)) return showRefusal(`"${name}" already exists.`);
    store.update(entity.id, { name });
    clearError();
    // Measured when the rename field is gone.
    afterPress(() => Node.refreshLabels(nodesOf(entity.id)));
}

function button(label, title, onClick) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.title = title;
    on(el, "click", onClick);
    return keyed(title, el);
}

// Clicking a row on the Hardware tab, or pressing Enter on its name, opens it in the editor.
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

// One line that scrolls sideways when it is too long. Browsers let Tab reach it only then.
export function scrollingName(name) {
    const el = document.createElement("span");
    el.className = "scrolling-name";
    el.textContent = name;
    el.title = name;
    return el;
}

// A list with the ⚠ for an entity that uses something deleted, or an empty one.
export function missingMark(entity) {
    const missing = missingReferences(entity, store.get);
    if (!missing.length) return [];
    const warning = document.createElement("span");
    warning.className = "missing-link";
    warning.textContent = "⚠";
    warning.title = `Uses ${missing.join(", ")}`;
    return [warning];
}

function row(entity) {
    const el = document.createElement("div");
    const isForBoard = entity.kind === "state" || entity.kind === "trigger";
    const isInput = entity.kind === "decision" || entity.kind === "request";
    el.className = isForBoard ? `${entity.kind} ${entity.kind}s glass form-card-mb` : "hw-list-item";
    const name = isForBoard ? scrollingName(entity.name) : document.createElement("span");
    name.textContent = entity.name;
    el.append(name);
    if (isInput) {
        const kind = document.createElement("span");
        kind.className = "hw-item-kind";
        kind.textContent = entity.kind;
        el.append(kind);
    }
    // Two of different kinds can have the same name.
    const fullName = `${entity.kind} ${entity.name}`;
    el.append(...missingMark(entity));
    if (!isForBoard) makeSelectable(el, named(fullName, name), entity);
    el.append(
        named(`Rename ${fullName}`, button("✎", "Rename", ({ currentTarget }) => startInlineRename(currentTarget.parentElement.firstElementChild,
            store.get(entity.id)?.name, (value) => renameEntity(entity, value)))),
        named(`Delete ${fullName}`, button("×", "Delete", () => {
            for (const node of nodesOf(entity.id)) node.remove();
            store.remove(entity.id);
        })),
    );
    const isOnBoard = nodesOf(entity.id).length > 0;
    if (entity.kind === "trigger" || (entity.kind === "state" && !isOnBoard)) {
        const add = button("==>", "Add to board", () => {
            const current = store.get(entity.id);
            if (!current || (current.kind === "state" && nodesOf(current.id).length)) return;
            new Node(current);
            changed();
            clearError();
        });
        named(isOnBoard ? `Add another copy of ${fullName} to the board` : `Add ${fullName} to board`, add);
        if (isOnBoard) add.title = "Add another copy to the board"; // still keyed as the same button, so it keeps focus
        add.classList.add("add-to-board");
        ignoreHeldKeys(add);
        el.append(add);
    }
    return keyed(entity.id, el);
}

export function renderLists() {
    const containers = {
        statesList: ["state"], triggersList: ["trigger"], hwSubsystemsList: ["subsystem"], hwSensorsList: ["sensor"],
        hwInputsList: ["decision", "request"],
    };
    for (const [id, kinds] of Object.entries(containers)) redraw(byId(id), "", () => store.list(...kinds).map(row));
    const problems = [...conflicts().map((conflict) => `Duplicate ${conflict}`), ...strayFollowers()];
    for (const entity of store.list("state", "trigger", "decision")) {
        for (const missing of missingReferences(entity, store.get)) problems.push(`${entity.kind} ${entity.name} uses ${missing}`);
    }
    byId("hwConflictBar").textContent = problems.join(" · ");
    byId("hwConflictBar").classList.toggle("visible", problems.length > 0);
}

export function setupHardwareAdders() {
    byId("hwPresetSelect").replaceChildren(new Option("TalonFxSubsystem"));
    const types = ["DIO_DIGITAL_INPUT", "CANCODER", "PIGEON2", "VISION"];
    byId("hwSensorTypeSelect").replaceChildren(...types.map((type) => new Option(type)));

    function addHardware(kind, inputId, fields = {}) {
        const input = byId(inputId);
        const name = input.value.trim().toUpperCase() || store.freeName(kind.toUpperCase(), store.list(kind).map((e) => e.name));
        if (store.isNameTaken(kind, name)) return showBanner(`"${name}" already exists.`);
        selectHardware(store.add(kind, { ...fields, name }).id);
        emptyField(input);
        clearError();
    }
    byId("hwAddSubsystemBtn").addEventListener("click", () =>
        addHardware("subsystem", "hwNewSubsystemName", { classId: "TalonFxSubsystem", port: nextPort("rio", false) }));
    byId("hwAddSensorBtn").addEventListener("click", () => {
        const deviceType = byId("hwSensorTypeSelect").value;
        addHardware("sensor", "hwNewSensorName", { deviceType, port: nextPort("rio", deviceType === "DIO_DIGITAL_INPUT") });
    });
    byId("hwAddInputBtn").addEventListener("click", () => addHardware(byId("hwInputTypeSelect").value, "hwNewInputName"));
    addOnEnter(byId("hwAddSubsystemBtn"), byId("hwNewSubsystemName"));
    addOnEnter(byId("hwAddSensorBtn"), byId("hwNewSensorName"));
    addOnEnter(byId("hwAddInputBtn"), byId("hwNewInputName"));
}
