// The robot project's folder on the Saves & Export tab. While one is open, saving also writes the project and its Java
// files there. Only Chromium lets a page write into a folder. Elsewhere, they are downloaded.
import { boardOf } from "../core/boards.ts";
import { databaseValue } from "../core/database.ts";
import type { History } from "../core/history.ts";
import { exportJava, type JavaExport } from "../core/java/export.ts";
import {
    changedOutside, isRobotProject, listProjects, pathOf, planFiles, readProject, writeFiles, type KnownFiles,
} from "../core/robot-project.ts";
import { readPaths, savePaths, showPaths, unsavedPaths } from "../core/robot-paths.ts";
import type { PackedRobot } from "../preview/project-file.ts";
import { modelForFile } from "../preview/project-model.ts";
import { isRobotChangedOutside, isRobotNew, knownRobot, planRobot, readRobotAssets, writeRobot } from "../preview/robot-assets.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { button, element, named } from "../ui/controls.ts";
import { confirmAction } from "../ui/modal.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { count, leftOutNote, listFindings } from "./java-view.ts";
import { readChanges } from "./robot-parts.ts";
import { openFromFolder, refreshDirty, type SaveOutcome } from "./saves-view.ts";

// Not in TypeScript's own types, because only Chromium has them.
declare global {
    interface FileSystemDirectoryHandle {
        queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
        requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
    }
    interface Window {
        showDirectoryPicker?: (options: { id: string; mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>;
    }
}

interface OpenFolder {
    readonly root: FileSystemDirectoryHandle;
    readonly known: KnownFiles;
}
const storage = databaseValue<OpenFolder>("monophonic_robot_project", "folders");
const ACCESS = { mode: "readwrite" } as const;

let folder: OpenFolder | null = null;
let isAllowed = false; // the browser can ask again after a reload
let projects: readonly { readonly name: string; readonly isChanged: boolean }[] = [];
const keptOut = new Set<string>(); // projects that the user did not want in the folder, until the page is reloaded

const keptRobots = new Set<string>(); // the same for robots that should not replace the one in the folder

const messageOf = (error: unknown) => (error as Error).message;

function remember(next: OpenFolder | null) {
    folder = next;
    return storage.write(next);
}

/* ---- Drawing ---- */
function projectCard(name: string, isChanged: boolean, history: History) {
    const card = element("div", "", "save-project-card");
    card.append(
        element("strong", name),
        element("small", isChanged ? "Changed outside this browser" : "As you last opened or saved it here"),
        named(`Load ${name} from the robot project`, button("Load", "Open this project", () => loadProject(name, history))),
    );
    return keyed(name, card);
}

function actions(...buttons: HTMLElement[]) {
    const row = element("div", "", "project-actions");
    row.append(...buttons);
    return row;
}

function draw(history: History) {
    redraw(byId("robotProject"), "", () => {
        const hint = (text: string) => element("p", text, "inspector-hint");
        if (!window.showDirectoryPicker) return [hint("Chrome and Edge can save straight into the folder of your robot project. Here, export the project and its Java instead.")];
        if (!folder) {
            return [hint("Choose the folder of your robot project. Saving then also writes the project, its Java files and its 3D robot there."),
                actions(button("Open robot project", "Choose the folder that has build.gradle in it", () => chooseFolder(history)))];
        }
        const { root } = folder;
        const close = button("Close folder", "Save only in this browser again. The files stay", () => closeFolder(history));
        if (!isAllowed) {
            return [hint(`The browser asks again before the editor can use ${root.name}.`),
                actions(button(`Reconnect ${root.name}`, "Allow the editor to use this folder", () => reconnect(history)), close)];
        }
        const grid = element("div", "", "saved-projects-grid");
        grid.append(...projects.map(({ name, isChanged }) => projectCard(name, isChanged, history)));
        return [hint(`Saving also writes to ${root.name}.${projects.length ? "" : " It has no projects of this editor yet."}`), grid, actions(close)];
    });
}

// Reads the folder again, because git or another program may have changed it.
async function refresh(history: History) {
    const current = folder;
    if (current && isAllowed) {
        try {
            const paths = await readPaths(current.root);
            const names = await listProjects(current.root);
            const read = await Promise.all(names.map(async (name) => ({
                name,
                isChanged: await readProject(current.root, name) !== current.known[pathOf(name)]
                    || await isRobotNew(current.root, name, current.known).catch(() => true),
            })));
            if (folder?.root !== current.root) return; // another one was opened in the meantime
            projects = read;
            showPaths(paths);
            refreshDirty();
        } catch (error) {
            projects = [];
            isAllowed = await current.root.queryPermission(ACCESS).catch(() => "denied") === "granted";
            if (isAllowed) showBanner(`The folder ${current.root.name} could not be read. ${messageOf(error)}`);
        }
    }
    draw(history);
}

/* ---- Opening and closing ---- */
async function chooseFolder(history: History) {
    let root;
    try {
        root = await window.showDirectoryPicker!({ id: "robot-project", mode: "readwrite" });
        if (!(await isRobotProject(root))) {
            return showBanner(`${root.name} is not a robot project. Choose the folder that has build.gradle in it.`);
        }
    } catch (error) {
        if ((error as DOMException).name !== "AbortError") showBanner(`That folder could not be opened. ${messageOf(error)}`);
        return; // or else the user closed the dialog
    }
    isAllowed = true;
    keptOut.clear();
    keptRobots.clear();
    const isStored = await remember({ root, known: {} });
    clearError();
    showBanner(`Opened ${root.name}.${isStored ? "" : " This browser cannot remember it after a reload."}`, true);
    await refresh(history);
}

async function reconnect(history: History) {
    isAllowed = await folder!.root.requestPermission(ACCESS) === "granted";
    if (!isAllowed) showBanner(`The browser did not allow the editor to use ${folder!.root.name}.`);
    else clearError();
    await refresh(history);
}

async function closeFolder(history: History) {
    const unsaved = unsavedPaths();
    if (unsaved.length && !(await confirmAction(`These paths have changes that are not saved: ${unsaved.join(", ")}. Discard them and close the folder?`))) return;
    projects = [];
    showPaths(null);
    history.reset(); // its steps can have changes of paths
    await remember(null);
    draw(history);
}

async function loadProject(name: string, history: History) {
    const { root, known } = folder!;
    let text;
    try {
        text = await readProject(root, name);
    } catch (error) {
        return showBanner(`"${name}" could not be read. ${messageOf(error)}`);
    }
    if (text === null) {
        showBanner(`"${name}" is no longer in ${root.name}.`);
        return refresh(history);
    }
    let assets = null;
    let problem = "";
    try {
        assets = await readRobotAssets(root, name);
    } catch (error) {
        problem = `Its 3D robot could not be read. ${messageOf(error)}`;
    }
    const lastModel = knownRobot(name, known);
    const isRobotRemoved = !assets && !problem && lastModel !== undefined;
    const project = { text, robot: assets?.robot ?? null, isRobotRemoved, problem };
    if (!(await openFromFolder(name, project, { text: known[pathOf(name)], model: lastModel }, root.name, history))) return;
    // Java files that this editor did not write stay unknown, so saving asks before it replaces them.
    await remember({ root, known: { ...known, [pathOf(name)]: text, ...assets?.known } });
    await refresh(history);
}

/* ---- Saving ---- */
// Writes the project's robot into the assets folder. Returns what to add to the message, or "".
async function writeAssets(name: string, robot: PackedRobot | null) {
    const { root, known } = folder!;
    const plan = await planRobot(root, name, robot);
    if (!plan) return "";
    const kept = `${name} ${plan.id}`;
    if (await isRobotChangedOutside(root, plan, known)) {
        if (keptRobots.has(kept)) return " The 3D robot there stays as it is.";
        const isAgreed = await confirmAction(robot
            ? `The 3D robot in ${root.name}/${plan.folder} is not the one that you last opened or saved here. Another project may use it too. Replace it?`
            : `"${name}" has another 3D robot in ${root.name} than when you last opened or saved it here. Save it without a robot?`);
        if (!isAgreed) {
            keptRobots.add(kept);
            return " The 3D robot there stays as it is.";
        }
    }
    const { known: next, isWritten } = await writeRobot(root, plan, known);
    await remember({ root, known: next });
    return isWritten ? ` The 3D robot is in ${plan.folder}.` : "";
}

async function write(name: string, json: string, java: JavaExport, robot: PackedRobot | null | undefined): Promise<SaveOutcome | null> {
    if (!folder || keptOut.has(name)) return null;
    const { root, known } = folder;
    let robotNote = "";
    const failed = (reason: string) => ({ message: `Saved in this browser, but not in ${root.name}. ${reason}`, isSuccess: false });
    try {
        isAllowed = await root.queryPermission(ACCESS) === "granted" || await root.requestPermission(ACCESS) === "granted";
        if (!isAllowed) return failed("The browser did not allow it.");
        if (known[pathOf(name)] === undefined && await readProject(root, name) === null
            && !(await confirmAction(`Add "${name}" to the robot project ${root.name}? Without that, it is saved only in this browser.`))) {
            keptOut.add(name);
            return null;
        }
        const files = await planFiles(root, name, json, java.files);
        const changed = await changedOutside(root, files, known);
        if (changed.length && !(await confirmAction(`These files in ${root.name} are not as you last opened or saved them here: ${changed.join(", ")}. Replace or delete them?`))) {
            return failed("Its files there stay as they are.");
        }
        await remember({ root, known: await writeFiles(root, files, known) });
    } catch (error) {
        return failed(messageOf(error));
    }
    listFindings(java);
    try {
        if (robot !== undefined) robotNote = await writeAssets(name, robot);
    } catch (error) {
        return { message: `Saved in ${root.name}, but without the 3D robot. ${messageOf(error)}`, isSuccess: false };
    }
    if (java.files) return { message: `Saved in ${root.name}, with ${count(java.files, "Java file", "Java files")}.${leftOutNote(java)}${robotNote}`, isSuccess: true };
    return { message: `Saved in ${root.name}. Its Java was not updated, because ${count(java.findings, "thing is", "things are")} missing. See Saves & Export.${robotNote}`, isSuccess: true };
}

// Saves run one after the other, so that the last one wins.
let lastSave: Promise<unknown> = Promise.resolve();

// The robot of the open project, null if it has none, or undefined if it cannot be read.
async function openRobot(): Promise<PackedRobot | null | undefined> {
    const { model, problem } = await modelForFile();
    if (problem) return undefined;
    return model && { files: model, parts: model.files ? readChanges(model.name) : {} };
}

// Writes the changed paths of PathPlanner. Null if there is nothing to write.
async function writePaths(): Promise<SaveOutcome | null> {
    const { root } = folder!;
    const failed = (reason: string) => ({ message: `The paths are not saved. ${reason}`, isSuccess: false });
    if (!unsavedPaths().length) return null;
    if (!isAllowed) return failed("The browser did not allow it.");
    try {
        const { saved, kept } = await savePaths(root, (names) => confirmAction(
            `These paths in ${root.name} were changed outside this editor: ${names.join(", ")}. Replace them with your changes?`));
        if (kept.length) return failed("Those in the folder stay as they are.");
        return { message: `Saved ${count(saved, "path", "paths")}.`, isSuccess: true };
    } catch (error) {
        return failed(messageOf(error));
    }
}

async function writeAll(name: string, json: string, java: JavaExport, robot: PackedRobot | null | undefined): Promise<SaveOutcome | null> {
    const project = await write(name, json, java, robot);
    const paths = folder && await writePaths();
    if (!paths) return project;
    return { message: `${project?.message ?? "Project saved in this browser."} ${paths.message}`, isSuccess: paths.isSuccess && project?.isSuccess !== false };
}

// Call this right after saving in the browser. Null if nothing goes into a folder.
export function saveToFolder(name: string, json: string, history: History): Promise<SaveOutcome | null> {
    if (!folder) return Promise.resolve(null);
    const java = exportJava(name, boardOf); // now, before anything is changed
    const robot = openRobot();
    const save = lastSave.then(async () => writeAll(name, json, java, await robot)).finally(() => refresh(history));
    lastSave = save.catch(() => {});
    return save;
}

export async function setupRobotProject(history: History) {
    draw(history);
    if (!window.showDirectoryPicker) return;
    window.addEventListener("focus", () => refresh(history));
    try {
        folder = await storage.read();
        isAllowed = folder !== null && await folder.root.queryPermission(ACCESS) === "granted";
    } catch (error) {
        console.warn("Robot project:", error);
    }
    await refresh(history);
}
