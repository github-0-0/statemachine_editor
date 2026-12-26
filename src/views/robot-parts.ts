// The settings in the 3D tab that say which part of the robot model sits on which. They are for the robot, not for the
// project, so they are kept in this browser like the model itself, and also used for later exports of the same robot.
import { readSetting, writeSetting } from "../core/storage.ts";
import { attachParts, possibleParents } from "../preview/attachments.ts";
import type { PartChange, PartChanges, RobotJoint } from "../preview/types.ts";
import { element, field, select, type SelectOption } from "../ui/controls.ts";

const KEY = "monophonic_robot_parts";
const FRAME = "";

function readAll(): Record<string, PartChanges> {
    try {
        return JSON.parse(readSetting(KEY)!) ?? {}; // null is read as null
    } catch {
        return {};
    }
}

// The changes to the parts of the robot with this name, for attachParts().
export const readChanges = (robotName: string) => readAll()[robotName] ?? {};

// Returns whether that worked.
export function writeChanges(robotName: string, changes: PartChanges) {
    const { [robotName]: _, ...others } = readAll();
    return !writeSetting(KEY, JSON.stringify(Object.keys(changes).length ? { ...others, [robotName]: changes } : others));
}

// What the user can connect in another way: the robot from a robot folder, with its joints as they were `exported`.
export interface ConnectedRobot {
    readonly name: string;
    readonly exported: readonly RobotJoint[];
    readonly joints: readonly RobotJoint[];
}

const inMillimeters = (ratio: number) => `${Math.round(ratio * 1000) / 10} mm`;

// What one part sits on. `onChange` gets the changes to all parts.
export function connectionCard(
    { name, parent, motion, isStage, follows, linkedWith, lifts }: RobotJoint, { name: robotName, exported, joints }: ConnectedRobot, onChange: (changes: PartChanges) => void,
) {
    const { [name]: _, ...others } = readChanges(robotName);
    const parentInExport = attachParts(exported, others).find((joint) => joint.name === name)!.parent;
    const set = (next: PartChange) => {
        const isAsExported = next.parent === parentInExport && !next.isStage;
        onChange(isAsExported ? others : { ...others, [name]: next });
    };
    const options: SelectOption[] = [[FRAME, "The frame"], ...possibleParents(exported, others, name).map((other) => [other, other] as const)];
    const card = element("div", "", "robot-part glass no-active");
    card.append(
        element("h3", name),
        field("Attached to", select(options, parent ?? FRAME, (next) => set({ parent: next || null, isStage: false }))),
    );
    if (!parent && !motion) {
        card.append(element("p", "The export holds this part to the frame. If that is wrong, choose what it is attached to.", "inspector-hint"));
    }
    const base = joints.find((joint) => joint.name === parent);
    if (follows) card.append(element("p", `In the CAD, it slides together with ${follows.name}: ${inMillimeters(follows.ratio)} for each 100 mm.`, "inspector-hint"));
    if (lifts?.length) {
        card.append(element("p", `At its upper limit, it lifts ${lifts.join(" and ")}, as in a continuous elevator. If a subsystem is linked to it, the setpoint is how far it gets in total.`, "inspector-hint"));
    } else if (linkedWith?.length && !lifts) {
        card.append(element("p", `It forms a linkage with ${linkedWith.join(" and ")}. Link a subsystem to one of them, and the others move too.`, "inspector-hint"));
    }
    const isLeader = Boolean(lifts) || joints.some((joint) => joint.follows?.name === name);
    const canSlide = base && !follows && !isLeader && motion !== "rotational" && (base.isStage || base.motion !== "rotational");
    if (canSlide || isStage) {
        card.append(field(`When ${parent} slides`, select([["", "Move with it"], ["stage", "Slide out further, as the next stage"]],
            isStage ? "stage" : "", (next) => set({ parent: parent ?? null, isStage: Boolean(next) }))));
    }
    return card;
}
