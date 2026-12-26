// The Problems tab: what is wrong or missing, with the number in the tab itself. A click in the list goes to the place where
// it can be fixed.
import * as store from "../core/store.js";
import { graphObjects, isNode, nodesOf } from "../graph/board.js";
import { deselectAll, selectNodes } from "../graph/selection.js";
import { finishSlides, showOnBoard } from "../graph/viewport.js";
import { button, element, ignoreHeldKeys } from "../ui/controls.js";
import { afterPress } from "../ui/press.js";
import { keyed, redraw } from "../ui/redraw.js";
import { showView } from "../ui/shell.js";
import { selectHardware } from "./hardware-view.js";
import { allIssues, markNodes } from "./issues.js";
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

function goTo({ entityId, nodeId, path }, { leftSide, rightSide }) {
    const entity = store.get(entityId);
    if (!entity) return;
    if (nodeId) return goToPlace(entity, nodeId);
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
    showOnBoard(nodes);
    openInspector(rightSide, path);
}

function section(title, meaning, className, list, sides) {
    if (!list.length) return [];
    const el = keyed(title, element("section", "", className));
    const items = list.map((issue) => {
        const item = element("div");
        item.append(button(issue.text, "Go there", () => goTo(issue, sides)));
        return keyed([issue.entityId, issue.nodeId, ...issue.path].join(" "), item);
    });
    el.append(element("h2", title), element("p", meaning), ...items);
    return [el];
}

export function renderProblems(sides) {
    markNodes();
    const issues = allIssues();
    const [problems, unfinished] = [true, false].map((isProblem) => issues.filter((issue) => issue.isProblem === isProblem));

    redraw(byId("problemsList"), "", () => (issues.length ? [
        ...section("Problems", "These do not fit together.", "is-problem", problems, sides),
        ...section("To finish", "These are not there yet.", "", unfinished, sides),
    ] : [element("p", "Nothing to fix. Everything that the editor can check is fine.")]));

    const badge = byId("problemsBadge");
    badge.textContent = issues.length || "✓";
    badge.title = `${problems.length} wrong, ${unfinished.length} to finish`;
    badge.classList.toggle("is-problem", problems.length > 0);
    badge.classList.toggle("is-unfinished", !problems.length && unfinished.length > 0);
}
