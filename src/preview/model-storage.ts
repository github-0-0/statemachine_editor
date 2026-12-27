// Keeps robot models in this browser, by their ID. Projects with the same model share it. A .glb is too big for localStorage.
import { databaseStore } from "../core/database.ts";
import type { RobotFiles } from "./robot-files.ts";

// Before each project had its own model, the browser kept one for all of them.
export const SHARED_MODEL = "current";
const access = databaseStore("monophonic_robot_model", "models");

// Returns null if there is none. Throws if the storage cannot be read, because there may be a model in it.
export async function readStoredModel(id: string): Promise<RobotFiles | null> {
    return await access("readonly", (models): IDBRequest<RobotFiles | undefined> => models.get(id)) ?? null;
}

// Makes sure that the model is stored. Without its files, this only checks that it is. Returns whether that worked.
export async function writeStoredModel(id: string, model: RobotFiles | null) {
    try {
        if (await access("readonly", (models) => models.count(id))) return true;
        if (!model) return false;
        await access("readwrite", (models) => models.put(model, id));
        return true;
    } catch (error) {
        console.warn("Robot model storage:", error);
        return false;
    }
}

// Deletes the models that `isUsed` refuses. If that fails, they only take up room.
export async function deleteUnusedModels(isUsed: (id: string) => boolean) {
    try {
        await access("readwrite", (models) => {
            const request = models.getAllKeys();
            request.onsuccess = () => {
                for (const key of request.result) if (!isUsed(String(key))) models.delete(key);
            };
            return request;
        });
    } catch (error) {
        console.warn("Robot model storage:", error);
    }
}
