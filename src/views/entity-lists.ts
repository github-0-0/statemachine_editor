// Draws the lists of states, triggers and subsystems from the store.
import { missingReferences } from "../core/references.ts";
import { addNamed } from "../core/new-items.ts";
import * as store from "../core/store.ts";
import { isDefaultState } from "../core/default-state.ts";
import { openMachine } from "../core/machines.ts";
import { removeEntity } from "../core/project.ts";
import type { Entity, State, Subsystem, Trigger } from "../core/types.ts";
import { nodesOf } from "../graph/board.ts";
import { addNode } from "../graph/edit-board.ts";
import { selectAdded, selectNodes, selectOffBoard, selectedEntity } from "../graph/selection.ts";
import { showOnBoard } from "../graph/viewport.ts";
import { renameEntity, startInlineRename } from "../ui/inline-rename.ts";
import { keyed, on, redraw, type HandlerOf } from "../ui/redraw.ts";
import { clearError, showRefusal } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { addOnEnter, emptyField, ignoreHeldKeys, named } from "../ui/controls.ts";
import { issueMark } from "./issues.ts";
import { selectSubsystem, selectedSubsystem } from "./selected-subsystem.ts";

function button(label: string, title: string, onClick: HandlerOf<HTMLButtonElement, "click">) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.title = title;
    on(el, "click", onClick);
    return keyed(title, el);
}

// Shows a state or trigger in the inspector, and all its places on the board.
function selectInInspector(id: string) {
    const nodes = nodesOf(id);
    if (!nodes.length) return selectOffBoard(id);
    selectNodes(nodes);
    showOnBoard(nodes);
}

// Clicking a row, or pressing Enter on its name, opens it: in the inspector, or in the Subsystems tab.
function makeSelectable(el: HTMLElement, name: HTMLElement, isSelected: boolean, open: () => void) {
    el.classList.toggle("active", isSelected);
    name.tabIndex = 0;
    name.setAttribute("role", "button");
    name.setAttribute("aria-pressed", String(isSelected));
    on(el, "click", (event) => {
        if (!(event.target as Element).closest("button, .inline-rename-row")) open();
    });
    on(name, "keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) open();
    });
}

// One line that scrolls sideways when it is too long. Browsers let Tab reach it only then.
export function scrollingName(name: string) {
    const el = document.createElement("span");
    el.className = "scrolling-name";
    el.textContent = name;
    el.title = name;
    return el;
}

// A list with the ⚠ for an entity that uses something deleted, or an empty one.
export function missingMark(entity: Entity) {
    const missing = missingReferences(entity, store.get);
    if (!missing.length) return [];
    const warning = document.createElement("span");
    warning.className = "missing-link";
    warning.textContent = "⚠";
    warning.title = `Uses ${missing.join(", ")}`;
    return [warning];
}

function marksOf(entity: Entity) {
    const missing = missingMark(entity);
    return missing.length ? missing : [issueMark(entity.id)].filter((mark) => mark !== null);
}

// Puts a state on the board, or one more copy of a trigger.
function placeButton(entity: State | Trigger, fullName: string, isOnBoard: boolean) {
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

function renameButton(entity: Entity, fullName: string) {
    return named(`Rename ${fullName}`, button("✎", "Rename", ({ currentTarget }) => startInlineRename(
        currentTarget.parentElement!.firstElementChild as HTMLElement, store.get(entity.id)?.name ?? "", (value) => renameEntity(entity, value))));
}

function deleteButton(entity: Entity, fullName: string) {
    return named(`Delete ${fullName}`, button("×", "Delete", () => removeEntity(entity.id)));
}

// A state or trigger in the left panel
function boardRow(entity: State | Trigger) {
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
function subsystemRow(entity: Subsystem) {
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
    const isInView = ({ machineId }: State | Trigger) => machineId === openMachine().id;
    redraw(byId("statesList"), "", () => store.list("state").filter(isInView).map(boardRow));
    redraw(byId("triggersList"), "", () => store.list("trigger").filter(isInView).map(boardRow));
    redraw(byId("subsystemsList"), "", () => store.list("subsystem").map(subsystemRow));
}

// The card that adds a state, in a free place on the board.
export function setupStateAdder() {
    const input = byId<HTMLInputElement>("stateName");
    byId("addStateBtn").addEventListener("click", () => {
        const { entity, reason } = addNamed("state", input.value);
        if (!entity) return showRefusal(reason);
        selectAdded(addNode(entity));
        emptyField(input);
        clearError();
    });
    addOnEnter(byId("addStateBtn"), input);
}
