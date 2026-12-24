// Parses robot-model.json, which says how the parts of a .glb move, or throws. Pure: no graphics here.
import { readJson } from "../core/validate.js";

const FORMAT = "monophonic-robot-model";
const VERSION = 1;
const DEGREE = Math.PI / 180;
const KEYS = ["format", "version", "joints"];
const JOINT_KEYS = ["name", "node", "motion", "axis", "pivot", "limits"];

const isText = (value) => typeof value === "string" && value !== "";
const isNumbers = (value, length) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

function check(ok, problem) {
    if (!ok) throw new Error(`Invalid robot model: ${problem}`);
}

// Divides by the largest part first, so squaring cannot overflow or vanish.
function normalize(axis) {
    const largest = Math.max(...axis.map(Math.abs));
    const scaled = axis.map((n) => n / largest);
    const length = Math.hypot(...scaled);
    return scaled.map((n) => n / length);
}

function parseJoint(joint, index) {
    check(joint && typeof joint === "object" && !Array.isArray(joint), `joint ${index + 1} must be an object`);
    const { name, node, motion, axis, limits } = joint;
    check(isText(name), `joint ${index + 1}: name must be non-empty text`);
    const checkField = (ok, problem) => check(ok, `joint "${name}": ${problem}`);
    checkField(isText(node), "node must be the name of a part in the .glb");
    checkField(["linear", "rotational"].includes(motion), "motion must be linear or rotational");
    checkField(isNumbers(axis, 3) && axis.some((n) => n !== 0), "axis must be three numbers, not all zero");
    const pivot = joint.pivot === undefined && motion === "linear" ? [0, 0, 0] : joint.pivot;
    checkField(isNumbers(pivot, 3), "pivot must be three numbers, in meters");
    checkField(limits === undefined || (isNumbers(limits, 2) && limits[0] <= limits[1]), "limits must be [min, max], with min no larger than max");
    const size = motion === "linear" ? 1 : DEGREE;
    return { name, node, motion, axis: normalize(axis), pivot, limits: limits?.map((n) => n * size) ?? null };
}

// Keys that are not part of the format, such as a misspelled one, with the joint they are in.
function unknownKeys(model) {
    const unknown = (object, known, place = "") => Object.keys(object).filter((key) => !known.includes(key)).map((key) => `"${key}"${place}`);
    return [...unknown(model, KEYS), ...model.joints.flatMap((joint) => unknown(joint, JOINT_KEYS, ` in joint "${joint.name}"`))];
}

// Returns { joints, unknownKeys }. Axes have length 1. Limits are in meters or radians, or null when there are none.
export function parseRobotModel(json) {
    const model = readJson(json) ?? {};
    const { format, version, joints } = model;
    if (format !== FORMAT) throw new Error("It is not a Monophonic robot model.");
    if (Number.isFinite(version) && version > VERSION) {
        throw new Error(`It was made for a newer version of this editor (robot model format ${version}).`);
    }
    check(version === VERSION, `unknown format version ${JSON.stringify(version)}`);
    check(Array.isArray(joints) && joints.length > 0, "joints must be a non-empty list");
    const parsed = joints.map(parseJoint);
    for (const key of ["name", "node"]) {
        const used = new Set();
        for (const joint of parsed) {
            check(!used.has(joint[key]), `joint "${joint.name}": ${key} "${joint[key]}" is already used by another joint`);
            used.add(joint[key]);
        }
    }
    return { joints: parsed, unknownKeys: unknownKeys(model) };
}
