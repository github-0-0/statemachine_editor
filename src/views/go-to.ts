// Goes to the place where something can be changed: opens its tab, selects it and puts the focus on the right field.
import { showMachine } from "../core/project.ts";
import * as store from "../core/store.ts";
import type { Entity, Finding } from "../core/types.ts";
import { byId } from "../ui/by-id.ts";
import { graphObjects, isNode, nodesOf } from "../graph/board.ts";
import { deselectAll, isSelectable, selectNodes } from "../graph/selection.ts";
import { finishSlides, showOnBoard } from "../graph/viewport.ts";
import { ignoreHeldKeys } from "../ui/controls.ts";
import { afterPress } from "../ui/press.ts";
import { showView, type Sidebar } from "../ui/shell.ts";
import { selectSubsystem } from "./selected-subsystem.ts";

export interface Sides {
    readonly leftSide: Sidebar;
    readonly rightSide: Sidebar;
}
const CONTROL = ":is(input, select, button):not(:disabled)";

// Nothing in a group can have the focus while the group is closed, or while it slides open.
function openGroupOf(control: HTMLElement) {
    const group = control.closest("details");
    if (!group || group.open) return;
    group.classList.add("opens-at-once");
    group.open = true;
    group.getBoundingClientRect(); // applies the class before it is removed again
    group.classList.remove("opens-at-once");
}

// Focuses a control and marks it, or the row it is in, until it loses the focus.
function goToControl(control: HTMLElement | null, marked = control) {
    if (!control) return;
    openGroupOf(control);
    marked!.classList.add("found");
    control.addEventListener("blur", () => marked!.classList.remove("found"), { once: true });
    ignoreHeldKeys(control); // the Enter that chose the problem can still be held down
    control.focus();
    if (control instanceof HTMLInputElement) control.select();
}

function goToField(area: HTMLElement, path: readonly string[]) {
    const place = path.map((key) => `[data-key="${CSS.escape(key)}"]`).join(" ");
    goToControl(area.querySelector<HTMLElement>(`${place} ${CONTROL}`) ?? area.querySelector<HTMLElement>(CONTROL));
}

// The edits and selections before this are drawn first.
const afterDrawing = (work: () => void) => queueMicrotask(() => afterPress(work));

function goToRow({ id, kind }: Entity) {
    byId<HTMLDetailsElement>(`${kind}s`).open = true;
    finishSlides();
    const row = byId(`${kind}sList`).querySelector<HTMLElement>(`[data-key="${CSS.escape(id)}"]`)!;
    row.scrollIntoView({ block: "center" });
    goToControl(row.querySelector("button"), row);
}

// Shows what is selected in the inspector, with the focus on one of its settings, or on the first one.
export function openInspector(rightSide: Sidebar, path: readonly string[] = []) {
    showView("fsm");
    if (rightSide.isCollapsed()) rightSide.set(false);
    afterDrawing(() => goToField(byId("inspectorContent"), path));
}

// The settings of a state machine, which the inspector shows while nothing is selected.
export function goToSettings(machineId: string, rightSide: Sidebar, path: readonly string[] = ["name"]) {
    showMachine(machineId);
    deselectAll();
    openInspector(rightSide, path);
}

// One place on the board: a NOT block, or a node that lacks an arrow. A node gets the focus, to go on from there.
function goToPlace(entity: Entity, nodeId: string) {
    showMachine(store.machineIdOf(entity) ?? entity.id);
    showView("fsm");
    const object = graphObjects.get(nodeId);
    if (!object || !isSelectable(object)) return;
    selectNodes([object]);
    showOnBoard([object]);
    if (isNode(object)) afterDrawing(() => goToControl(object.el));
}

export function goToSubsystem(id: string, path: readonly string[] = []) {
    showView("subsystems");
    selectSubsystem(id);
    afterDrawing(() => goToField(byId("subsystemPane"), path));
}

// The button there that adds a substate.
export const ADD_SUBSTATE = "add substate"; // the key of its row
export const goToNewSubstate = (subsystemId: string) => goToSubsystem(subsystemId, [ADD_SUBSTATE]);

// The setting that says which part of the robot model a subsystem moves.
export function goToPart(subsystemId: string) {
    showView("preview3d");
    afterDrawing(() => goToField(byId("previewSetup"), [subsystemId, "part"]));
}

const cardOf = (id: string) => byId("hardwareView").querySelector<HTMLElement>(`[data-key="${CSS.escape(id)}"]`)!;

// The card of a motor or sensor.
export function goToDevice(id: string, path: readonly string[] = []) {
    showView("hardware");
    afterDrawing(() => {
        cardOf(id).scrollIntoView({ block: "center" });
        goToField(cardOf(id), path);
    });
}

// Goes to an item of findProblems(), findUnfinished() or findWarnings().
export function goTo({ entityId, nodeId, path }: Finding, { leftSide, rightSide }: Sides) {
    const entity = store.get(entityId);
    if (!entity) return;
    if (nodeId) return goToPlace(entity, nodeId);
    if (entity.kind === "machine") return goToSettings(entityId, rightSide, path);
    if (entity.kind === "subsystem" && path[0] === "visualization") return goToPart(entityId);
    if (entity.kind === "subsystem") return goToSubsystem(entityId, path);
    if (entity.kind === "motor" || entity.kind === "sensor") return goToDevice(entityId, path);
    showMachine(entity.machineId);
    showView("fsm");
    const nodes = nodesOf(entityId);
    if (!nodes.length) {
        if (leftSide.isCollapsed()) leftSide.set(false);
        return afterDrawing(() => goToRow(entity));
    }
    selectNodes(nodes);
    showOnBoard(nodes);
    openInspector(rightSide, path);
}
