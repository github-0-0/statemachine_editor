// Substate and trigger templates. Each param is [key, label, type, default, limits].
// "sensor", "subsystem" and "machine" params hold an entity ID.
// A "button" or "color" param holds one of its CHOICES.
// Limits are { min, max, integer, notZero }, or for a sensor the device types that fit.
import type { DeviceType, Params, ParamValue } from "./types.ts";

export interface Limits {
    readonly min?: number;
    readonly max?: number;
    readonly integer?: boolean;
    readonly notZero?: boolean;
}
type ParamOf<Type, Value, Extra = undefined> = readonly [key: string, label: string, type: Type, fallback: Value, limits?: Extra];
export type Param = ParamOf<"number", number, Limits> | ParamOf<"boolean", boolean> | ParamOf<"button" | "color", string>
    | ParamOf<"sensor", string, readonly DeviceType[]> | ParamOf<"subsystem" | "machine", string>;
export interface Template {
    readonly label: string;
    readonly params: readonly Param[];
    readonly hint?: string;
}

const NOT_NEGATIVE: Limits = { min: 0 };

// Names, defaults and units follow the Phoenix 6 26.3.1 control requests.
// "position" and "velocity" are shown in the subsystem's unit basis.
const setpoint = (unit: string, limits?: Limits): Param => ["setpoint", `Setpoint (${unit})`, "number", 0, limits];
const FOC: Param = ["enableFOC", "Enable FOC", "boolean", true];
const closedLoop = (unit: string): Param[] => [
    ["feedforward", `Feedforward (${unit})`, "number", 0],
    ["slot", "Gain slot", "number", 0, { min: 0, max: 2, integer: true }],
];

export const SUBSTATE_TEMPLATES: Readonly<Record<string, Template>> = {
    "talonfx.neutral": { label: "Neutral", params: [] },
    "talonfx.duty_cycle": { label: "Duty cycle", params: [setpoint("-1 to 1", { min: -1, max: 1 }), FOC] },
    "talonfx.voltage": { label: "Voltage", params: [setpoint("V"), FOC] },
    "talonfx.torque_current_foc": { label: "Torque current (FOC)", params: [setpoint("A")] },
    "talonfx.velocity_voltage": { label: "Velocity (voltage)", params: [setpoint("velocity"), FOC, ...closedLoop("V")] },
    "talonfx.velocity_torque_current_foc": { label: "Velocity (torque current FOC)", params: [setpoint("velocity"), ...closedLoop("A")] },
    "talonfx.velocity_motion_magic": { label: "Velocity (Motion Magic)", params: [setpoint("velocity"), FOC, ...closedLoop("V")] },
    "talonfx.velocity_motion_magic_torque_current_foc": {
        label: "Velocity (Motion Magic, torque current FOC)", params: [setpoint("velocity"), ...closedLoop("A")] },
    "talonfx.position_voltage": { label: "Position (voltage)", params: [setpoint("position"), FOC, ...closedLoop("V")] },
    "talonfx.position_torque_current_foc": { label: "Position (torque current FOC)", params: [setpoint("position"), ...closedLoop("A")] },
    "talonfx.position_motion_magic": { label: "Position (Motion Magic)", params: [setpoint("position"), FOC, ...closedLoop("V")] },
    "talonfx.position_motion_magic_torque_current_foc": {
        label: "Position (Motion Magic, torque current FOC)", params: [setpoint("position"), ...closedLoop("A")] },
    "talonfx.position_motion_magic_expo": { label: "Position (Motion Magic Expo)", params: [setpoint("position"), FOC, ...closedLoop("V")] },
    "talonfx.position_motion_magic_expo_torque_current_foc": {
        label: "Position (Motion Magic Expo, torque current FOC)", params: [setpoint("position"), ...closedLoop("A")] },
};

// The buttons of an Xbox controller, by their names in WPILib.
const BUTTONS: Readonly<Record<string, string>> = {
    a: "A", b: "B", x: "X", y: "Y",
    leftBumper: "Left bumper", rightBumper: "Right bumper", leftTrigger: "Left trigger", rightTrigger: "Right trigger",
    leftStick: "Left stick pressed", rightStick: "Right stick pressed", back: "Back", start: "Start",
    povUp: "D-pad up", povDown: "D-pad down", povLeft: "D-pad left", povRight: "D-pad right",
};

// What a color sensor can tell apart. Their hues are 0, 30, 60, 120, 220 and 280 degrees.
const COLORS: Readonly<Record<string, string>> = {
    red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", purple: "Purple",
};

// The values and labels of each type of param that is chosen from a fixed list.
const CHOICES: Readonly<Record<string, Readonly<Record<string, string>>>> = { button: BUTTONS, color: COLORS };
export const choicesOf = (type: Param[2]) => (Object.hasOwn(CHOICES, type) ? CHOICES[type] : undefined);

export const TRIGGER_TEMPLATES: Readonly<Record<string, Template>> = {
    button: { label: "Controller button", params: [
        ["controllerPort", "Controller port", "number", 0, { min: 0, max: 5, integer: true }], ["buttonName", "Button", "button", "a"],
        ["debounceSec", "Debounce (s)", "number", 0, NOT_NEGATIVE]] },
    beam_break: { label: "Beam break", params: [
        ["sensorId", "Sensor", "sensor", "", ["DIO_DIGITAL_INPUT", "CANRANGE"]], ["inverted", "Sensor inverted", "boolean", false]] },
    object_near: { label: "Object near", params: [
        ["sensorId", "Sensor", "sensor", "", ["CANRANGE"]], ["maxDistM", "Max distance (m)", "number", 0.1, NOT_NEGATIVE],
        ["debounceSec", "Debounce (s)", "number", 0, NOT_NEGATIVE]] },
    color_seen: { label: "Color seen", params: [
        ["sensorId", "Sensor", "sensor", "", ["CANANDCOLOR"]], ["color", "Color", "color", "red"],
        ["hueTolDeg", "Hue tolerance (deg)", "number", 15, { min: 0, max: 180 }], ["debounceSec", "Debounce (s)", "number", 0, NOT_NEGATIVE]] },
    at_setpoint: { label: "At setpoint", params: [
        ["subsystemId", "Subsystem", "subsystem", ""], ["tolerance", "Tolerance", "number", 0, NOT_NEGATIVE],
        ["holdTimeSec", "Hold (s)", "number", 0, NOT_NEGATIVE]] },
    current_spike: { label: "Current spike", params: [
        ["subsystemId", "Subsystem", "subsystem", ""], ["thresholdAmps", "Threshold (A)", "number", 40, NOT_NEGATIVE],
        ["debounceSec", "Debounce (s)", "number", 0, NOT_NEGATIVE]] },
    timer_elapsed: { label: "Timer elapsed", params: [["durationSec", "Duration (s)", "number", 1, NOT_NEGATIVE]] },
    vision_aligned: { label: "Vision aligned", params: [
        ["sensorId", "Camera", "sensor", "", ["VISION"]], ["maxDistM", "Max distance (m)", "number", 3, NOT_NEGATIVE],
        ["yawTolDeg", "Yaw tolerance (deg)", "number", 2, NOT_NEGATIVE]] },
    arrived: { label: "Arrived", params: [["machineId", "State machine", "machine", ""]] },
    decision: { label: "Decision", params: [], hint: "The state machine turns this on when the way to its target leads through it." },
};

export const inRange = (value: unknown, { min = -Infinity, max = Infinity, integer = false, notZero = false }: Limits = {}) =>
    isFiniteNumber(value) && value >= min && value <= max && (!integer || Number.isInteger(value)) && !(notZero && value === 0);

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

export function isParamValue([, , type, , limits]: Param, value: unknown) {
    if (type === "number") return inRange(value, limits);
    return typeof value === (type === "boolean" ? "boolean" : "string");
}

// Default values for a template. Values from a previous template are kept where
// the parameter means the same thing, including its unit.
export function defaultParams(template: Template | undefined, previous?: Template, values: Params = {}): Record<string, ParamValue> {
    return Object.fromEntries((template?.params ?? []).map(([key, label, , fallback]) => {
        const same = previous?.params?.some(([k, l]) => k === key && l === label);
        return [key, same ? values[key] ?? fallback : fallback];
    }));
}
