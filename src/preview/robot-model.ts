// Parses robot-model.json, which says how the parts of a .glb move, or throws. Pure: no graphics here.
import type { Unchecked, Vector } from "../core/types.ts";
import { readJson } from "../core/validate.ts";
import type { RobotJoint } from "./types.ts";

const FORMAT = "monophonic-robot-model";
const VERSION = 1;
const DEGREE = Math.PI / 180;
const KEYS = ["format", "version", "joints"];
const JOINT_KEYS = ["name", "node", "motion", "axis", "pivot", "limits"];

const isText = (value: unknown) => typeof value === "string" && value !== "";
const isNumbers = (value: unknown, length: number) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

function check(ok: unknown, problem: string) {
    if (!ok) throw new Error(`Invalid robot model: ${problem}`);
}

// Divides by the largest part first, so squaring cannot overflow or vanish.
function normalize([x, y, z]: Vector): Vector {
    const largest = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    const [scaledX, scaledY, scaledZ] = [x / largest, y / largest, z / largest];
    const length = Math.hypot(scaledX, scaledY, scaledZ);
    return [scaledX / length, scaledY / length, scaledZ / length];
}

function parseJoint(joint: Unchecked, index: number): RobotJoint {
    check(joint && typeof joint === "object" && !Array.isArray(joint), `joint ${index + 1} must be an object`);
    const { name, node, motion, axis, limits } = joint;
    check(isText(name), `joint ${index + 1}: name must be non-empty text`);
    const checkField = (ok: unknown, problem: string) => check(ok, `joint "${name}": ${problem}`);
    checkField(isText(node), "node must be the name of a part in the .glb");
    checkField(["linear", "rotational"].includes(motion), "motion must be linear or rotational");
    checkField(isNumbers(axis, 3) && axis.some((n: number) => n !== 0), "axis must be three numbers, not all zero");
    const pivot = joint.pivot === undefined && motion === "linear" ? [0, 0, 0] : joint.pivot;
    checkField(isNumbers(pivot, 3), "pivot must be three numbers, in meters");
    checkField(limits === undefined || (isNumbers(limits, 2) && limits[0] <= limits[1]), "limits must be [min, max], with min no larger than max");
    const size = motion === "linear" ? 1 : DEGREE;
    return { name, node, motion, axis: normalize(axis), pivot, limits: limits ? [limits[0] * size, limits[1] * size] : null };
}

// Keys that are not part of the format, such as a misspelled one, with the joint they are in.
function unknownKeys(model: Unchecked): string[] {
    const unknown = (object: object, known: readonly string[], place = "") => Object.keys(object).filter((key) => !known.includes(key)).map((key) => `"${key}"${place}`);
    return [...unknown(model, KEYS), ...model.joints.flatMap((joint: Unchecked) => unknown(joint, JOINT_KEYS, ` in joint "${joint.name}"`))];
}

export interface RobotModel {
    readonly joints: readonly RobotJoint[];
    readonly unknownKeys: readonly string[];
}

export function parseRobotModel(json: string): RobotModel {
    const model = readJson(json) ?? {};
    const { format, version, joints } = model;
    if (format !== FORMAT) throw new Error("It is not a Monophonic robot model.");
    if (Number.isFinite(version) && version > VERSION) {
        throw new Error(`It was made for a newer version of this editor (robot model format ${version}).`);
    }
    check(version === VERSION, `unknown format version ${JSON.stringify(version)}`);
    check(Array.isArray(joints) && joints.length > 0, "joints must be a non-empty list");
    const parsed: RobotJoint[] = joints.map(parseJoint);
    for (const key of ["name", "node"] as const) {
        const used = new Set<string | undefined>();
        for (const joint of parsed) {
            check(!used.has(joint[key]), `joint "${joint.name}": ${key} "${joint[key]}" is already used by another joint`);
            used.add(joint[key]);
        }
    }
    return { joints: parsed, unknownKeys: unknownKeys(model) };
}
