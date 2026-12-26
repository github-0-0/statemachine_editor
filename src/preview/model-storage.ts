// Keeps one robot model in this browser, shared by all projects. A .glb is too big for localStorage.
// IndexedDB can fail like localStorage does (private mode, quota), so every access goes through here.
import type { RobotFiles } from "./robot-files.ts";

const DATABASE = "monophonic_robot_model";
const STORE = "models";
const KEY = "current";
const OPEN_TIMEOUT = 5000; // some browsers never answer


function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE, 1);
        const timer = setTimeout(() => reject(new Error("IndexedDB did not answer")), OPEN_TIMEOUT);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => {
            clearTimeout(timer);
            resolve(request.result);
        };
        request.onerror = () => {
            clearTimeout(timer);
            reject(request.error);
        };
    });
}

async function access<T>(mode: IDBTransactionMode, work: (models: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await open();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE, mode);
            const request = work(transaction.objectStore(STORE));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        database.close();
    }
}

// Returns null if there is none. Throws if the storage cannot be read, because there may be a model in it.
export async function readStoredModel(): Promise<RobotFiles | null> {
    return await access("readonly", (models) => models.get(KEY)) ?? null;
}

// Replaces the stored model, or removes it if `model` is null. Returns whether that worked.
export async function writeStoredModel(model: RobotFiles | null) {
    try {
        await access("readwrite", (models) => (model ? models.put(model, KEY) : models.delete(KEY)) as IDBRequest<unknown>);
        return true;
    } catch (error) {
        console.warn("Robot model storage:", error);
        return false;
    }
}
