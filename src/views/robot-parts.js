// The settings in the 3D tab that say which part of the robot model sits on which. They are for the robot, not for the
// project, so they are kept in this browser like the model itself, and also used for later exports of the same robot.
import { readSetting, writeSetting } from "../core/storage.js";
import { attachParts, possibleParents } from "../preview/attachments.js";
import { element, field, select } from "../ui/controls.js";

const KEY = "monophonic_robot_parts";
const FRAME = "";

function readAll() {
    try {
        return JSON.parse(readSetting(KEY)) ?? {};
    } catch {
        return {};
    }
}

// The changes to the parts of the robot with this name, for attachParts().
export const readChanges = (robotName) => readAll()[robotName] ?? {};

// Returns whether that worked.
export function writeChanges(robotName, changes) {
    const { [robotName]: old, ...others } = readAll();
    return !writeSetting(KEY, JSON.stringify(Object.keys(changes).length ? { ...others, [robotName]: changes } : others));
}

// What one part sits on. `onChange` gets the changes to all parts.
export function connectionCard({ name, parent, motion, isStage }, { name: robotName, exported, joints }, onChange) {
    const { [name]: own, ...others } = readChanges(robotName);
    const parentInExport = attachParts(exported, others).find((joint) => joint.name === name).parent;
    const set = (next) => {
        const isAsExported = next.parent === parentInExport && !next.isStage;
        onChange(isAsExported ? others : { ...others, [name]: next });
    };
    const options = [[FRAME, "The frame"], ...possibleParents(exported, others, name).map((other) => [other, other])];
    const card = element("div", "", "robot-part glass no-active");
    card.append(
        element("h3", name),
        field("Attached to", select(options, parent ?? FRAME, (next) => set({ parent: next || null, isStage: false }))),
    );
    if (!parent && !motion) {
        card.append(element("p", "The export holds this part to the frame. If that is wrong, choose what it is attached to.", "inspector-hint"));
    }
    const base = joints.find((joint) => joint.name === parent);
    const canSlide = base && motion !== "rotational" && (base.isStage || base.motion !== "rotational");
    if (canSlide || isStage) {
        card.append(field(`When ${parent} slides`, select([["", "Move with it"], ["stage", "Slide out further, as the next stage"]],
            isStage ? "stage" : "", (next) => set({ parent, isStage: Boolean(next) }))));
    }
    return card;
}
