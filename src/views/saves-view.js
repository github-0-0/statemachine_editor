import { deselectAll } from "../graph/selection.js";
import { startInlineRename } from "../ui/inline-rename.js";
import { NO_BACKUP, STORAGE_FULL, STORAGE_KEY, isUnreadable, readProjects, textOf, writeProjects } from "../core/saved-projects.js";
import { KINDS } from "../core/store.js";
import { serializeGraph, restoreGraph } from "../core/project.js";
import { parseProject } from "../core/validate.js";
import { element, named } from "../ui/controls.js";
import { afterPress } from "../ui/press.js";
import { commitFocusedField, keyed, on, redraw } from "../ui/redraw.js";
import { clearError, showBanner } from "../ui/banner.js";
import { confirmAction } from "../ui/modal.js";

const byId = (id) => document.getElementById(id);
const UNTITLED = "Untitled Project";
const projectName = () => byId("projectName").value.trim() || UNTITLED;

// What this tab last stored or loaded: { name, graph, text }. `text` is the project as it is in browser storage,
// or null for a new project. `saved` itself is null if this project is not stored.
let saved = null;
let inFile = null; // the content of the last file that was exported or imported
let isListStale = false; // the list changed while a card was being renamed

const isActive = (name) => saved !== null && saved.text !== null && saved.name === name;
// Whether the stored copy was changed or deleted elsewhere. Reads storage each time, because the event about it can be late.
const isReplaced = () => saved.text !== null && textOf(readProjects().get(saved.name)) !== saved.text;
const isDirty = () => saved?.name !== projectName() || saved.graph !== serializeGraph() || isReplaced();

export function refreshDirty() {
    const dirty = isDirty();
    byId("projectDirtyBadge").classList.toggle("visible", dirty);
    document.title = `${dirty ? "* " : ""}${projectName()} - Monophonic FSM editor`;
}

// A project name from a file name or a rename.
function cleanName(text) {
    const name = text.trim().replace(/(\.mono)?\.json$/i, "").trim();
    return name.slice(0, 80).replace(/[\uD800-\uDBFF]$/, "").trim() || UNTITLED; // not half an emoji
}

async function load(name, text, history, isFile = false) {
    try {
        parseProject(text);
    } catch (error) {
        return showBanner(`That project could not be read. ${error.message}`);
    }
    commitFocusedField(document.body); // it belongs to the project being replaced
    if (isDirty() && !(await confirmAction(
        `"${projectName()}" has changes that are not saved in this browser. Discard them and load "${name}"?`))) return;
    deselectAll(); // the new project can use the same IDs
    restoreGraph(text);
    byId("projectName").value = name;
    history.reset();
    saved = textOf(readProjects().get(name)) === text ? { name, graph: serializeGraph(), text } : null;
    if (isFile) inFile = serializeGraph();
    refreshDirty();
    showBanner(`Loaded "${name}".`, true);
}

function store(projects) {
    const problem = writeProjects(projects);
    if (problem) showBanner(problem, false, [STORAGE_FULL, NO_BACKUP].includes(problem));
    return !problem;
}

function describe(entry) {
    try {
        const { items } = parseProject(textOf(entry));
        const counts = KINDS.map((kind) => [items.filter((item) => item.kind === kind).length, kind])
            .filter(([count, kind]) => count || !["decision", "request"].includes(kind))
            .map(([count, kind]) => `${count} ${kind}s`);
        return [entry.savedAt ? new Date(entry.savedAt).toLocaleString() : "Save date unknown", ...counts].join(" · ");
    } catch {
        return "Unreadable";
    }
}

// Reads the saves again, because another tab may have changed them. Says so if the project is gone.
function findProject(name, history) {
    const projects = readProjects();
    if (projects.has(name)) return projects;
    renderProjects(history);
    showBanner(`"${name}" is no longer saved in this browser.`);
    return null;
}

function loadProject(name, history) {
    const projects = findProject(name, history);
    if (projects) load(name, textOf(projects.get(name)), history);
}

function renameProject(from, value, history) {
    const projects = findProject(from, history);
    const name = cleanName(value);
    if (!projects || name === from) return;
    if (projects.has(name)) return showBanner(`A project called "${name}" already exists.`);
    projects.set(name, projects.get(from));
    projects.delete(from);
    if (!store(projects)) return;
    keyed(name, cardOf(from));
    if (isActive(from)) {
        // Keep a new name that was typed but not saved yet.
        if (projectName() === from) byId("projectName").value = name;
        saved.name = name;
    }
    renderProjects(history);
    clearError();
}

function duplicateProject(name, history) {
    const projects = findProject(name, history);
    if (!projects) return;
    let copy = `${name} copy`;
    for (let n = 2; projects.has(copy); n++) copy = `${name} copy ${n}`;
    const text = textOf(projects.get(name));
    projects.set(copy, text === null ? projects.get(name) : { json: text, savedAt: Date.now() });
    if (!store(projects)) return;
    renderProjects(history);
    clearError();
}

async function deleteProject(name, history) {
    let projects = findProject(name, history);
    let agreed; // the entry the user agreed to delete
    while (projects && JSON.stringify(projects.get(name)) !== agreed) {
        const entry = JSON.stringify(projects.get(name));
        if (!(await confirmAction(agreed === undefined
            ? `Delete "${name}" from this browser?`
            : `"${name}" was changed elsewhere, for example in another tab, while this question was open. Delete that copy?`))) return;
        agreed = entry;
        projects = findProject(name, history);
    }
    if (!projects) return;
    projects.delete(name);
    if (!store(projects)) return;
    if (isActive(name)) saved = null;
    renderProjects(history);
}

async function saveProject(history) {
    // Kept from before the question, so the badge is right if something changes meanwhile.
    const name = projectName();
    const graph = serializeGraph();
    const stored = () => readProjects().get(name);
    let agreed; // the entry the user agreed to replace
    for (let entry = stored(); entry !== undefined && JSON.stringify(entry) !== agreed; entry = stored()) {
        if (isActive(name) && textOf(entry) === saved.text) break; // replacing its own earlier copy
        if (!(await confirmAction(isActive(name)
            ? `"${name}" was changed elsewhere, for example in another tab, since you opened or saved it here. Replace that copy?`
            : `Replace the saved project "${name}"?`))) return;
        agreed = JSON.stringify(entry);
    }
    const wasUnreadable = isUnreadable();
    if (!store(readProjects().set(name, { json: graph, savedAt: Date.now() }))) return;
    saved = { name, graph, text: graph };
    renderProjects(history);
    showBanner(wasUnreadable ? "Project saved. A backup of the unreadable saves was kept." : "Project saved.", true);
}

function button(label, onClick) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    on(el, "click", onClick);
    return keyed(label, el);
}

const cardOf = (name) => [...byId("savedProjectsGrid").children].find((card) => card.dataset.key === name);

function projectCard(name, entry, history) {
    const card = element("div", "", "save-project-card");
    // A card can have a new name that is not drawn yet, so the buttons ask for it.
    const act = (action) => ({ currentTarget }) => action(currentTarget.parentElement.dataset.key, history);
    card.append(element("strong", name), element("small", describe(entry)),
        named(`Load ${name}`, button("Load", act(loadProject))),
        named(`Rename ${name}`, button("Rename", ({ currentTarget }) => {
            const { firstElementChild: title, dataset: { key: current } } = currentTarget.parentElement;
            startInlineRename(title, current, (value) => renameProject(current, value, history),
                () => { if (isListStale) renderProjects(history); });
        })),
        named(`Duplicate ${name}`, button("Duplicate", act(duplicateProject))),
        named(`Delete ${name}`, button("Delete", act(deleteProject))));
    return keyed(name, card);
}

// Shows what is in browser storage now: the cards and the badge.
function renderProjects(history) {
    const projects = readProjects();
    refreshDirty();
    const grid = byId("savedProjectsGrid");
    isListStale = grid.querySelector(".inline-rename-row") !== null; // redrawn when the rename ends
    if (isListStale) return;
    redraw(grid, "", () => {
        const cards = [...projects].map(([name, entry]) => projectCard(name, entry, history));
        if (!isUnreadable()) return cards;
        return [...cards, element("p", "The projects saved in this browser could not be read. Nothing was deleted, and a backup is kept when you save.", "inspector-hint")];
    });
}

export function setupSavesView(history) {
    byId("saveProjectBtn").addEventListener("click", () => saveProject(history));

    byId("exportFileBtn").addEventListener("click", () => {
        inFile = serializeGraph();
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([inFile], { type: "application/json" }));
        link.download = `${projectName()}.mono.json`;
        link.click();
        URL.revokeObjectURL(link.href);
    });

    const fileInput = byId("projectImportFile");
    byId("importFileBtn").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
        const [file] = fileInput.files;
        fileInput.value = ""; // so the same file can be chosen again
        if (!file) return;
        let text;
        try {
            text = await file.text();
        } catch (error) {
            return showBanner(`"${file.name}" could not be read. ${error.message}`);
        }
        load(cleanName(file.name), text, history, true);
    });

    byId("projectName").addEventListener("input", refreshDirty);
    saved = { name: projectName(), graph: serializeGraph(), text: null };
    renderProjects(history);
    if (isUnreadable()) showBanner("The projects saved in this browser could not be read. Nothing was deleted.");

    const redrawSaves = () => renderProjects(history);
    window.addEventListener("storage", ({ key }) => {
        if (key !== STORAGE_KEY && key !== null) return; // null means everything was cleared
        refreshDirty(); // at once; only the cards wait
        afterPress(redrawSaves);
    });
    window.addEventListener("beforeunload", (event) => {
        commitFocusedField(document.body); // text still being typed counts too
        if (isDirty() && serializeGraph() !== inFile) event.preventDefault(); // makes the browser ask
    });
}
