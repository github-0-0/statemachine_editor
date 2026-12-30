// Opens and saves projects in the folder of a robot project. The editor's modules hold one project at a time, so the
// calls of an assistant run one after the other.
import { boardOf } from "../src/core/boards.ts";
import { readFile } from "../src/core/folder-files.ts";
import { prepareJava } from "../src/core/java/export.ts";
import { GENERATED } from "../src/core/java/java-file.ts";
import type { ModelForExport } from "../src/core/java/visualize.ts";
import { EMPTY_PROJECT, restoreGraph, serializeGraph } from "../src/core/project.ts";
import { readPaths, showPaths } from "../src/core/robot-paths.ts";
import { changedOutside, isRobotProject, listProjects, pathOf, planFiles, readProject, writeFiles } from "../src/core/robot-project.ts";
import { parseProject } from "../src/core/validate.ts";
import { readExportRobot } from "../src/preview/export-robot.ts";
import { readRobotAssets } from "../src/preview/robot-assets.ts";

type Folder = FileSystemDirectoryHandle;

let lastJob: Promise<unknown> = Promise.resolve();
export function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const result = lastJob.then(job);
    lastJob = result.catch(() => {});
    return result;
}

// Returns the text of the project, to see later whether the file was changed meanwhile.
export async function open(root: Folder, name: string) {
    const text = await readProject(root, name);
    if (text === null) {
        const names = await listProjects(root);
        throw new Error(`There is no project "${name}" in the folder monophonic of ${root.name}. ${names.length ? `There is: ${names.join(", ")}.` : "There is none yet."}`);
    }
    showPaths(await isRobotProject(root) ? await readPaths(root) : null);
    restoreGraph(text);
    return text;
}

export async function save(root: Folder, name: string, openedText: string) {
    const json = serializeGraph();
    parseProject(json); // throws if the editor could not open it again
    const files = await planFiles(root, name, json);
    if ((await changedOutside(root, files, { [pathOf(name)]: openedText })).length) {
        throw new Error(`Nothing was saved, because ${pathOf(name)} was changed at the same time. Read it again.`);
    }
    await writeFiles(root, files, {});
}

export async function create(root: Folder, name: string) {
    if (await readProject(root, name) !== null) throw new Error(`There is a project "${name}" already.`);
    await writeFiles(root, await planFiles(root, name, EMPTY_PROJECT), {});
}

// The 3D robot that the editor saved with the project, for the poses in AdvantageScope.
async function readModel(root: Folder, name: string): Promise<ModelForExport> {
    try {
        const assets = await readRobotAssets(root, name);
        return assets && readExportRobot(assets.robot);
    } catch (error) {
        return { problem: `the robot model could not be read (${(error as Error).message})` };
    }
}

// Writes the Java of the open project, or returns what is missing for it.
export async function writeJava(root: Folder, name: string) {
    if (!(await isRobotProject(root))) throw new Error(`${root.name} is not a WPILib robot project, so there is no place for the Java files.`);
    const java = prepareJava(name, boardOf)(await readModel(root, name));
    if (!java.files) return { missing: java.findings.map(({ text }) => text) };
    const files = (await planFiles(root, name, serializeGraph(), java.files)).filter(({ path }) => path !== pathOf(name));
    for (const { path } of files) {
        const current = await readFile(root, path);
        if (current !== null && !current.startsWith(GENERATED)) throw new Error(`Nothing was written, because ${path} is not a file of the editor.`);
    }
    await writeFiles(root, files, {});
    return {
        written: files.filter(({ text }) => text !== null).map(({ path }) => path), deleted: files.filter(({ text }) => text === null).map(({ path }) => path),
        leftOut: java.leftOut.map(({ text }) => text),
    };
}
