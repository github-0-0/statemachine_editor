import { renderAssignments } from "./views/assignments-view.ts";
import { renderInspector } from "./views/inspector.ts";
import { renderSimulation, setupSimulation } from "./views/field-simulation-view.ts";
import { renderHardware, setupHardwareAdders } from "./views/hardware-view.ts";
import { renderSubsystem, setupSubsystemAdder } from "./views/subsystems-view.ts";
import { refreshPreview, renderPreviewTab, setupRobotModel } from "./views/preview-view.ts";
import { onGraphChange } from "./core/changes.ts";
import { createHistory } from "./core/history.ts";
import { byId } from "./ui/by-id.ts";
import { renderLists } from "./views/entity-lists.ts";
import { loadPathSubstates } from "./core/path-substates.ts";
import { restorePaths, serializePaths } from "./core/robot-paths.ts";
import { EMPTY_PROJECT, serializeGraph, restoreGraph } from "./core/project.ts";
import { renderMachineBars } from "./views/machine-bar.ts";
import "./graph/draw-board.ts";
import "./graph/marquee.ts";
import { selection } from "./graph/selection.ts";
import { openAddMenu } from "./graph/add-menu.ts";
import { setupBoardMenu } from "./graph/board-menu.ts";
import { isNode } from "./graph/board.ts";
import { chooseNextBelow } from "./graph/connect.ts";
import { copySelectedTriggers, removeFromBoard } from "./graph/edit-board.ts";
import { cancelConnecting, waitingNode } from "./graph/waiting.ts";
import { findIssues } from "./views/issues.ts";
import { goToSettings, openInspector } from "./views/go-to.ts";
import { renderJava, setupJavaExport } from "./views/java-view.ts";
import { renderPaths, setupPaths } from "./views/paths-view.ts";
import { renderProblems } from "./views/problems-view.ts";
import { saveToFolder, setupRobotProject } from "./views/robot-project-view.ts";
import { refreshDirty, saveProject, setupSavesView } from "./views/saves-view.ts";
import { Node } from "./graph/node.ts";
import { organizeBoard } from "./graph/organize.ts";
import { clientToBoard, fitToScreen, frameIfWaiting, viewport } from "./graph/viewport.ts";
import { releaseActions } from "./simulation/session.ts";
import { closeError, hideBanner } from "./ui/banner.ts";
import { isModalOpen } from "./ui/modal.ts";
import { afterPress } from "./ui/press.ts";
import { openLinkedTab, setupAppearanceToggles, setupSidebar, setupViewTabs } from "./ui/shell.ts";

setupAppearanceToggles();
// Nodes have no size while the board is hidden, so projects loaded or undone from
// another tab are measured when it is shown.
setupViewTabs((view) => {
    if (view === "fsm") {
        Node.refreshLabels();
        frameIfWaiting();
    } else cancelConnecting();
    if (view === "assign") renderAssignments();
    if (view === "paths") renderPaths();
    if (view === "preview3d") renderPreviewTab(); // the selected state may have changed
    if (view === "simulation") renderSimulation();
    else releaseActions(); // or the robot would drive on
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
byId("closeBannerBtn").addEventListener("click", hideBanner);

const undoBtn = byId<HTMLButtonElement>("undoBtn");
const redoBtn = byId<HTMLButtonElement>("redoBtn");
restoreGraph(EMPTY_PROJECT);
// A step is the project and the paths of the robot project. Neither has a line break in it.
const history = createHistory({
    serialize: () => `${serializeGraph()}\n${serializePaths()}`,
    restore(step) {
        const [graph, paths] = step.split("\n");
        if (graph !== serializeGraph()) restoreGraph(graph, { exact: true });
        if (paths !== serializePaths()) restorePaths(paths);
    },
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
    renderPaths();
    renderAssignments();
    renderPreviewTab();
    renderSimulation();
    refreshPreview();
}
function redrawViews() {
    Node.refreshChangedLabels();
    findIssues();
    drawMachineBars();
    renderLists();
    renderDetails();
    renderProblems({ leftSide, rightSide });
    renderJava();
    Node.nameNodes();
}
onGraphChange(() => {
    history.commit();
    if (loadPathSubstates()) history.amend(); // undo is for what the user did
    afterPress(redrawViews);
});
renderDetails();
drawMachineBars();
setupHardwareAdders();
setupSubsystemAdder();
setupPaths();
setupBoardMenu(() => openInspector(rightSide));
const isDragging = () => document.querySelector(".is-dragging") !== null; // also while drawing a selection box
// During a drag, undo would drop the drag and also revert the edit before it.
const unlessDragging = (step: () => void) => () => {
    if (!isDragging()) step();
};
const undo = unlessDragging(history.undo);
const redo = unlessDragging(history.redo);
const copyTriggers = unlessDragging(copySelectedTriggers);
undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);
setupSavesView(history, (name, json) => saveToFolder(name, json, history));
setupJavaExport({ leftSide, rightSide });
setupRobotProject(history);
setupRobotModel();
setupSimulation();
openLinkedTab();
window.addEventListener("hashchange", openLinkedTab);
byId("loadingScreen").remove(); // the project and its tab are drawn

// Adds what comes after the waiting or selected node, or a state if there is none.
function addNext() {
    const [only] = selection;
    const from = waitingNode() ?? (selection.size === 1 && isNode(only) ? only : null);
    if (from) return chooseNextBelow(from);
    const { left, top, width, height } = viewport.getBoundingClientRect();
    const middle = [left + width / 2, top + height / 2] as const;
    openAddMenu({ point: clientToBoard(...middle), corner: middle });
}

const boardKeys: Readonly<Record<string, () => void>> = { h: toggleSides, f: fitToScreen, o: organizeBoard, n: addNext };
byId("organizeBtn").addEventListener("click", organizeBoard);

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
    const target = event.target as HTMLInputElement;
    const isSaved = target.isTyping === false && !target.closest(".inline-rename-row");
    if (target.matches("input, select, textarea") && !(isSaved && command && ["z", "y"].includes(key))) return;
    const isCopy = command && key === "d" && !event.shiftKey;
    const runBoardKey = !command && !event.shiftKey && !event.altKey && boardKeys[key];
    // The board's own shortcuts must not change it while it is hidden.
    if ((isCopy || runBoardKey || ["f2", "delete", "backspace"].includes(key)) && !byId("fsmView").classList.contains("active")) return;
    if (key === "f2" && selection.size === 1) {
        const [only] = selection;
        if (isNode(only)) only.rename();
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
