// Which robot model the open project has. It is saved with the project, but is not part of its JSON or of undo.
import { isUnreadable, modelOf, readProjects, type ModelId } from "../core/saved-projects.ts";
import { SHARED_MODEL, deleteUnusedModels, readStoredModel, writeStoredModel } from "./model-storage.ts";
import type { RobotFiles } from "./robot-files.ts";

let id: ModelId;
let savedId: ModelId; // the one that is stored with the project
let files: RobotFiles | null = null; // of this model, or null if they were not needed yet
let timesOpened = 0;
const listeners: (() => void)[] = [];

export const modelId = () => id;
export const isModelChanged = () => id !== savedId;
export const markModelSaved = (stored: ModelId) => { savedId = stored; };
// Changes when a project is opened, so that slow work for the one before it can stop.
export const openedProject = () => timesOpened;
export const onModelChange = (listener: () => void) => { listeners.push(listener); };

const toHex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

// The same files always have the same ID.
export async function idOf(model: RobotFiles) {
    const { subtle } = crypto;
    // Browsers have it only on https and localhost. Without it, equal models are just not recognized.
    if (!subtle) return toHex(crypto.getRandomValues(new Uint8Array(32)).buffer);
    const encode = (text: string) => new TextEncoder().encode(text);
    const contents = Object.entries(model.files ?? { [model.name]: model.glb, "robot-model.json": encode(model.json) });
    const hashes = contents.map(async ([name, bytes]) => [name, toHex(await subtle.digest("SHA-256", bytes))]);
    return toHex(await subtle.digest("SHA-256", encode(JSON.stringify((await Promise.all(hashes)).sort()))));
}

function set(nextId: ModelId, nextFiles: RobotFiles | null) {
    if (nextId !== id) files = null;
    id = nextId;
    files = nextFiles ?? files;
    for (const listener of listeners) listener();
}

// The user chose another model for the open project, or removed it.
export const changeModel = (nextId: string | null, nextFiles: RobotFiles | null) => set(nextId, nextFiles);

// Another project was opened. Without files, they are read from storage once they are needed. A project from a file is
// not stored yet, so leaving the page would lose its model.
export function openModel(nextId: ModelId, { files: nextFiles = null, isStored = true }: { files?: RobotFiles | null; isStored?: boolean } = {}) {
    timesOpened++;
    savedId = isStored || !nextId ? nextId : undefined;
    set(nextId, nextFiles);
}

// The files of the project's model, or null if it has none or they are missing. Throws if the storage cannot be read.
export async function readModel(): Promise<RobotFiles | null> {
    if (id === null || files) return files;
    const wanted = id;
    const found = await readStoredModel(wanted ?? SHARED_MODEL);
    if (id === wanted) files = found;
    return found;
}

// From now on, an older project has the model that the browser kept for all of them, if there is one.
async function adoptSharedModel() {
    const opened = timesOpened;
    const shared = await readModel();
    if (!shared) return;
    const sharedId = await idOf(shared);
    if (id !== undefined || opened !== timesOpened) return;
    id = sharedId;
    savedId = sharedId;
}

// The model for a file, or null. `problem` is what to tell the user if the project has one that cannot be read.
export async function modelForFile() {
    try {
        if (id === undefined) await adoptSharedModel();
        const model = await readModel();
        return { model, problem: id && !model ? "Its robot model is not in this browser, so the file does not have it." : "" };
    } catch (error) {
        console.warn("Robot model storage:", error);
        return { model: null, problem: "This browser's storage could not be read, so the file has no robot model." };
    }
}

// Stores the project's model. Returns its ID, and what to tell the user if it is not stored.
export async function storeModel(): Promise<{ readonly id: ModelId; readonly problem: string }> {
    try {
        if (id === undefined) await adoptSharedModel();
    } catch (error) {
        console.warn("Robot model storage:", error); // the project stays an older one
    }
    const [storedId, model] = [id, files];
    if (!storedId || await writeStoredModel(storedId, model)) return { id: storedId, problem: "" };
    return { id: storedId, problem: model
        ? "This browser could not store its robot model. Export a file to keep it."
        : "Its robot model is not in this browser any more. Load it again in the 3D Preview tab." };
}

// Deletes the models that neither the open project nor a saved one has. The shared one stays, because a project
// that is only in a file could need it, unless the user removed it.
export function cleanUpModels({ alsoShared = false } = {}) {
    return deleteUnusedModels((stored) => {
        if (isUnreadable()) return true; // nobody knows which ones they have
        if (stored === SHARED_MODEL && !alsoShared) return true;
        const used: ModelId[] = [id, ...[...readProjects().values()].map(modelOf)];
        return used.includes(stored === SHARED_MODEL ? undefined : stored);
    });
}
