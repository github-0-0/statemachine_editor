// The TalonFXConfiguration subset from the plan. Each field is [name, default, allowed values or limits].
// Limits are the documented ones for Phoenix 6 26.3.1.
import { inRange, type Limits } from "./registry.ts";
import type { ConfigValue, MotorConfig } from "./types.ts";

export type ConfigField = readonly [name: string, fallback: ConfigValue, allowed: Limits | readonly ConfigValue[]];
// New settings, keyed like "Slot0.kP". An undefined one goes back to its default.
export type ConfigChanges = Readonly<Record<string, ConfigValue | undefined>>;

const GAIN = { min: 0, max: 3.4e38 };
const SIGNED_GAIN = { min: -128, max: 127 };
const ON_OFF = [true, false];
const CURRENT = { min: 0, max: 800 };
const MOTION = { min: 0, max: 9999 };

export const TALON_FX_CONFIG_SCHEMA: Readonly<Record<string, readonly ConfigField[]>> = {
    MotorOutput: [
        ["Inverted", "CounterClockwise_Positive", ["CounterClockwise_Positive", "Clockwise_Positive"]],
        ["NeutralMode", "Coast", ["Coast", "Brake"]],
    ],
    Feedback: [["SensorToMechanismRatio", 1, { min: -1000, max: 1000, notZero: true }]], // the device turns 0 into 1
    MotionMagic: [
        ["MotionMagicCruiseVelocity", 0, MOTION], ["MotionMagicAcceleration", 0, MOTION], ["MotionMagicJerk", 0, MOTION],
        ["MotionMagicExpo_kV", 0.12, { min: 0.001, max: 100 }], ["MotionMagicExpo_kA", 0.1, { min: 0.00001, max: 100 }],
    ],
    Slot0: [
        ["kP", 0, GAIN], ["kI", 0, GAIN], ["kD", 0, GAIN], ["kS", 0, SIGNED_GAIN],
        ["kV", 0, GAIN], ["kA", 0, GAIN], ["kG", 0, SIGNED_GAIN],
        ["GravityType", "Elevator_Static", ["Elevator_Static", "Arm_Cosine"]],
        ["StaticFeedforwardSign", "UseVelocitySign", ["UseVelocitySign", "UseClosedLoopSign"]],
        ["GravityArmPositionOffset", 0, { min: -0.25, max: 0.25 }],
        ["GainSchedBehavior", "Inactive", ["Inactive", "ZeroOutput", "UseSlot0", "UseSlot1", "UseSlot2"]],
    ],
    CurrentLimits: [
        ["StatorCurrentLimit", 120, CURRENT], ["StatorCurrentLimitEnable", true, ON_OFF],
        ["SupplyCurrentLimit", 70, CURRENT], ["SupplyCurrentLimitEnable", true, ON_OFF],
    ],
};

export const isChoice = (allowed: ConfigField[2]): allowed is readonly ConfigValue[] => Array.isArray(allowed);
export const fits = (allowed: ConfigField[2], value: unknown): value is ConfigValue =>
    (isChoice(allowed) ? allowed.includes(value as ConfigValue) : inRange(value, allowed));

const DEFAULTS = Object.fromEntries(Object.entries(TALON_FX_CONFIG_SCHEMA)
    .flatMap(([group, fields]) => fields.map(([name, fallback]) => [`${group}.${name}`, fallback])));

// Corrects what the editor accepted before: a ratio of 0, which the device turns into 1, and gains above the limit.
export function upgradeConfig(config: Record<string, unknown>) {
    const isGain = (key: string) => TALON_FX_CONFIG_SCHEMA.Slot0.some(([name, , limits]) => limits === GAIN && key === `Slot0.${name}`);
    return Object.fromEntries(Object.entries(config)
        .filter(([key, value]) => key !== "Feedback.SensorToMechanismRatio" || value !== 0)
        .map(([key, value]) => [key, isGain(key) && Number.isFinite(value) ? Math.min(value as number, GAIN.max) : value]));
}

// The fields to store in a motor for new settings, keyed like "Slot0.kP". Only values that differ from
// the default are stored. Returns no fields if no setting changes, so that it is not an undo step.
export function changeConfig(config: MotorConfig = {}, next: ConfigChanges): { config?: MotorConfig } {
    if (Object.keys(DEFAULTS).every((key) => (config[key] ?? DEFAULTS[key]) === (next[key] ?? DEFAULTS[key]))) return {};
    const kept = Object.entries(next).filter(([key, value]) => (value ?? DEFAULTS[key]) !== DEFAULTS[key]);
    return { config: kept.length ? Object.fromEntries(kept) as MotorConfig : undefined };
}
