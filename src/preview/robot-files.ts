// Finds a robot model in the files that the user chose. What this returns is also what is kept in the browser.
import { MATES } from "./mates.ts";
import { BODY, CONFIG, NOTES, partFile } from "./robot-folder.ts";
import { listZip, type PackedFile } from "./zip.ts";

export type FilesByName = Readonly<Record<string, ArrayBuffer>>;
// A robot folder.
export interface FolderFiles {
    name: string;
    readonly files: FilesByName;
    readonly jsonName?: undefined;
}
// One .glb with its robot-model.json.
export interface PairFiles {
    name: string;
    readonly files?: undefined;
    readonly glb: ArrayBuffer;
    readonly json: string;
    readonly jsonName?: string;
}
export type RobotFiles = FolderFiles | PairFiles;

export const HINT = "Choose the .zip from FRCShaper, all files of its folder, or one .glb and its robot-model.json.";
const baseName = (path: string) => path.split("/").at(-1)!;
const folderOf = (path: string) => path.slice(0, -baseName(path).length);

// The files in the folder that has the config.json. macOS adds a second one with other contents.
function findFolder(entries: readonly PackedFile[]) {
    const config = entries.find(({ path }) => baseName(path) === CONFIG && !path.startsWith("__MACOSX/"));
    if (!config) return null;
    return new Map(entries.filter(({ path }) => folderOf(path) === folderOf(config.path)).map((entry) => [baseName(entry.path), entry]));
}

// Only what is needed is unpacked and kept.
async function readFolder(folder: ReadonlyMap<string, PackedFile>, name: string): Promise<FolderFiles> {
    if (!folder.has(BODY)) throw new Error(`The ${BODY} is missing.`);
    const isPart = (file: string) => file === partFile(Number.parseInt(file.slice("model_".length), 10));
    const wanted = [...folder.keys()].filter((file) => [CONFIG, MATES, NOTES, BODY].includes(file) || isPart(file));
    const contents = await Promise.all(wanted.map((file) => folder.get(file)!.read()));
    return { name, files: Object.fromEntries(wanted.map((file, index) => [file, contents[index]])) };
}

async function readPair(files: readonly File[]): Promise<PairFiles> {
    const [glbs, jsons] = [".glb", ".json"].map((ending) => files.filter(({ name }) => name.toLowerCase().endsWith(ending)));
    const problems = [[glbs, ".glb"] as const, [jsons, "robot-model.json"] as const].filter(([found]) => found.length !== 1)
        .map(([found, name]) => (found.length ? `There is more than one ${name}.` : `The ${name} is missing.`));
    if (problems.length) throw new Error(`${problems.join(" ")} ${HINT}`);
    return { name: glbs[0].name, glb: await glbs[0].arrayBuffer(), json: await jsons[0].text(), jsonName: jsons[0].name };
}

// Throws a message for the user.
export async function readRobotFiles(files: readonly File[]): Promise<RobotFiles> {
    const [zip] = files.filter(({ name }) => name.toLowerCase().endsWith(".zip"));
    if (zip) {
        if (files.length > 1) throw new Error(`Choose only the .zip. ${HINT}`);
        const folder = findFolder(listZip(await zip.arrayBuffer()));
        if (!folder) throw new Error(`There is no ${CONFIG} in ${zip.name}. ${HINT}`);
        return readFolder(folder, zip.name);
    }
    const folder = findFolder(files.map((file) => ({ path: file.name, read: () => file.arrayBuffer() })));
    return folder ? readFolder(folder, files.find(({ name }) => name === BODY)?.name ?? CONFIG) : readPair(files);
}
