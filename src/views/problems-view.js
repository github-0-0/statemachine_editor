// Shows the problems of the project: in the red bar of the Hardware tab, and in a list over the board that a button
// opens. A click on a problem goes to it.
import { findProblems } from "../core/problems.js";
import { boardOf } from "../core/project.js";
import * as store from "../core/store.js";
import { nodesOf } from "../graph/node.js";
import { deselectAll, selectNodes } from "../graph/selection.js";
import { finishSlides, showOnBoard } from "../graph/viewport.js";
import { button, element, ignoreHeldKeys } from "../ui/controls.js";
import { afterPress } from "../ui/press.js";
import { keyed, redraw } from "../ui/redraw.js";
import { showView } from "../ui/shell.js";
import { selectHardware } from "./hardware-view.js";
import { openFromList } from "./machine-bar.js";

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
const afterDrawing = (work) => queueMicrotask(() => afterPress(work));

function goToRow({ id, kind }) {
    byId(`${kind}s`).open = true;
    finishSlides();
    const row = byId(`${kind}sList`).querySelector(`[data-key="${CSS.escape(id)}"]`);
    row.scrollIntoView({ block: "center" });
    goToControl(row.querySelector("button"), row);
}

function openInspector(rightSide, path) {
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

function goTo({ entityId, path }, { leftSide, rightSide }) {
    const entity = store.get(entityId);
    if (!entity) return;
    if (entity.kind === "machine") return goToSettings(entityId, rightSide, path);
    if (entity.kind !== "state" && entity.kind !== "trigger") {
        showView("hardware");
        selectHardware(entityId);
        return afterDrawing(() => goToField(byId("hwDetailPane"), path));
    }
    openFromList(entity.machineId);
    showView("fsm");
    const nodes = nodesOf(entityId);
    if (!nodes.length) {
        if (leftSide.isCollapsed()) leftSide.set(false);
        return afterDrawing(() => goToRow(entity));
    }
    selectNodes(nodes);
    showOnBoard(nodes.map(({ el }) => el));
    openInspector(rightSide, path);
}

function setOpen(isOpen) {
    byId("problemsBtn").setAttribute("aria-expanded", String(isOpen));
    byId("problemsList").hidden = !isOpen;
}
const isOpen = () => !byId("problemsList").hidden;

export function renderProblems(sides) {
    const problems = findProblems(boardOf);
    const hadFocus = byId("problems").contains(document.activeElement);
    const items = () => problems.map((problem) => {
        const item = element("div");
        item.append(button(problem.text, "Go to this problem", () => goTo(problem, sides)));
        return keyed([problem.entityId, ...problem.path].join(" "), item);
    });
    redraw(byId("hwConflictBar"), "", items);
    redraw(byId("problemsList"), "", items);
    byId("problemsBtn").textContent = `⚠ ${problems.length} ${problems.length === 1 ? "problem" : "problems"}`;
    byId("problems").hidden = !problems.length;
    if (problems.length) return;
    setOpen(false);
    if (hadFocus) byId("viewport").focus();
}

export function setupProblems() {
    byId("problemsBtn").addEventListener("click", () => setOpen(!isOpen()));
    byId("problems").addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !isOpen()) return;
        event.stopPropagation(); // it would also deselect
        setOpen(false);
        byId("problemsBtn").focus();
    });
}
