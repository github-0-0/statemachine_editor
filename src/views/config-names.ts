// What the motor card calls the TalonFX settings. Projects and robot code keep the names of Phoenix.
import type { ConfigValue } from "../core/types.ts";

interface SettingName {
    readonly label: string;
    readonly options?: Readonly<Record<string, string>>;
}

export const GROUP_NAMES: Readonly<Record<string, string>> = {
    MotorOutput: "Direction and braking",
    Feedback: "Gearing",
    MotionMagic: "Motion profile",
    Slot0: "Gains (slot 0)",
    CurrentLimits: "Current limits",
};

// Settings that are not listed, such as kP and StatorCurrentLimit, are called the same as in Phoenix.
const SETTING_NAMES: Readonly<Record<string, SettingName>> = {
    "MotorOutput.Inverted": {
        label: "Positive direction",
        options: { CounterClockwise_Positive: "Counterclockwise", Clockwise_Positive: "Clockwise" },
    },
    "MotorOutput.NeutralMode": { label: "When neutral" },

    "Feedback.SensorToMechanismRatio": { label: "Gear ratio" },

    // Rotations are those of the mechanism, after the gear ratio, whatever the unit basis of the subsystem is.
    "MotionMagic.MotionMagicCruiseVelocity": { label: "Trapezoidal max velocity (rot/s)" },
    "MotionMagic.MotionMagicAcceleration": { label: "Trapezoidal max acceleration (rot/s²)" },
    "MotionMagic.MotionMagicJerk": { label: "Trapezoidal max jerk (rot/s³)" },
    "MotionMagic.MotionMagicExpo_kV": { label: "Exponential kV (V/(rot/s))" },
    "MotionMagic.MotionMagicExpo_kA": { label: "Exponential kA (V/(rot/s²))" },

    "Slot0.GravityType": {
        label: "Gravity type",
        options: { Elevator_Static: "Elevator", Arm_Cosine: "Arm" },
    },
    "Slot0.GravityArmPositionOffset": { label: "Arm gravity offset (rot)" },
};

// Settings that the card leaves out. Projects that have one keep it.
const HIDDEN_SETTINGS: readonly string[] = ["Slot0.GainSchedBehavior"];
export const isShown = (key: string) => !HIDDEN_SETTINGS.includes(key);

// `key` is like "Slot0.kP".
export const settingLabel = (key: string) => SETTING_NAMES[key]?.label ?? key.split(".")[1];
export const optionLabel = (key: string, option: ConfigValue) => SETTING_NAMES[key]?.options?.[String(option)] ?? String(option);
