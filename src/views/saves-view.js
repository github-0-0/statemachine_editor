import { startInlineRename } from "../ui/inline-rename.js";
import { readSetting, writeSetting } from "../core/storage.js";
import { serializeGraph, restoreGraph } from "../core/project.js";
import { parseProject, readJson } from "../core/validate.js";
import { convertVersion1, isVersion1 } from "../core/convert-v1.js";
import { showBanner } from "../ui/banner.js";
import { confirmAction } from "../ui/modal.js";

// A new key, so projects saved by the old editor are left untouched. Those are only ever read.
const OLD_STORAGE_KEYS = ["monophonic_projects", "staticvoid_projects"];
const STORAGE_KEY = "monophonic_graph_projects";
const byId = (id) => document.getElementById(id);
const projectName = () => byId("projectName").value.trim() || "Untitled Project";

function storedProjects() {
    try {
        const projects = JSON.parse(readSetting(STORAGE_KEY)) ?? {};
        return Object.fromEntries(Object.entries(projects).map(([name, entry]) =>
            [name, typeof entry === "string" ? { json: entry, savedAt: null } : entry]));
    } catch {
        return {};
    }
}

const snapshot = () => JSON.stringify([projectName(), serializeGraph()]);
const isDirty = () => snapshot() !== saved;
let saved = null; // the last stored snapshot, or null if this project is not stored
let activeName = null; // the stored project being edited

export function refreshDirty() {
    byId("projectDirtyBadge").classList.toggle("visible", isDirty());
}

function markSaved() {
    saved = snapshot();
    refreshDirty();
}

// The project is no longer in browser storage.
function markUnstored() {
    activeName = saved = null;
    refreshDirty();
}

// Returns the project in the current format, or throws. Notes are null unless it was converted.
function open(json) {
    const raw = readJson(json);
    const { project, notes } = isVersion1(raw) ? convertVersion1(raw) : { project: null, notes: null };
    const current = project ? JSON.stringify(project) : json;
    parseProject(current);
    return { current, notes };
}

function showNotes(name, notes) {
    byId("conversionNotes").hidden = !notes;
    if (!notes) return;
    byId("conversionTitle").textContent = `Converted "${name}" from the old editor. Check these, then save:`;
    byId("conversionList").replaceChildren(...notes.map((note) => {
        const item = document.createElement("li");
        item.textContent = note;
        return item;
    }));
}

async function load(name, json, history) {
    let opened;
    try {
        opened = open(json);
    } catch (error) {
        return showBanner(`That project could not be read. ${error.message}`);
    }
    if (isDirty() && !(await confirmAction(
        `"${projectName()}" has changes that are not saved in this browser. Discard them and load "${name}"?`))) return;
    restoreGraph(opened.current);
    showNotes(name, opened.notes);
    byId("projectName").value = name;
    history.reset();
    if (storedProjects()[name]?.json === json) {
        activeName = name;
        markSaved();
    } else {
        markUnstored();
    }
    showBanner(`Loaded "${name}".`, true);
}

function button(label, onClick) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.addEventListener("click", onClick);
    return el;
}

function writeProjects(projects) {
    if (writeSetting(STORAGE_KEY, JSON.stringify(projects))) return true;
    showBanner("The browser refused to save.");
    return false;
}

function describe({ json, savedAt }) {
    let items = [];
    try {
        items = JSON.parse(json).items ?? [];
    } catch {
        return "Unreadable";
    }
    const counts = ["state", "trigger", "subsystem", "sensor"].map((kind) =>
        `${items.filter((item) => item.kind === kind).length} ${kind}s`);
    return [savedAt ? new Date(savedAt).toLocaleString() : "Save date unknown", ...counts].join(" · ");
}

function renameProject(from, value, history) {
    const projects = storedProjects();
    if (projects[value]) return showBanner(`A project called "${value}" already exists.`);
    projects[value] = projects[from];
    delete projects[from];
    if (!writeProjects(projects)) return;
    if (activeName === from) {
        activeName = value;
        // Keep a new name that was typed but not saved yet.
        if (projectName() === from) byId("projectName").value = value;
        saved = JSON.stringify([value, JSON.parse(saved)[1]]);
        refreshDirty();
    }
    renderProjects(history);
}

function duplicateProject(name, history) {
    const projects = storedProjects();
    let copy = `${name} copy`;
    for (let n = 2; projects[copy]; n++) copy = `${name} copy ${n}`;
    projects[copy] = { ...projects[name], savedAt: Date.now() };
    if (writeProjects(projects)) renderProjects(history);
}

async function deleteProject(name, history) {
    if (!(await confirmAction(`Delete "${name}" from this browser?`))) return;
    const projects = storedProjects();
    delete projects[name];
    if (!writeProjects(projects)) return;
    if (activeName === name) markUnstored();
    renderProjects(history);
}

function renderProjects(history) {
    const cards = Object.entries(storedProjects()).map(([name, entry]) => {
        const card = document.createElement("div");
        card.className = "save-project-card";
        const title = document.createElement("strong");
        title.textContent = name;
        const details = document.createElement("small");
        details.textContent = describe(entry);
        card.append(title, details,
            button("Load", () => load(name, entry.json, history)),
            button("Rename", () => startInlineRename(title, name, (value) => renameProject(name, value, history))),
            button("Duplicate", () => duplicateProject(name, history)),
            button("Delete", () => deleteProject(name, history)));
        return card;
    });
    byId("savedProjectsGrid").replaceChildren(...cards);
}

function renderOldProjects(history) {
    const cards = OLD_STORAGE_KEYS.flatMap((key) => {
        let projects = {};
        try {
            projects = JSON.parse(readSetting(key)) ?? {};
        } catch {
            // Unreadable storage is treated as empty and left alone.
        }
        return Object.entries(projects).map(([name, project]) => {
            const card = document.createElement("div");
            card.className = "save-project-card";
            const title = document.createElement("strong");
            title.textContent = name;
            const details = document.createElement("small");
            details.textContent = project?.savedAt ? new Date(project.savedAt).toLocaleString() : "Save date unknown";
            card.append(title, details, button("Open a converted copy", () => load(name, JSON.stringify(project), history)));
            return card;
        });
    });
    byId("oldProjects").hidden = !cards.length;
    byId("oldProjectsGrid").replaceChildren(...cards);
}

export function setupSavesView(history) {
    byId("saveProjectBtn").addEventListener("click", async () => {
        const name = projectName();
        // Saving over a different project needs a yes.
        if (storedProjects()[name] && name !== activeName &&
            !(await confirmAction(`Replace the saved project "${name}"?`))) return;
        const projects = { ...storedProjects(), [name]: { json: serializeGraph(), savedAt: Date.now() } };
        if (!writeProjects(projects)) return;
        activeName = name;
        markSaved();
        renderProjects(history);
        showBanner("Project saved.", true);
    });

    byId("exportFileBtn").addEventListener("click", () => {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([serializeGraph()], { type: "application/json" }));
        link.download = `${projectName()}.mono.json`;
        link.click();
        URL.revokeObjectURL(link.href);
    });

    const fileInput = byId("projectImportFile");
    byId("importFileBtn").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
        const [file] = fileInput.files;
        if (file) load(file.name.replace(/(\.mono)?\.json$/, ""), await file.text(), history);
        fileInput.value = "";
    });

    byId("projectName").addEventListener("input", refreshDirty);
    markSaved();
    renderProjects(history);
    renderOldProjects(history);
}
