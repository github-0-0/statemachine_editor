// Draws the lists of states, triggers and subsystems from the store.
import { missingReferences } from "../core/references.js";
import { addNamed } from "../core/new-items.js";
import * as store from "../core/store.js";
import { isDefaultState } from "../core/default-state.js";
import { openMachine } from "../core/machines.js";
import { removeEntity } from "../core/project.js";
import { nodesOf } from "../graph/board.js";
import { addNode } from "../graph/edit-board.js";
import { selectAdded, selectNodes, selectOffBoard, selectedEntity } from "../graph/selection.js";
import { showOnBoard } from "../graph/viewport.js";
import { renameEntity, startInlineRename } from "../ui/inline-rename.js";
import { keyed, on, redraw } from "../ui/redraw.js";
import { clearError, showRefusal } from "../ui/banner.js";
import { addOnEnter, emptyField, ignoreHeldKeys, named } from "../ui/controls.js";
import { issueMark } from "./issues.js";
import { selectSubsystem, selectedSubsystem } from "./selected-subsystem.js";

const byId = (id) => document.getElementById(id);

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
    showOnBoard(nodes);
}

// Clicking a row, or pressing Enter on its name, opens it: in the inspector, or in the Subsystems tab.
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

function marksOf(entity) {
    const missing = missingMark(entity);
    return missing.length ? missing : [issueMark(entity.id)].filter(Boolean);
}

// Puts a state on the board, or one more copy of a trigger.
function placeButton(entity, fullName, isOnBoard) {
    const place = button("==>", isOnBoard ? "Add a copy to the board" : "Put on the board", () => {
        const current = store.get(entity.id);
        if (!current || (current.kind === "state" && nodesOf(current.id).length)) return;
        selectAdded(addNode(current));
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
    return named(`Delete ${fullName}`, button("×", "Delete", () => removeEntity(entity.id)));
}

// A state or trigger in the left panel
function boardRow(entity) {
    const isOnBoard = nodesOf(entity.id).length > 0;
    const fullName = `${entity.kind} ${entity.name}`; // a state and a trigger can have the same name
    const el = document.createElement("div");
    el.className = `board-row ${entity.kind} ${entity.kind}s glass`;
    const name = named(fullName, scrollingName(entity.name));
    el.append(name, ...marksOf(entity));
    if (!isDefaultState(entity)) el.append(renameButton(entity, fullName), deleteButton(entity, fullName));
    if (entity.kind === "trigger" || !isOnBoard) el.append(placeButton(entity, fullName, isOnBoard));
    makeSelectable(el, name, selectedEntity()?.entity.id === entity.id, () => selectInInspector(entity.id));
    return keyed(entity.id, el);
}

// A subsystem on the Subsystems tab.
function subsystemRow(entity) {
    const fullName = `${entity.kind} ${entity.name}`;
    const el = document.createElement("div");
    el.className = "hw-list-item";
    const name = document.createElement("span");
    name.className = "hw-item-name";
    name.textContent = entity.name;
    el.append(named(fullName, name), ...marksOf(entity), renameButton(entity, fullName), deleteButton(entity, fullName));
    makeSelectable(el, name, selectedSubsystem()?.id === entity.id, () => selectSubsystem(entity.id));
    return keyed(entity.id, el);
}

export function renderLists() {
    const lists = {
        statesList: ["state", boardRow], triggersList: ["trigger", boardRow],
        subsystemsList: ["subsystem", subsystemRow],
    };
    const isInView = ({ machineId }) => !machineId || machineId === openMachine().id;
    for (const [id, [kind, row]] of Object.entries(lists)) redraw(byId(id), "", () => store.list(kind).filter(isInView).map(row));
}

// The card that adds a state, in a free place on the board.
export function setupStateAdder() {
    const input = byId("stateName");
    byId("addStateBtn").addEventListener("click", () => {
        const { entity, reason } = addNamed("state", input.value);
        if (!entity) return showRefusal(reason);
        selectAdded(addNode(entity));
        emptyField(input);
        clearError();
    });
    addOnEnter(byId("addStateBtn"), input);
}
