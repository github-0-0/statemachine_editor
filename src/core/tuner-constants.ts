// Reads the TunerConstants.java that the swerve generator of CTRE's Tuner X writes. Pure: it never touches the store.
// It finds each constant by its name, so it does not matter what else the file has.
import { isPort } from "./devices.ts";
import { inRange, isParamValue, type Limits, type Param } from "./registry.ts";
import { CORNERS, MODULE_SETTINGS, SWERVE_SETTINGS } from "./swerve.ts";
import { TALON_FX_CONFIG_SCHEMA } from "./talonfx-config.ts";
import type { Corner, MotorConfig, Params } from "./types.ts";

export interface TunerModule {
    readonly driveMotorPort: number;
    readonly steerMotorPort: number;
    readonly encoderPort: number;
    readonly driveConfig: MotorConfig;
    readonly steerConfig: MotorConfig;
    readonly params: Params;
}
export interface TunerConstants {
    readonly canBus: string;
    readonly gyroPort: number;
    readonly params: Params;
    readonly modules: Readonly<Record<Corner, TunerModule>>;
}

// How much one of each unit is, in the unit that the editor uses.
type Units = Readonly<Record<string, number>>;
const INCHES: Units = { Inches: 1, Feet: 12, Meters: 1 / 0.0254, Centimeters: 1 / 2.54, Millimeters: 1 / 25.4 };
const ROTATIONS: Units = { Rotations: 1, Degrees: 1 / 360, Radians: 1 / (2 * Math.PI) };
const METERS_PER_SECOND: Units = { MetersPerSecond: 1, FeetPerSecond: 0.3048, InchesPerSecond: 0.0254 };
const AMPS: Units = { Amps: 1 };
const NO_UNIT: Units = {};

const COMMENT_OR_TEXT = /"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g;
const withoutComments = (java: string) => java.replace(COMMENT_OR_TEXT, (found) => (found.startsWith('"') ? found : " "));

// Numbers with * and / between them, such as "20.75 / 2".
function calculate(text: string) {
    const [first, ...others] = text.replace(/[()\s]/g, "").split(/(?=[*/])/);
    return others.reduce((result, part) => (part[0] === "*" ? result * toNumber(part.slice(1)) : result / toNumber(part.slice(1))), toNumber(first));
}
const toNumber = (text: string) => (/^[-+]?[\d.]+(e[-+]?\d+)?[df]?$/i.test(text) ? Number(text.replace(/[df]$/i, "")) : NaN);

// Reads the values of the constants of a file, and throws a message that names one that is missing or not understood.
function readerOf(java: string) {
    const constants = new Map([...withoutComments(java).matchAll(/\b(\w+)\s*=\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));

    function textOf(name: string): string {
        const value = constants.get(name);
        if (value === undefined) throw new Error(`${name} is missing.`);
        return constants.has(value) && value !== name ? textOf(value) : value;
    }
    const notUnderstood = (name: string) => new Error(`${name} is "${textOf(name)}", which the editor does not understand.`);

    function number(name: string, units: Units = NO_UNIT) {
        const [, unit, amount] = /^(?:Units\.)?(\w+)\.of\((.+)\)$/s.exec(textOf(name)) ?? [];
        const size = unit === undefined ? 1 : units[unit];
        const value = calculate(amount ?? textOf(name)) * size;
        if (!Number.isFinite(value)) throw notUnderstood(name);
        return size === 1 ? value : Number(value.toFixed(6)); // converting leaves rounding errors
    }
    function boolean(name: string) {
        const text = textOf(name);
        if (text !== "true" && text !== "false") throw notUnderstood(name);
        return text === "true";
    }
    function port(name: string) {
        const value = number(name);
        if (!isPort(value)) throw new Error(`${name} is ${value}, which is not a CAN ID from 0 to 62.`);
        return value;
    }
    // The last part of an enum value, such as "Voltage" of ClosedLoopOutputType.Voltage.
    const choice = (name: string) => textOf(name).split(".").at(-1)!;
    // new CANBus("canivore", "./logs/example.hoot")
    const canBus = (name: string) => /"([^"]*)"/.exec(textOf(name))?.[1] || "rio";
    return { has: (name: string) => constants.has(name), textOf, number, boolean, port, choice, canBus };
}
type Reader = ReturnType<typeof readerOf>;

// new Slot0Configs().withKP(100).withStaticFeedforwardSign(StaticFeedforwardSignValue.UseClosedLoopSign)
function readGains({ textOf }: Reader, name: string): MotorConfig {
    const calls = new Map([...textOf(name).matchAll(/\.with(\w+)\(((?:[^()]|\([^()]*\))*)\)/g)].map(([, setting, value]) => [setting.toLowerCase(), value.trim()]));
    return Object.fromEntries(TALON_FX_CONFIG_SCHEMA.Slot0.flatMap(([setting, , allowed]) => {
        const text = calls.get(setting.toLowerCase());
        if (text === undefined) return [];
        const value = Array.isArray(allowed) ? text.split(".").at(-1)! : calculate(text);
        const isAllowed = Array.isArray(allowed) ? allowed.includes(value) : inRange(value, allowed as Limits);
        if (!isAllowed) throw new Error(`${setting} of ${name} is "${text}", which the editor does not understand.`);
        return [[`Slot0.${setting}`, value]];
    }));
}

// Phoenix always lets the motors of a swerve drive brake.
const motorConfig = (gains: MotorConfig, isInverted: boolean): MotorConfig => ({
    ...gains, "MotorOutput.NeutralMode": "Brake", "MotorOutput.Inverted": isInverted ? "Clockwise_Positive" : "CounterClockwise_Positive",
});

function checkParams(schema: readonly Param[], params: Params, place = "") {
    for (const param of schema) {
        const [key, label] = param;
        if (!isParamValue(param, params[key])) throw new Error(`${place}${label} cannot be ${params[key]}.`);
    }
    return params;
}

function readDriveSettings({ number, choice }: Reader): Params {
    return checkParams(SWERVE_SETTINGS, {
        driveGearRatio: number("kDriveGearRatio"),
        steerGearRatio: number("kSteerGearRatio"),
        coupleRatio: number("kCoupleRatio"),
        wheelRadius: number("kWheelRadius", INCHES),
        speedAt12Volts: number("kSpeedAt12Volts", METERS_PER_SECOND),
        slipCurrent: number("kSlipCurrent", AMPS),
        driveOutput: choice("kDriveClosedLoopOutput"),
        steerOutput: choice("kSteerClosedLoopOutput"),
        steerFeedback: choice("kSteerFeedbackType"),
    });
}

function checkFile(java: string, { has, choice }: Reader) {
    if (java.trimStart().startsWith("{")) throw new Error("Choose the TunerConstants.java that Tuner X generates, not its project file.");
    if (has("kFrontLeftXPosInches")) throw new Error("It is from Tuner X of 2024. Generate it again with a newer one.");
    if (!has("kFrontLeftDriveMotorId")) throw new Error("It is not a TunerConstants.java of the swerve generator in Tuner X.");
    for (const name of ["kDriveMotorType", "kSteerMotorType"]) {
        if (has(name) && choice(name) !== "TalonFX_Integrated") throw new Error(`${name} is ${choice(name)}. The editor knows only motors with a TalonFX.`);
    }
}

export function parseTunerConstants(java: string): TunerConstants {
    const reader = readerOf(java);
    checkFile(java, reader);
    const { number, boolean, port, canBus } = reader;
    const [driveGains, steerGains] = [readGains(reader, "driveGains"), readGains(reader, "steerGains")];

    const moduleAt = (name: string, isLeft: boolean, label: string): TunerModule => ({
        driveMotorPort: port(`k${name}DriveMotorId`),
        steerMotorPort: port(`k${name}SteerMotorId`),
        encoderPort: port(`k${name}EncoderId`),
        driveConfig: motorConfig(driveGains, boolean(isLeft ? "kInvertLeftSide" : "kInvertRightSide")),
        steerConfig: motorConfig(steerGains, boolean(`k${name}SteerMotorInverted`)),
        params: checkParams(MODULE_SETTINGS, {
            x: number(`k${name}XPos`, INCHES),
            y: number(`k${name}YPos`, INCHES),
            encoderOffset: number(`k${name}EncoderOffset`, ROTATIONS),
            encoderInverted: boolean(`k${name}EncoderInverted`),
        }, `${label}: `),
    });
    const modules = CORNERS.map(({ corner, label, left }) => [corner, moduleAt(corner[0].toUpperCase() + corner.slice(1), left === 1, label)]);
    return {
        canBus: canBus("kCANBus"), gyroPort: port("kPigeonId"), params: readDriveSettings(reader),
        modules: Object.fromEntries(modules),
    };
}
