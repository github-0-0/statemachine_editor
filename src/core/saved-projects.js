// The projects saved in this browser. A Map, because names like "__proto__" do not work as keys of an object.
// Entries that are damaged, or that cannot be read here, are kept as they are.
import { readSetting, writeSetting } from "./storage.js";

export const STORAGE_KEY = "monophonic_graph_projects";
export const STORAGE_FULL = "Browser storage is full. Delete a saved project or export this one.";
export const NO_BACKUP = "Not saved. The earlier saves could not be read, and there is no room to keep a backup of them. Export a file instead.";
const BACKUP_KEY = `${STORAGE_KEY}_backup`;

function parse(raw) {
    if (raw === null) return new Map();
    try {
        const projects = JSON.parse(raw);
        if (projects && typeof projects === "object" && !Array.isArray(projects)) return new Map(Object.entries(projects));
    } catch { /* reported by the caller */ }
    return null;
}

export const isUnreadable = () => parse(readSetting(STORAGE_KEY)) === null;
export const readProjects = () => parse(readSetting(STORAGE_KEY)) ?? new Map();

// The project's text, or null if the entry is missing or damaged. The oldest entries are only the text.
export function textOf(entry) {
    const text = typeof entry === "string" ? entry : entry?.json;
    return typeof text === "string" ? text : null;
}

// Never replaces an earlier backup, unless it is the same.
function backUp(raw) {
    for (let n = 1; ; n++) {
        const key = n === 1 ? BACKUP_KEY : `${BACKUP_KEY}_${n}`;
        const kept = readSetting(key);
        if (kept === raw) return true;
        if (kept === null) return !writeSetting(key, raw);
    }
}

// Returns what went wrong, or "" if the projects were written.
export function writeProjects(projects) {
    if (isUnreadable() && !backUp(readSetting(STORAGE_KEY))) return NO_BACKUP;
    const text = JSON.stringify(Object.fromEntries(projects));
    const error = writeSetting(STORAGE_KEY, text);
    if (!error) return "";
    // The second name is Firefox's.
    return ["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"].includes(error.name) ? STORAGE_FULL : "The browser refused to save.";
}
