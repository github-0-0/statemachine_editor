// Goes to the place where something can be changed: opens its tab, selects it and puts the focus on the right field.
import * as store from "../core/store.ts";
import { graphObjects, isNode, nodesOf } from "../graph/board.ts";
import { deselectAll, selectNodes } from "../graph/selection.ts";
import { finishSlides, showOnBoard } from "../graph/viewport.ts";
import { ignoreHeldKeys } from "../ui/controls.ts";
import { afterPress } from "../ui/press.ts";
import { showView } from "../ui/shell.ts";
import { openFromList } from "./machine-bar.ts";
import { selectSubsystem } from "./selected-subsystem.ts";

const byId = (id) => document.getElementById(id);
const CONTROL = ":is(input, select, button):not(:disabled)";

// Focuses a control and marks it, or the row it is in, until it loses the focus.
function goToControl(control, marked = control) {
    if (!control) return;
    marked.classList.add("found");
    control.addEventListener("blur", () => marked.classList.remove("found"), { once: true });
    ignoreHeldKeys(control); // the Enter that chose the problem can still be held down
    control.focus();
    control.select?.();
}

function goToField(area, path) {
    const place = path.map((key) => `[data-key="${CSS.escape(key)}"]`).join(" ");
    goToControl(area.querySelector(`${place} ${CONTROL}`) ?? area.querySelector(CONTROL));
}

// The edits and selections before this are drawn first.
export const afterDrawing = (work) => queueMicrotask(() => afterPress(work));

function goToRow({ id, kind }) {
    byId(`${kind}s`).open = true;
    finishSlides();
    const row = byId(`${kind}sList`).querySelector(`[data-key="${CSS.escape(id)}"]`);
    row.scrollIntoView({ block: "center" });
    goToControl(row.querySelector("button"), row);
}

// Shows what is selected in the inspector, with the focus on one of its settings, or on the first one.
export function openInspector(rightSide, path = []) {
    showView("fsm");
    if (rightSide.isCollapsed()) rightSide.set(false);
    afterDrawing(() => goToField(byId("inspectorContent"), path));
}

// The settings of a state machine, which the inspector shows while nothing is selected.
export function goToSettings(machineId, rightSide, path = ["name"]) {
    openFromList(machineId);
    deselectAll();
    openInspector(rightSide, path);
}

// One place on the board: a NOT block, or a node that lacks an arrow. A node gets the focus, to go on from there.
function goToPlace({ machineId = null, id }, nodeId) {
    openFromList(machineId ?? id);
    showView("fsm");
    const object = graphObjects.get(nodeId);
    if (!object) return;
    selectNodes([object]);
    showOnBoard([object]);
    if (isNode(object)) afterDrawing(() => goToControl(object.el));
}

export function goToSubsystem(id, path = []) {
    showView("subsystems");
    selectSubsystem(id);
    afterDrawing(() => goToField(byId("subsystemPane"), path));
}

const cardOf = (id) => byId("hardwareView").querySelector(`[data-key="${CSS.escape(id)}"]`);

// The card of a motor or sensor.
export function goToDevice(id, path = []) {
    showView("hardware");
    afterDrawing(() => {
        cardOf(id).scrollIntoView({ block: "center" });
        goToField(cardOf(id), path);
    });
}

// Goes to an item of findProblems() or findUnfinished().
export function goTo({ entityId, nodeId, path }, { leftSide, rightSide }) {
    const entity = store.get(entityId);
    if (!entity) return;
    if (nodeId) return goToPlace(entity, nodeId);
    if (entity.kind === "machine") return goToSettings(entityId, rightSide, path);
    if (entity.kind === "subsystem") return goToSubsystem(entityId, path);
    if (entity.kind === "motor" || entity.kind === "sensor") return goToDevice(entityId, path);
    openFromList(entity.machineId);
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
