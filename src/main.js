import { TRIGGER_TEMPLATES, defaultParams } from "./core/registry.js";
import { renderDetails } from "./views/inspector.js";
import { refreshPreview, renderPreviewTab, setupRobotModel } from "./views/preview-view.js";
import { onGraphChange } from "./core/changes.js";
import { createHistory } from "./core/history.js";
import * as store from "./core/store.js";
import { renderLists, setupHardwareAdders } from "./views/entity-lists.js";
import { serializeGraph, restoreGraph } from "./core/project.js";
import { graphObjects } from "./graph/board.js";
import { selection } from "./graph/selection.js";
import { setupSavesView, refreshDirty } from "./views/saves-view.js";
import { Node } from "./graph/node.js";
import { NotBlock } from "./graph/not-block.js";
import { showBanner } from "./ui/banner.js";
import { hideBanner } from "./ui/banner.js";
import { setupAppearanceToggles, setupSidebar, setupViewTabs } from "./ui/shell.js";

setupAppearanceToggles();
// Nodes have no size while the board is hidden, so projects loaded or undone from
// another tab are measured when it is shown.
setupViewTabs((view) => {
    if (view === "fsm") {
        for (const object of graphObjects.values()) if (object instanceof Node) object.refreshLabel();
    }
    if (view === "preview3d") renderPreviewTab(); // the selected state may have changed
    refreshPreview();
});
setupSidebar({
    sideId: "leftSide", toggleId: "toggleLeftSide", expandId: "expandLeftTab",
    storageKey: "monophonic_left_collapsed", openSymbol: "«", closedSymbol: "»",
});
setupSidebar({
    sideId: "rightSide", toggleId: "toggleRightSide", expandId: "expandRightTab",
    storageKey: "monophonic_right_collapsed", openSymbol: "»", closedSymbol: "«",
});
document.getElementById("closeBannerBtn").addEventListener("click", hideBanner);

function addNode(type, inputId, detailInputs = {}, fields = {}) {
    const input = document.getElementById(inputId);
    const name = input.value.trim().toUpperCase();
    if (!name) return showBanner("Enter a name first.");
    if (store.isNameTaken(type, name)) return showBanner(`"${name}" already exists.`);
    const details = { ...fields };
    for (const [key, id] of Object.entries(detailInputs)) {
        const field = document.getElementById(id);
        details[key] = field.value.trim();
        field.value = "";
    }
    new Node(store.add(type, { ...details, name }));
    input.value = "";
}
document.getElementById("addStateBtn").addEventListener("click", () => addNode("state", "stateName"));
document.getElementById("addCustomTriggerBtn").addEventListener("click", () => addNode("trigger", "customTriggerName", { symbol: "customTriggerSymbol", description: "customTriggerDesc" }, { source: "custom" }));
const templateSelect = document.getElementById("triggerTemplateSelect");
templateSelect.append(...Object.entries(TRIGGER_TEMPLATES).map(([key, t]) => new Option(t.label, key)));
document.getElementById("spawnTriggerTemplateBtn").addEventListener("click", () => {
    const input = document.getElementById("triggerTemplateName");
    const template = TRIGGER_TEMPLATES[templateSelect.value];
    const name = input.value.trim().toUpperCase() || template.label.toUpperCase();
    if (store.isNameTaken("trigger", name)) return showBanner(`"${name}" already exists.`);
    new Node(store.add("trigger", {
        name, source: "template", templateId: templateSelect.value, params: defaultParams(template),
    }));
    input.value = "";
});
document.getElementById("spawnNotBtn").addEventListener("click", () => NotBlock.spawn());

const undoBtn = document.getElementById("undoBtn");
const redoBtn = document.getElementById("redoBtn");
const history = createHistory({
    serialize: serializeGraph,
    restore: restoreGraph,
    onChange({ canUndo, canRedo }) {
        undoBtn.disabled = !canUndo;
        redoBtn.disabled = !canRedo;
        refreshDirty();
    },
});
onGraphChange(() => {
    history.commit();
    renderLists();
    renderDetails();
});
renderDetails();
setupHardwareAdders();
undoBtn.addEventListener("click", history.undo);
redoBtn.addEventListener("click", history.redo);
setupSavesView(history);
setupRobotModel();

document.addEventListener("keydown", (event) => {
    if (event.target.matches("input, select, textarea")) return;
    const key = event.key.toLowerCase();
    const command = event.ctrlKey || event.metaKey;
    if (key === "f2" && selection.size === 1) {
        [...selection][0].rename?.();
    } else if (key === "delete" || key === "backspace") {
        for (const object of [...selection]) object.remove();
    } else if (command && (key === "y" || (key === "z" && event.shiftKey))) {
        history.redo();
    } else if (command && key === "z") {
        history.undo();
    } else {
        return;
    }
    event.preventDefault();
});
