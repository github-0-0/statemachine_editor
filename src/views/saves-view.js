import { readSetting, writeSetting } from "../core/storage.js";
import { serializeGraph, restoreGraph } from "../core/project.js";
import { showBanner } from "../ui/banner.js";
import { confirmAction } from "../ui/modal.js";

// A new key, so projects saved by the old t.js are left untouched.
const STORAGE_KEY = "monophonic_graph_projects";
const byId = (id) => document.getElementById(id);
const projectName = () => byId("projectName").value.trim() || "Untitled Project";

function storedProjects() {
    try {
        return JSON.parse(readSetting(STORAGE_KEY)) ?? {};
    } catch {
        return {};
    }
}

const snapshot = () => JSON.stringify([projectName(), serializeGraph()]);
let saved = null;

export function refreshDirty() {
    byId("projectDirtyBadge").classList.toggle("visible", saved !== null && snapshot() !== saved);
}

function markSaved() {
    saved = snapshot();
    refreshDirty();
}

function load(name, json, history) {
    try {
        restoreGraph(json);
    } catch {
        return showBanner("That project could not be read.");
    }
    byId("projectName").value = name;
    history.reset();
    markSaved();
    showBanner(`Loaded "${name}".`, true);
}

function button(label, onClick) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.addEventListener("click", onClick);
    return el;
}

function renderProjects(history) {
    const cards = Object.entries(storedProjects()).map(([name, json]) => {
        const card = document.createElement("div");
        card.className = "save-project-card";
        const title = document.createElement("strong");
        title.textContent = name;
        card.append(title, button("Load", () => load(name, json, history)), button("Delete", async () => {
            if (!(await confirmAction(`Delete "${name}" from this browser?`))) return;
            const projects = storedProjects();
            delete projects[name];
            writeSetting(STORAGE_KEY, JSON.stringify(projects));
            renderProjects(history);
        }));
        return card;
    });
    byId("savedProjectsGrid").replaceChildren(...cards);
}

export function setupSavesView(history) {
    byId("saveProjectBtn").addEventListener("click", () => {
        const projects = { ...storedProjects(), [projectName()]: serializeGraph() };
        if (!writeSetting(STORAGE_KEY, JSON.stringify(projects))) return showBanner("The browser refused to save.");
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
}
