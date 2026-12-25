import { TRIGGER_TEMPLATES, defaultParams } from "./core/registry.js";
import { renderAssignments } from "./views/assignments-view.js";
import { renderDetails } from "./views/inspector.js";
import { refreshPreview, renderPreviewTab, setupRobotModel } from "./views/preview-view.js";
import { onGraphChange } from "./core/changes.js";
import { createHistory } from "./core/history.js";
import * as store from "./core/store.js";
import { renderLists, setupHardwareAdders } from "./views/entity-lists.js";
import { EMPTY_PROJECT, serializeGraph, restoreGraph } from "./core/project.js";
import { openMachine } from "./core/machines.js";
import { renderMachineBars } from "./views/machine-bar.js";
import { copySelectedTriggers, selection } from "./graph/selection.js";
import { cancelConnecting } from "./graph/connect.js";
import { goToSettings, renderProblems, setupProblems } from "./views/problems-view.js";
import { refreshDirty, saveProject, setupSavesView } from "./views/saves-view.js";
import { Node } from "./graph/node.js";
import { NotBlock } from "./graph/not-block.js";
import { organizeBoard } from "./graph/organize.js";
import { fitToScreen, frameIfWaiting } from "./graph/viewport.js";
import { clearError, closeError, hideBanner, showBanner } from "./ui/banner.js";
import { addOnEnter, emptyField, ignoreHeldKeys } from "./ui/controls.js";
import { isModalOpen } from "./ui/modal.js";
import { afterPress } from "./ui/press.js";
import { setupAppearanceToggles, setupSidebar, setupViewTabs } from "./ui/shell.js";

setupAppearanceToggles();
// Nodes have no size while the board is hidden, so projects loaded or undone from
// another tab are measured when it is shown.
setupViewTabs((view) => {
    if (view === "fsm") {
        Node.refreshLabels();
        frameIfWaiting();
    } else cancelConnecting();
    if (view === "assign") renderAssignments();
    if (view === "preview3d") renderPreviewTab(); // the selected state may have changed
    refreshPreview();
});
const leftSide = setupSidebar({
    sideId: "leftSide", toggleId: "toggleLeftSide", expandId: "expandLeftTab",
    storageKey: "monophonic_left_collapsed", openSymbol: "«", closedSymbol: "»",
});
const rightSide = setupSidebar({
    sideId: "rightSide", toggleId: "toggleRightSide", expandId: "expandRightTab",
    storageKey: "monophonic_right_collapsed", openSymbol: "»", closedSymbol: "«",
});
function toggleSides() {
    const isOneOpen = !leftSide.isCollapsed() || !rightSide.isCollapsed();
    leftSide.set(isOneOpen);
    rightSide.set(isOneOpen);
}
document.getElementById("closeBannerBtn").addEventListener("click", hideBanner);

function addNode(type, inputId, detailInputs = {}, fields = {}) {
    const input = document.getElementById(inputId);
    const name = input.value.trim().toUpperCase();
    if (!name) return showBanner("Enter a name first.");
    const machineId = openMachine().id;
    if (store.isNameTaken({ kind: type, name, machineId })) return showBanner(`"${name}" already exists.`);
    const details = { ...fields };
    for (const [key, id] of Object.entries(detailInputs)) {
        const field = document.getElementById(id);
        details[key] = field.value.trim();
        emptyField(field);
    }
    new Node(store.add(type, { ...details, name, machineId }));
    emptyField(input);
    clearError();
}
document.getElementById("addStateBtn").addEventListener("click", () => addNode("state", "stateName"));
document.getElementById("addCustomTriggerBtn").addEventListener("click", () => addNode("trigger", "customTriggerName", { symbol: "customTriggerSymbol", description: "customTriggerDesc" }, { source: "custom" }));
const templateSelect = document.getElementById("triggerTemplateSelect");
templateSelect.append(...Object.entries(TRIGGER_TEMPLATES).map(([key, t]) => new Option(t.label, key)));
document.getElementById("spawnTriggerTemplateBtn").addEventListener("click", () => {
    const input = document.getElementById("triggerTemplateName");
    const template = TRIGGER_TEMPLATES[templateSelect.value];
    const machineId = openMachine().id;
    const name = input.value.trim().toUpperCase() || store.nameOrNext(template.label.toUpperCase(), store.list("trigger").filter((t) => t.machineId === machineId).map((t) => t.name));
    if (store.isNameTaken({ kind: "trigger", name, machineId })) return showBanner(`"${name}" already exists.`);
    new Node(store.add("trigger", {
        name, machineId, source: "template", templateId: templateSelect.value, params: defaultParams(template),
    }));
    emptyField(input);
    clearError();
});
const enterAdds = (...ids) => addOnEnter(...ids.map((id) => document.getElementById(id)));
enterAdds("addStateBtn", "stateName");
enterAdds("spawnTriggerTemplateBtn", "triggerTemplateName");
enterAdds("addCustomTriggerBtn", "customTriggerName", "customTriggerSymbol", "customTriggerDesc");
document.getElementById("spawnNotBtn").addEventListener("click", () => {
    NotBlock.spawn();
    clearError();
});
ignoreHeldKeys(document.getElementById("spawnNotBtn"));

const undoBtn = document.getElementById("undoBtn");
const redoBtn = document.getElementById("redoBtn");
restoreGraph(EMPTY_PROJECT);
const history = createHistory({
    serialize: serializeGraph,
    restore: (json) => restoreGraph(json, { exact: true }),
    onChange({ canUndo, canRedo }) {
        undoBtn.disabled = !canUndo;
        redoBtn.disabled = !canRedo;
        refreshDirty();
    },
});
const drawMachineBars = () => renderMachineBars((machineId) => goToSettings(machineId, rightSide));
function redrawViews() {
    drawMachineBars();
    renderLists();
    renderDetails();
    renderAssignments();
    renderProblems({ leftSide, rightSide });
    Node.nameHandles();
}
onGraphChange((options) => {
    history.commit(options);
    afterPress(redrawViews);
});
renderDetails();
drawMachineBars();
setupHardwareAdders();
setupProblems();
const isDragging = () => document.querySelector(".is-dragging") !== null; // also while drawing a selection box
// During a drag, undo would drop the drag and also revert the edit before it.
const unlessDragging = (step) => () => {
    if (!isDragging()) step();
};
const undo = unlessDragging(history.undo);
const redo = unlessDragging(history.redo);
const copyTriggers = unlessDragging(copySelectedTriggers);
undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);
setupSavesView(history);
setupRobotModel();

const boardKeys = { h: toggleSides, f: fitToScreen, o: organizeBoard };
document.getElementById("organizeBtn").addEventListener("click", organizeBoard);

document.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    const command = event.ctrlKey || event.metaKey;
    if (command && key === "s" && !event.shiftKey && !event.altKey) {
        event.preventDefault(); // always, or the browser offers to save the page
        if (!event.repeat && !isModalOpen() && !isDragging()) saveProject(history);
        return;
    }
    if (isModalOpen()) return;
    // Not an Escape that did something else, such as deselecting.
    if (key === "escape" && !event.defaultPrevented) return closeError();
    // Keys pressed in a field are for its text. Undo and redo are for the project once that text is saved.
    const isSaved = event.target.isTyping === false && !event.target.closest(".inline-rename-row");
    if (event.target.matches("input, select, textarea") && !(isSaved && command && ["z", "y"].includes(key))) return;
    const isCopy = command && key === "d" && !event.shiftKey;
    const runBoardKey = !command && !event.shiftKey && !event.altKey && boardKeys[key];
    // The board's own shortcuts must not change it while it is hidden.
    if ((isCopy || runBoardKey || ["f2", "delete", "backspace"].includes(key)) && !document.getElementById("fsmView").classList.contains("active")) return;
    if (key === "f2" && selection.size === 1) {
        [...selection][0].rename?.();
    } else if (key === "delete" || key === "backspace") {
        for (const object of [...selection]) object.remove();
    } else if (isCopy) {
        if (!event.repeat) copyTriggers();
    } else if (runBoardKey) {
        if (!event.repeat && !isDragging()) runBoardKey();
    } else if (command && (key === "y" || (key === "z" && event.shiftKey))) {
        redo();
    } else if (command && key === "z") {
        undo();
    } else {
        return;
    }
    event.preventDefault();
});
