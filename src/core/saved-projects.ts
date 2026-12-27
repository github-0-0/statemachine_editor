// The projects saved in this browser. A Map, because names like "__proto__" do not work as keys of an object.
// Entries that are damaged, or that cannot be read here, are kept as they are.
import { readSetting, readTabSetting, writeSetting, writeTabSetting } from "./storage.ts";

export const STORAGE_KEY = "monophonic_graph_projects";
export const STORAGE_FULL = "Browser storage is full. Delete a saved project or export this one.";
export const NO_BACKUP = "Not saved. The earlier saves could not be read, and there is no room to keep a backup of them. Export a file instead.";
const BACKUP_KEY = `${STORAGE_KEY}_backup`;
const LAST_OPEN_KEY = "monophonic_last_project";

// What is stored for a project: { json, savedAt, model }, or only the text. A damaged one can be anything.
export type SavedEntry = unknown;
export type SavedProjects = Map<string, SavedEntry>;

function parse(raw: string | null): SavedProjects | null {
    if (raw === null) return new Map();
    try {
        const projects = JSON.parse(raw);
        if (projects && typeof projects === "object" && !Array.isArray(projects)) return new Map(Object.entries(projects));
    } catch { /* reported by the caller */ }
    return null;
}

export const isUnreadable = () => parse(readSetting(STORAGE_KEY)) === null;
export const readProjects = (): SavedProjects => parse(readSetting(STORAGE_KEY)) ?? new Map();

// The project's text, or null if the entry is missing or damaged. The oldest entries are only the text.
export function textOf(entry: SavedEntry) {
    const text = typeof entry === "string" ? entry : (entry as { json?: unknown } | null | undefined)?.json;
    return typeof text === "string" ? text : null;
}

// The ID of a project's robot model, or null if it has none. Undefined in a save from before projects had their own model:
// it uses the one that the browser kept for all projects.
export type ModelId = string | null | undefined;
export function modelOf(entry: SavedEntry): ModelId {
    const model = (entry as { model?: unknown } | null | undefined)?.model;
    return typeof model === "string" || model === null ? model : undefined;
}

// Whether two entries hold the same project.
export const isSameProject = (a: SavedEntry, b: SavedEntry) => textOf(a) === textOf(b) && modelOf(a) === modelOf(b);

// Never replaces an earlier backup, unless it is the same.
function backUp(raw: string) {
    for (let n = 1; ; n++) {
        const key = n === 1 ? BACKUP_KEY : `${BACKUP_KEY}_${n}`;
        const kept = readSetting(key);
        if (kept === raw) return true;
        if (kept === null) return !writeSetting(key, raw);
    }
}

// Returns what went wrong, or "" if the projects were written.
export function writeProjects(projects: SavedProjects) {
    const current = readSetting(STORAGE_KEY);
    if (parse(current) === null && !backUp(current!)) return NO_BACKUP; // only text can be unreadable
    const text = JSON.stringify(Object.fromEntries(projects));
    const error = writeSetting(STORAGE_KEY, text);
    if (!error) return "";
    // The second name is Firefox's.
    return ["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"].includes(error.name) ? STORAGE_FULL : "The browser refused to save.";
}

// The name of the project to open when the page loads, or "" for an empty one. Each tab reopens its own project,
// and a new tab opens the one that was used last in any tab.
export const lastOpenName = () => readTabSetting(LAST_OPEN_KEY) ?? readSetting(LAST_OPEN_KEY) ?? "";
export function rememberOpenName(name: string) {
    writeTabSetting(LAST_OPEN_KEY, name);
    writeSetting(LAST_OPEN_KEY, name);
}
