// Motor settings at 0 that may have been forgotten. A 0 can be intended, so a warning neither stops the Java export nor
// counts as something to fix.
import { isOnlyFollower, usesOf } from "../core/devices.ts";
import * as store from "../core/store.ts";
import type { Finding, Motor } from "../core/types.ts";
import { shortLabel } from "../core/unfinished.ts";
import { settingLabel } from "./config-names.ts";

const GAINS = ["kP", "kI", "kD", "kS", "kV", "kA", "kG"].map((name) => `Slot0.${name}`);

const VELOCITY = "MotionMagic.MotionMagicCruiseVelocity";
const ACCELERATION = "MotionMagic.MotionMagicAcceleration";
const JERK = "MotionMagic.MotionMagicJerk";
// The motion settings that Phoenix uses for each substate template. The exponential kV and kA cannot be 0.
const MOTION_SETTINGS_OF: Readonly<Record<string, readonly string[]>> = {
    "talonfx.position_motion_magic": [VELOCITY, ACCELERATION, JERK],
    "talonfx.position_motion_magic_torque_current_foc": [VELOCITY, ACCELERATION, JERK],
    "talonfx.velocity_motion_magic": [ACCELERATION, JERK],
    "talonfx.velocity_motion_magic_torque_current_foc": [ACCELERATION, JERK],
    "talonfx.position_motion_magic_expo": [VELOCITY],
    "talonfx.position_motion_magic_expo_torque_current_foc": [VELOCITY],
};

const labelsOf = (keys: readonly string[]) => keys.map((key) => shortLabel(settingLabel(key))).join(", ");
const isAre = (list: readonly unknown[]) => (list.length > 1 ? "are" : "is");

// All of these settings default to 0.
const zerosOf = ({ config }: Motor, keys: readonly string[]) => keys.filter((key) => !config?.[key]);

function gainWarning(motor: Motor): Finding[] {
    const zeros = zerosOf(motor, GAINS);
    if (!zeros.length) return [];
    return [{ text: `${motor.name}: ${labelsOf(zeros)} ${isAre(zeros)} 0`, entityId: motor.id, path: [zeros[0]] }];
}

function motionWarning(motor: Motor): Finding[] {
    const zeros = zerosOf(motor, [VELOCITY, ACCELERATION, JERK]);
    const substates = usesOf(motor.id).filter(({ role }) => role === "Leader").flatMap(({ subsystem }) => subsystem.substates ?? []);
    const settingsOf = (templateId = "") => MOTION_SETTINGS_OF[templateId] ?? [];
    const users = substates.filter(({ templateId }) => settingsOf(templateId).some((key) => zeros.includes(key)));
    const used = zeros.filter((key) => users.some(({ templateId }) => settingsOf(templateId).includes(key)));
    if (!used.length) return [];
    const names = users.map(({ name }) => name).join(", ");
    return [{
        text: `${motor.name}: ${labelsOf(used)} ${isAre(used)} 0, but ${names} ${users.length > 1 ? "use" : "uses"} ${used.length > 1 ? "them" : "it"}`,
        entityId: motor.id, path: [used[0]],
    }];
}

export function findWarnings(): Finding[] {
    return store.list("motor").filter(({ id }) => !isOnlyFollower(id)).flatMap((motor) => [...gainWarning(motor), ...motionWarning(motor)]);
}
