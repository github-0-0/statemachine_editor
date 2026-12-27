import { deselectAll } from "../graph/selection.ts";
import { frameBoard } from "../graph/viewport.ts";
import { startInlineRename } from "../ui/inline-rename.ts";
import type { History } from "../core/history.ts";
import {
    NO_BACKUP, STORAGE_FULL, STORAGE_KEY, isUnreadable, lastOpenName, readProjects, rememberOpenName, textOf, writeProjects,
    type SavedEntry, type SavedProjects,
} from "../core/saved-projects.ts";
import { KINDS, nameOrNext } from "../core/store.ts";
import { EMPTY_PROJECT, serializeGraph, restoreGraph } from "../core/project.ts";
import { parseProject } from "../core/validate.ts";
import { byId } from "../ui/by-id.ts";
import { addOnEnter, element, named } from "../ui/controls.ts";
import { afterPress } from "../ui/press.ts";
import { commitFocusedField, keyed, on, redraw, storeTyping, type HandlerOf } from "../ui/redraw.ts";
import { clearError, showBanner, showRefusal, newRefusal } from "../ui/banner.ts";
import { download } from "../ui/download.ts";
import { confirmAction } from "../ui/modal.ts";

const UNTITLED = "Untitled Project";
const BACKUP_KEPT = "A backup of the unreadable saves was kept.";
const nameField = () => byId<HTMLInputElement>("projectName");
const projectName = () => nameField().value.trim() || UNTITLED;

interface SavedState {
    name: string;
    readonly graph: string;
    readonly text: string | null; // the project as it is in browser storage, or null for a new project
}
// What saving in another place led to, for the message about it.
export interface SaveOutcome {
    readonly message: string;
    readonly isSuccess: boolean;
}
type SaveElsewhere = (name: string, json: string) => Promise<SaveOutcome | null>;
let saveElsewhere: SaveElsewhere = async () => null;

// What this tab last stored or loaded. Null if this project is not stored.
let saved: SavedState | null = null;
let inFile: string | null = null; // the content of the last file that was exported or imported
let isListStale = false; // the list changed while a card was being renamed

// Call this after each change of `saved`, so that a reload opens the same project again.
const rememberOpen = () => rememberOpenName(saved !== null && saved.text !== null ? saved.name : "");

const isActive = (name: string) => saved !== null && saved.text !== null && saved.name === name;
// Whether the stored copy was changed or deleted elsewhere. Reads storage each time, because the event about it can be late.
const isReplaced = ({ name, text }: SavedState) => text !== null && textOf(readProjects().get(name)) !== text;
const isDirty = () => saved?.name !== projectName() || saved.graph !== serializeGraph() || isReplaced(saved);

export function refreshDirty() {
    const dirty = isDirty();
    byId("projectDirtyBadge").classList.toggle("visible", dirty);
    document.title = `${dirty ? "* " : ""}${projectName()} - Monophonic FSM editor`;
}

// What every way of saving stores: the project, with the text that is still being typed. If that text was refused,
// `refusal` says why, for the message about saving.
export function finishedProject() {
    storeTyping(); // can also rename the project, so this comes first
    return { name: projectName(), graph: serializeGraph(), refusal: newRefusal() };
}

// A project name from a file name or a rename.
function cleanName(text: string) {
    const name = text.trim().replace(/(\.mono)?(\.json)?$/i, "").trim();
    return name.slice(0, 80).replace(/[\uD800-\uDBFF]$/, "").trim() || UNTITLED; // not half an emoji
}

// Asks before unsaved changes are lost. `action` says what would replace them.
async function canReplace(action: string) {
    commitFocusedField(document.body); // it belongs to the project being replaced
    return !isDirty() || confirmAction(`"${projectName()}" has changes that are not saved in this browser. Discard them and ${action}?`);
}

function openProject(name: string, text: string, history: History) {
    deselectAll(); // the new project can use the same IDs
    restoreGraph(text);
    frameBoard();
    nameField().value = name;
    history.reset();
}

async function newProject(history: History) {
    if (!(await canReplace("start a new project"))) return;
    openProject(nameOrNext(UNTITLED, [...readProjects().keys()]), EMPTY_PROJECT, history);
    saved = { name: projectName(), graph: serializeGraph(), text: null };
    rememberOpen();
    renderProjects(history);
    showBanner("Started a new project.", true);
}

// `text` was checked with parseProject().
function openChecked(name: string, text: string, history: History) {
    openProject(name, text, history);
    saved = textOf(readProjects().get(name)) === text ? { name, graph: serializeGraph(), text } : null;
    rememberOpen();
}

// Opens the project that was open before the page was reloaded or closed, if it is still saved.
function reopenLast(history: History) {
    const name = lastOpenName();
    const entry = readProjects().get(name);
    if (entry === undefined) return;
    try {
        const text = textOf(entry)!; // null is refused too, for a damaged entry
        parseProject(text);
        openChecked(name, text, history);
    } catch (error) {
        showBanner(`The last project, "${name}", could not be read. ${(error as Error).message}`);
    }
}

// Whether the project was opened. If its text is damaged, or the user keeps what is open, nothing changes.
async function openIfAgreed(name: string, text: string | null, history: History) {
    try {
        parseProject(text!); // null is refused too, for a damaged entry
    } catch (error) {
        showBanner(`That project could not be read. ${(error as Error).message}`);
        return false;
    }
    if (!(await canReplace(`load "${name}"`))) return false;
    openChecked(name, text!, history);
    return true;
}

async function load(name: string, text: string | null, history: History) {
    if (!(await openIfAgreed(name, text, history))) return;
    renderProjects(history);
    showBanner(`Loaded "${name}".`, true);
}

// Opens a project from the folder of the robot project, and keeps a copy in this browser, like a saved one. `known` is what
// the folder had before: a copy that is still the same can be replaced without a question. Returns whether it was opened.
export async function openFromFolder(name: string, text: string, known: string | undefined, folder: string, history: History) {
    try {
        parseProject(text);
    } catch (error) {
        showBanner(`That project could not be read. ${(error as Error).message}`);
        return false;
    }
    if (!(await canReplace(`load "${name}"`))) return false;
    const entry = readProjects().get(name);
    if (entry !== undefined && ![text, known].includes(textOf(entry) ?? undefined)
        && !(await confirmAction(`This browser has another version of "${name}". Replace it with the one from ${folder}?`))) return false;
    if (!store(readProjects().set(name, { json: text, savedAt: Date.now() }))) return false;
    openChecked(name, text, history);
    renderProjects(history);
    showBanner(`Loaded "${name}" from ${folder}.`, true);
    return true;
}

function store(projects: SavedProjects, refusal = "") {
    const problem = writeProjects(projects);
    if (problem) showBanner(`${problem} ${refusal}`.trim(), false, [STORAGE_FULL, NO_BACKUP].includes(problem));
    return !problem;
}

function describe(entry: SavedEntry) {
    try {
        const { items } = parseProject(textOf(entry)!);
        const { savedAt } = entry as { savedAt?: number };
        const counts = KINDS.map((kind) => [items.filter((item) => item.kind === kind).length, kind] as const)
            // Only what says something: no state machines if there is just one.
            .filter(([count, kind]) => kind !== "machine" || count > 1)
            .map(([count, kind]) => `${count} ${kind === "machine" ? "state machine" : kind}s`);
        return [savedAt ? new Date(savedAt).toLocaleString() : "Save date unknown", ...counts].join(" · ");
    } catch {
        return "Unreadable";
    }
}

// Reads the saves again, because another tab may have changed them. Says so if the project is gone.
function findProject(name: string, history: History) {
    const projects = readProjects();
    if (projects.has(name)) return projects;
    renderProjects(history);
    showBanner(`"${name}" is no longer saved in this browser.`);
    return null;
}

function loadProject(name: string, history: History) {
    const projects = findProject(name, history);
    if (projects) load(name, textOf(projects.get(name)), history);
}

function renameProject(from: string, value: string, history: History) {
    const projects = findProject(from, history);
    const name = cleanName(value);
    if (!projects || name === from) return;
    if (projects.has(name)) return showRefusal(`A project called "${name}" already exists.`);
    projects.set(name, projects.get(from));
    projects.delete(from);
    if (!store(projects)) return;
    keyed(name, cardOf(from)!);
    if (isActive(from)) {
        // Keep a new name that was typed but not saved yet.
        if (projectName() === from) nameField().value = name;
        saved!.name = name;
        rememberOpen();
    }
    renderProjects(history);
    clearError();
}

function duplicateProject(name: string, history: History) {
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

async function deleteProject(name: string, history: History) {
    let projects = findProject(name, history);
    let agreed: string | undefined; // the entry the user agreed to delete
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
    if (isActive(name)) {
        saved = null;
        rememberOpen();
    }
    renderProjects(history);
    clearError();
}

export async function saveProject(history: History) {
    // Kept from before the question, so the badge is right if something changes meanwhile.
    const { name, graph, refusal } = finishedProject();
    const stored = () => readProjects().get(name);
    let agreed: string | undefined; // the entry the user agreed to replace
    for (let entry = stored(); entry !== undefined && JSON.stringify(entry) !== agreed; entry = stored()) {
        if (isActive(name) && textOf(entry) === saved!.text) break; // replacing its own earlier copy
        if (!(await confirmAction(isActive(name)
            ? `"${name}" was changed elsewhere, for example in another tab, since you opened or saved it here. Replace that copy?`
            : `Replace the saved project "${name}"?`))) return;
        agreed = JSON.stringify(entry);
    }
    const wasUnreadable = isUnreadable();
    if (!store(readProjects().set(name, { json: graph, savedAt: Date.now() }), refusal)) return;
    saved = { name, graph, text: graph };
    rememberOpen();
    renderProjects(history);
    const elsewhere = await saveElsewhere(name, graph);
    const message = `${elsewhere?.message ?? "Project saved."}${wasUnreadable ? ` ${BACKUP_KEPT}` : ""}`;
    showBanner(`${message} ${refusal}`.trim(), !refusal && elsewhere?.isSuccess !== false);
}

// Opens a project from a file and saves it in this browser. It never replaces a saved project: if another one has the
// name, the import gets the next free one, such as "robot 2".
async function importProject(fileName: string, text: string, history: History) {
    const wanted = cleanName(fileName);
    if (!(await openIfAgreed(wanted, text, history))) return;
    const graph = serializeGraph();
    inFile = graph;
    const projects = readProjects();
    const isStored = textOf(projects.get(wanted)) === graph; // the same project, so a second copy is of no use
    const name = isStored ? wanted : nameOrNext(wanted, [...projects.keys()]);
    const wasUnreadable = isUnreadable();
    if (!isStored && !store(projects.set(name, { json: graph, savedAt: Date.now() }))) return renderProjects(history);
    nameField().value = name;
    saved = { name, graph, text: graph };
    rememberOpen();
    renderProjects(history);
    const notes = [
        `Loaded "${name}" and saved it in this browser.`,
        name === wanted ? "" : `Another project is already called "${wanted}".`,
        wasUnreadable ? BACKUP_KEPT : "",
    ];
    showBanner(notes.filter(Boolean).join(" "), true);
}

function button(label: string, onClick: HandlerOf<HTMLButtonElement, "click">) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    on(el, "click", onClick);
    return keyed(label, el);
}

const cardOf = (name: string) => ([...byId("savedProjectsGrid").children] as HTMLElement[]).find((card) => card.dataset.key === name);

function projectCard(name: string, entry: SavedEntry, history: History) {
    const card = element("div", "", "save-project-card");
    // A card can have a new name that is not drawn yet, so the buttons ask for it.
    const nameOf = (control: HTMLElement) => control.parentElement!.dataset.key!;
    const act = (action: (name: string, history: History) => void): HandlerOf<HTMLButtonElement, "click"> =>
        ({ currentTarget }) => action(nameOf(currentTarget), history);
    card.append(element("strong", name), element("small", describe(entry)),
        named(`Load ${name}`, button("Load", act(loadProject))),
        named(`Rename ${name}`, button("Rename", ({ currentTarget }) => {
            const current = nameOf(currentTarget);
            startInlineRename(currentTarget.parentElement!.firstElementChild as HTMLElement, current, (value) => renameProject(current, value, history),
                () => { if (isListStale) renderProjects(history); });
        })),
        named(`Duplicate ${name}`, button("Duplicate", act(duplicateProject))),
        named(`Delete ${name}`, button("Delete", act(deleteProject))));
    if (isActive(name)) {
        card.setAttribute("aria-current", "true");
        card.firstElementChild!.after(element("span", "Open", "open-mark"));
    }
    return keyed(name, card);
}

// Shows what is in browser storage now: the cards and the badge.
function renderProjects(history: History) {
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

export function setupSavesView(history: History, saveInFolder: SaveElsewhere) {
    saveElsewhere = saveInFolder;
    byId("saveProjectBtn").addEventListener("click", () => saveProject(history));
    addOnEnter(byId("saveProjectBtn"), nameField());
    byId("newProjectBtn").addEventListener("click", () => newProject(history));

    byId("exportFileBtn").addEventListener("click", () => {
        const { name, graph } = finishedProject();
        inFile = graph;
        download(`${name}.mono`, inFile, "application/octet-stream");
    });

    const fileInput = byId<HTMLInputElement>("projectImportFile");
    byId("importFileBtn").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
        const [file] = fileInput.files!;
        fileInput.value = ""; // so the same file can be chosen again
        if (!file) return;
        let text;
        try {
            text = await file.text();
        } catch (error) {
            return showBanner(`"${file.name}" could not be read. ${(error as Error).message}`);
        }
        importProject(file.name, text, history);
    });

    nameField().addEventListener("input", refreshDirty);
    saved = { name: projectName(), graph: serializeGraph(), text: null };
    reopenLast(history);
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
