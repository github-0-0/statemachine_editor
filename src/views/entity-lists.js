import { missingReferences } from "../core/references.js";
import { nextPort } from "../core/devices.js";
import { selectHardware, selectedHardware } from "./hardware-view.js";
import { issueMark, startMark } from "./issues.js";
// Draws the sidebar lists and the hardware view from the store.
import * as store from "../core/store.js";
import { isDefaultState } from "../core/default-state.js";
import { openMachine } from "../core/machines.js";
import { changed } from "../core/changes.js";
import { Node, nodesOf } from "../graph/node.js";
import { selectAdded, selectNodes, selectOffBoard, selectedEntity } from "../graph/selection.js";
import { showOnBoard } from "../graph/viewport.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { afterPress } from "../ui/press.js";
import { keyed, on, redraw } from "../ui/redraw.js";
import { clearError, showBanner, showRefusal } from "../ui/banner.js";
import { addOnEnter, emptyField, ignoreHeldKeys, named } from "../ui/controls.js";

const byId = (id) => document.getElementById(id);

export function renameEntity(entity, value) {
    if (!store.get(entity?.id)) return;
    const name = value.toUpperCase();
    if (store.isNameTaken({ ...entity, name })) return showRefusal(`"${name}" already exists.`);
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

// Shows a state or trigger in the inspector, and all its places on the board.
function selectInInspector(id) {
    const nodes = nodesOf(id);
    if (!nodes.length) return selectOffBoard(id);
    selectNodes(nodes);
    showOnBoard(nodes.map(({ el }) => el));
}

// Clicking a row, or pressing Enter on its name, opens it: in the inspector, or in the editor of the Hardware tab.
function makeSelectable(el, name, isSelected, open) {
    el.classList.toggle("active", isSelected);
    name.tabIndex = 0;
    name.setAttribute("role", "button");
    name.setAttribute("aria-pressed", String(isSelected));
    on(el, "click", (event) => {
        if (!event.target.closest("button, .inline-rename-row")) open();
    });
    on(name, "keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) open();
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

// Puts a state on the board, or one more copy of a trigger.
function placeButton(entity, fullName, isOnBoard) {
    const place = button(isOnBoard ? "Copy" : "Place", isOnBoard ? "Add a copy to the board" : "Put on the board", () => {
        const current = store.get(entity.id);
        if (!current || (current.kind === "state" && nodesOf(current.id).length)) return;
        selectAdded(new Node(current));
        changed();
        clearError();
    });
    place.classList.add("add-to-board");
    named(isOnBoard ? `Add another copy of ${fullName} to the board` : `Add ${fullName} to board`, place);
    return keyed("place", ignoreHeldKeys(place)); // the same key for both, so it keeps focus
}

function renameButton(entity, fullName) {
    return named(`Rename ${fullName}`, button("✎", "Rename", ({ currentTarget }) => startInlineRename(currentTarget.parentElement.firstElementChild,
        store.get(entity.id)?.name, (value) => renameEntity(entity, value))));
}

function deleteButton(entity, fullName) {
    return named(`Delete ${fullName}`, button("×", "Delete", () => {
        for (const node of nodesOf(entity.id)) node.remove();
        store.remove(entity.id);
    }));
}

// A state or trigger in the left panel. CSS shows its buttons only while they are needed.
function boardRow(entity) {
    const isOnBoard = nodesOf(entity.id).length > 0;
    const isDefault = isDefaultState(entity);
    const fullName = `${entity.kind} ${entity.name}`; // a state and a trigger can have the same name
    const el = document.createElement("div");
    el.className = `board-row ${entity.kind} ${entity.kind}s glass`;
    el.classList.toggle("off-board", !isOnBoard);
    const name = named(fullName, scrollingName(entity.name));
    const buttons = [
        entity.kind === "trigger" || !isOnBoard ? placeButton(entity, fullName, isOnBoard) : null,
        ...(isDefault ? [] : [renameButton(entity, fullName), deleteButton(entity, fullName)]),
    ];
    const missing = missingMark(entity);
    // Last, so that they stay in their place when the buttons appear.
    const marks = [isDefault ? startMark() : null, ...(missing.length ? missing : [issueMark(entity.id)])];
    el.append(...[name, ...buttons, ...marks].filter(Boolean));
    makeSelectable(el, name, selectedEntity()?.entity.id === entity.id, () => selectInInspector(entity.id));
    return keyed(entity.id, el);
}

// A subsystem or sensor on the Hardware tab.
function hardwareRow(entity) {
    const fullName = `${entity.kind} ${entity.name}`;
    const el = document.createElement("div");
    el.className = "hw-list-item";
    const name = document.createElement("span");
    name.className = "hw-item-name";
    name.textContent = entity.name;
    el.append(named(fullName, name), ...missingMark(entity), renameButton(entity, fullName), deleteButton(entity, fullName));
    makeSelectable(el, name, selectedHardware()?.id === entity.id, () => selectHardware(entity.id));
    return keyed(entity.id, el);
}

export function renderLists() {
    const lists = {
        statesList: ["state", boardRow], triggersList: ["trigger", boardRow],
        hwSubsystemsList: ["subsystem", hardwareRow], hwSensorsList: ["sensor", hardwareRow],
    };
    const isInView = ({ machineId }) => !machineId || machineId === openMachine().id;
    for (const [id, [kind, row]] of Object.entries(lists)) redraw(byId(id), "", () => store.list(kind).filter(isInView).map(row));
}

export function setupHardwareAdders() {
    byId("hwPresetSelect").replaceChildren(new Option("TalonFxSubsystem"));
    const types = ["DIO_DIGITAL_INPUT", "CANRANGE", "CANCODER", "PIGEON2", "VISION"];
    byId("hwSensorTypeSelect").replaceChildren(...types.map((type) => new Option(type)));

    function addHardware(kind, inputId, fields = {}) {
        const input = byId(inputId);
        const name = input.value.trim().toUpperCase() || store.freeName(kind.toUpperCase(), store.list(kind).map((e) => e.name));
        if (store.isNameTaken({ kind, name })) return showBanner(`"${name}" already exists.`);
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
    addOnEnter(byId("hwAddSubsystemBtn"), byId("hwNewSubsystemName"));
    addOnEnter(byId("hwAddSensorBtn"), byId("hwNewSensorName"));
}
