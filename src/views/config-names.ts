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

// Settings that are not listed, such as kP, are called the same as in Phoenix.
const SETTING_NAMES: Readonly<Record<string, SettingName>> = {
    "MotorOutput.Inverted": {
        label: "Positive direction",
        options: { CounterClockwise_Positive: "Counterclockwise", Clockwise_Positive: "Clockwise" },
    },
    "MotorOutput.NeutralMode": { label: "When neutral" },

    "Feedback.SensorToMechanismRatio": { label: "Gear ratio" },

    "MotionMagic.MotionMagicCruiseVelocity": { label: "Trapezoidal max velocity" },
    "MotionMagic.MotionMagicAcceleration": { label: "Trapezoidal max acceleration" },
    "MotionMagic.MotionMagicJerk": { label: "Trapezoidal max jerk" },
    "MotionMagic.MotionMagicExpo_kV": { label: "Exponential kV" },
    "MotionMagic.MotionMagicExpo_kA": { label: "Exponential kA" },

    "Slot0.GravityType": {
        label: "Gravity type",
        options: { Elevator_Static: "Elevator", Arm_Cosine: "Arm" },
    },
    "Slot0.StaticFeedforwardSign": {
        label: "kS direction from",
        options: { UseVelocitySign: "Velocity", UseClosedLoopSign: "Error" },
    },
    "Slot0.GravityArmPositionOffset": { label: "Arm gravity offset (rot)" },
    "Slot0.GainSchedBehavior": {
        label: "Gains near the target",
        options: {
            Inactive: "No change", ZeroOutput: "No output",
            UseSlot0: "Use slot 0", UseSlot1: "Use slot 1", UseSlot2: "Use slot 2",
        },
    },

    "CurrentLimits.StatorCurrentLimit": { label: "Motor current limit (A)" },
    "CurrentLimits.StatorCurrentLimitEnable": { label: "Limit motor current" },
    "CurrentLimits.SupplyCurrentLimit": { label: "Battery current limit (A)" },
    "CurrentLimits.SupplyCurrentLimitEnable": { label: "Limit battery current" },
};

// `key` is like "Slot0.kP".
export const settingLabel = (key: string) => SETTING_NAMES[key]?.label ?? key.split(".")[1];
export const optionLabel = (key: string, option: ConfigValue) => SETTING_NAMES[key]?.options?.[String(option)] ?? String(option);
