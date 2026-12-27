// The file of an exported project. Without a robot model, it is the project's JSON. With one, it is a .zip:
//   project.json   the same JSON
//   robot.json     the robot's name, and what the user changed about its parts
//   robot/         the files that the user loaded
import type { PartChange, PartChanges } from "./types.ts";
import { readRobotFiles, type RobotFiles } from "./robot-files.ts";
import { deflate, listZip, packZip, type PackedFile } from "./zip.ts";

const PROJECT = "project.json";
const ROBOT = "robot.json";
const FOLDER = "robot/";
const ZIP_START = "PK";

export interface PackedRobot {
    readonly files: RobotFiles;
    readonly parts: PartChanges; // see attachments.ts
}

function packRobotFiles({ files, parts }: PackedRobot) {
    const encode = (text: string) => new TextEncoder().encode(text).buffer;
    const contents = files.files ?? { [files.name]: files.glb, [files.jsonName ?? "robot-model.json"]: encode(files.json) };
    const packed = Object.entries(contents).map(([name, content]) => deflate(FOLDER + name, content));
    return Promise.all([deflate(ROBOT, encode(JSON.stringify({ name: files.name, parts }))), ...packed]);
}

// What to write into the file of a project.
export const packProject = async (text: string, robot: PackedRobot | null) =>
    (robot ? packZip([{ path: PROJECT, text }, ...await packRobotFiles(robot)]) : text);

// A robot model alone, for a file beside the project's JSON. The same model always gives the same file.
export const packRobot = async (robot: PackedRobot) => packZip(await packRobotFiles(robot));

// Leaves out what is not a change to a part.
function readParts(parts: unknown): PartChanges {
    const isChange = (change: unknown): change is PartChange => {
        const { parent, isStage } = (change ?? {}) as Partial<PartChange>;
        return (parent === null || typeof parent === "string") && ["undefined", "boolean"].includes(typeof isStage);
    };
    return Object.fromEntries(Object.entries(parts ?? {}).filter((entry): entry is [string, PartChange] => isChange(entry[1])));
}

const textIn = async (file: PackedFile) => new TextDecoder().decode(await file.read());

async function readRobot(entries: readonly PackedFile[]): Promise<PackedRobot | null> {
    const about = entries.find(({ path }) => path === ROBOT);
    if (!about) return null;
    const { name, parts } = JSON.parse(await textIn(about)) as { name?: unknown; parts?: unknown };
    const inFolder = entries.filter(({ path }) => path.startsWith(FOLDER));
    const files = await readRobotFiles(await Promise.all(inFolder.map(async (file) =>
        new File([await file.read()], file.path.slice(FOLDER.length)))));
    if (typeof name === "string") files.name = name;
    return { files, parts: readParts(parts) };
}

// Reads what packRobot() wrote. Throws a message for the user.
export async function readPackedRobot(file: ArrayBuffer) {
    const robot = await readRobot(listZip(file));
    if (!robot) throw new Error("It has no robot model.");
    return robot;
}

// Reads what packProject() wrote. The project itself is not checked here. Throws a message for the user.
export async function readProjectFile(file: ArrayBuffer): Promise<{ readonly text: string; readonly robot: PackedRobot | null }> {
    const start = new TextDecoder("latin1").decode(file.slice(0, ZIP_START.length));
    if (start !== ZIP_START) return { text: new TextDecoder().decode(file), robot: null };
    const entries = listZip(file);
    const project = entries.find(({ path }) => path === PROJECT);
    if (!project) throw new Error("There is no project in it. A robot model is loaded in the 3D Preview tab.");
    return { text: await textIn(project), robot: await readRobot(entries) };
}
