import { renderAssignments } from "./views/assignments-view.js";
import { renderInspector } from "./views/inspector.js";
import { renderHardware, setupHardwareAdders } from "./views/hardware-view.js";
import { renderSubsystem, setupSubsystemAdder } from "./views/subsystems-view.js";
import { refreshPreview, renderPreviewTab, setupRobotModel } from "./views/preview-view.js";
import { onGraphChange } from "./core/changes.js";
import { createHistory } from "./core/history.js";
import * as store from "./core/store.js";
import { renderLists, setupStateAdder } from "./views/entity-lists.js";
import { EMPTY_PROJECT, serializeGraph, restoreGraph } from "./core/project.js";
import { renderMachineBars } from "./views/machine-bar.js";
import "./graph/draw-board.js";
import "./graph/marquee.js";
import { selection } from "./graph/selection.js";
import { openAddMenu } from "./graph/add-menu.js";
import { setupBoardMenu } from "./graph/board-menu.js";
import { isNode } from "./graph/board.js";
import { chooseNextBelow } from "./graph/connect.js";
import { copySelectedTriggers, removeFromBoard } from "./graph/edit-board.js";
import { cancelConnecting, waitingNode } from "./graph/waiting.js";
import { findIssues } from "./views/issues.js";
import { goToSettings, openInspector } from "./views/go-to.js";
import { renderProblems } from "./views/problems-view.js";
import { refreshDirty, saveProject, setupSavesView } from "./views/saves-view.js";
import { Node } from "./graph/node.js";
import { organizeBoard } from "./graph/organize.js";
import { clientToBoard, fitToScreen, frameIfWaiting, viewport } from "./graph/viewport.js";
import { closeError, hideBanner } from "./ui/banner.js";
import { isModalOpen } from "./ui/modal.js";
import { afterPress } from "./ui/press.js";
import { openLinkedTab, setupAppearanceToggles, setupSidebar, setupViewTabs } from "./ui/shell.js";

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
function renderDetails() {
    renderInspector();
    renderHardware();
    renderSubsystem();
    renderPreviewTab();
    refreshPreview();
}
function redrawViews() {
    Node.refreshChangedLabels();
    findIssues();
    drawMachineBars();
    renderLists();
    renderDetails();
    renderAssignments();
    renderProblems({ leftSide, rightSide });
    Node.nameNodes();
}
onGraphChange(() => {
    history.commit();
    afterPress(redrawViews);
});
renderDetails();
drawMachineBars();
setupHardwareAdders();
setupSubsystemAdder();
setupStateAdder();
setupBoardMenu(() => openInspector(rightSide));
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
openLinkedTab();
window.addEventListener("hashchange", openLinkedTab);

// Adds what comes after the waiting or selected node, or a state if there is none.
function addNext() {
    const [only] = selection;
    const from = waitingNode() ?? (selection.size === 1 && isNode(only) ? only : null);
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
        removeFromBoard([...selection]);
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
