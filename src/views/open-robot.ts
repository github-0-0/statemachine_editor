// The 3D robot of the open project, for its files.
import type { ModelForExport } from "../core/java/visualize.ts";
import type { PackedRobot } from "../preview/project-file.ts";
import { modelForFile } from "../preview/project-model.ts";
import { readChanges } from "./robot-parts.ts";

// Null if the project has none, or undefined if it cannot be read.
export async function openRobot(): Promise<PackedRobot | null | undefined> {
    const { model, problem } = await modelForFile();
    if (problem) return undefined;
    return model && { files: model, parts: model.files ? readChanges(model.name) : {} };
}

// What the Java export needs of it. That code is loaded only now, because it needs Three.js, which is large.
export async function modelForExport(robot: PackedRobot | null | undefined): Promise<ModelForExport> {
    if (robot === undefined) return { problem: "the project's robot model could not be read" };
    if (!robot) return null;
    try {
        return (await import("../preview/export-robot.ts")).readExportRobot(robot);
    } catch (error) {
        console.warn("3D robot for the export:", error);
        return { problem: "the code for the robot model could not be loaded" };
    }
}
