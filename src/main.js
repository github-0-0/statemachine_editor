import { TRIGGER_TEMPLATES } from "./core/registry.js";
import { addNamed, freeTriggerName, presetFields } from "./core/new-items.js";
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
import { copySelectedTriggers, selectAdded, selection } from "./graph/selection.js";
import { openAddMenu } from "./graph/add-menu.js";
import { cancelConnecting, chooseNextBelow, waitingNode } from "./graph/connect.js";
import { findIssues } from "./views/issues.js";
import { closeProblems, goToSettings, renderProblems, setupProblems } from "./views/problems-view.js";
import { refreshDirty, saveProject, setupSavesView } from "./views/saves-view.js";
import { Node } from "./graph/node.js";
import { NotBlock } from "./graph/not-block.js";
import { organizeBoard } from "./graph/organize.js";
import { clientToBoard, fitToScreen, frameIfWaiting, viewport } from "./graph/viewport.js";
import { clearError, closeError, hideBanner, showBanner } from "./ui/banner.js";
import { addOnEnter, emptyField, ignoreHeldKeys } from "./ui/controls.js";
import { isModalOpen } from "./ui/modal.js";
import { afterPress } from "./ui/press.js";
import { setupAppearanceToggles, setupSidebar, setupViewTabs } from "./ui/shell.js";

setupAppearanceToggles();
// Nodes have no size while the board is hidden, so projects loaded or undone from
// another tab are measured when it is shown.
setupViewTabs((view) => {
    if (view !== "fsm") closeProblems();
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

function addNode(type, inputId, detailInputs = {}, fields = {}, fallbackName = "") {
    const input = document.getElementById(inputId);
    const detailFields = Object.entries(detailInputs).map(([key, id]) => [key, document.getElementById(id)]);
    const details = Object.fromEntries(detailFields.map(([key, field]) => [key, field.value.trim()]));
    const { entity, reason } = addNamed(type, input.value.trim() || fallbackName, { ...fields, ...details });
    if (reason) return showBanner(reason);
    selectAdded(new Node(entity));
    for (const field of [input, ...detailFields.map(([, el]) => el)]) emptyField(field);
    clearError();
}
document.getElementById("addStateBtn").addEventListener("click", () => addNode("state", "stateName"));
document.getElementById("addCustomTriggerBtn").addEventListener("click", () => addNode("trigger", "customTriggerName", { symbol: "customTriggerSymbol", description: "customTriggerDesc" }, { source: "custom" }));
const templateSelect = document.getElementById("triggerTemplateSelect");
templateSelect.append(...Object.entries(TRIGGER_TEMPLATES).map(([key, t]) => new Option(t.label, key)));
document.getElementById("spawnTriggerTemplateBtn").addEventListener("click", () => {
    const templateId = templateSelect.value;
    addNode("trigger", "triggerTemplateName", {}, presetFields(templateId), freeTriggerName(TRIGGER_TEMPLATES[templateId].label));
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
    findIssues();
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

// Adds what comes after the waiting or selected node, or a state if there is none.
function addNext() {
    const [only] = selection;
    const from = waitingNode() ?? (selection.size === 1 && only instanceof Node ? only : null);
    if (from) return chooseNextBelow(from);
    const { left, top, width, height } = viewport.getBoundingClientRect();
    const middle = [left + width / 2, top + height / 2];
    openAddMenu({ point: clientToBoard(...middle), corner: middle });
}

const boardKeys = { h: toggleSides, f: fitToScreen, o: organizeBoard, n: addNext };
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
