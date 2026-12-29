// Reads the TunerConstants.java that the swerve generator of CTRE's Tuner X writes. Pure: it never touches the store.
// It finds each constant by its name, so it does not matter what else the file has, or what the class is called.
// Teams edit these files. So a gain or setting that cannot be worked out is left out and named, and only a device that is
// not clear refuses the file.
import { isPort } from "./devices.ts";
import { numberIn } from "./java-numbers.ts";
import { isParamValue, type Param } from "./registry.ts";
import { CORNERS, DRIVETRAIN_SETTINGS, MODULE_SETTINGS } from "./swerve.ts";
import { TALON_FX_CONFIG_SCHEMA, fits, isChoice, type ConfigField } from "./talonfx-config.ts";
import type { Corner, DeviceType, MotorConfig, MotorModel, Params, ParamValue } from "./types.ts";

export interface TunerModule {
    readonly driveMotorPort: number;
    readonly steerMotorPort: number;
    readonly encoderPort: number;
    readonly driveConfig: MotorConfig;
    readonly steerConfig: MotorConfig;
    readonly params: Params;
}
export interface TunerConstants {
    readonly java: string; // the file itself
    readonly canBus: string;
    readonly gyroPort: number;
    readonly gyroType: DeviceType;
    readonly driveModel?: MotorModel; // only newer files have it
    readonly steerModel?: MotorModel;
    readonly params: Params;
    readonly modules: Readonly<Record<Corner, TunerModule>>;
    readonly skipped: readonly string[]; // the names of the gains and settings that could not be read
}

const COMMENT_OR_TEXT = /"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g;
const withoutComments = (java: string) => java.replace(COMMENT_OR_TEXT, (found) => (found.startsWith('"') ? found : " "));

// Reads the values of the constants of a file, and throws a message that names one that is missing or not understood.
function readerOf(java: string) {
    const constants = new Map([...withoutComments(java).matchAll(/\b(\w+)\s*=\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));

    function textOf(name: string): string {
        const value = constants.get(name);
        if (value === undefined) throw new Error(`${name} is missing.`);
        return constants.has(value) && value !== name ? textOf(value) : value;
    }
    const notUnderstood = (name: string) => new Error(`${name} is "${textOf(name)}", which the editor does not understand.`);

    function number(name: string, unit?: string) {
        const value = numberIn(textOf(name), (other) => constants.get(other), unit);
        if (value === null) throw notUnderstood(name);
        return value;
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
    // new CANBus("canivore", "./logs/example.hoot"), or without a name for the roboRIO's bus
    function canBus(name: string) {
        const [, argument] = /\(\s*([^,)]*)/.exec(textOf(name)) ?? [];
        const text = constants.get(argument) ?? argument;
        if (text === "") return "rio";
        const [, bus] = /^"([^"]*)"$/.exec(text ?? "") ?? [];
        if (bus === undefined) throw notUnderstood(name);
        return bus || "rio";
    }
    const calculate = (code: string, unit?: string) => numberIn(code, (name) => constants.get(name), unit);
    // The code itself, or that of the constant that it names.
    const resolve = (code: string) => (constants.has(code) ? textOf(code) : code);
    return { has: (name: string) => constants.has(name), textOf, number, boolean, port, choice, canBus, calculate, resolve };
}
type Reader = ReturnType<typeof readerOf>;

// The calls in new Slot0Configs().withKP(100).withKV(kV * (1 + 0.1)): the name of each setting, in lower case, and its code.
function callsIn(code: string) {
    const calls = new Map<string, string>();
    const call = /\.with(\w+)\(/g;
    for (let match = call.exec(code); match; match = call.exec(code)) {
        const start = call.lastIndex;
        let end = start;
        for (let depth = 1; end < code.length; end++) {
            if (code[end] === "(") depth++;
            else if (code[end] === ")" && --depth === 0) break;
        }
        calls.set(match[1].toLowerCase(), code.slice(start, end).trim());
        call.lastIndex = end; // calls inside this one do not count
    }
    return calls;
}

// Reads one group of TalonFX settings. Those that the file does not mention have their default.
function readGroup({ calculate, resolve }: Reader, group: string, code: string, source: string, skipped: string[]): MotorConfig {
    const calls = callsIn(code);
    function valueOf(text: string, [, fallback, allowed]: ConfigField) {
        if (typeof fallback === "boolean") return { true: true, false: false }[resolve(text)];
        return isChoice(allowed) ? text.split(".").at(-1) : calculate(text) ?? calculate(text, "Amps");
    }
    return Object.fromEntries(TALON_FX_CONFIG_SCHEMA[group].flatMap((configField) => {
        const [setting, fallback, allowed] = configField;
        const text = calls.get(setting.toLowerCase());
        const value = text === undefined ? fallback : valueOf(text, configField);
        if (fits(allowed, value)) return [[`${group}.${setting}`, value]];
        skipped.push(`${setting} of ${source}`);
        return [];
    }));
}

function readGains(reader: Reader, name: string, skipped: string[]): MotorConfig {
    const code = reader.resolve(name);
    if (code.startsWith("new Slot0Configs()")) return readGroup(reader, "Slot0", code, name, skipped);
    skipped.push(name);
    return {};
}

// new TalonFXConfiguration().withCurrentLimits(new CurrentLimitsConfigs().withStatorCurrentLimit(Amps.of(60)))
function readCurrentLimits(reader: Reader, name: string, skipped: string[]): MotorConfig {
    const code = reader.resolve(name);
    const limits = reader.resolve(callsIn(code).get("currentlimits") ?? "new CurrentLimitsConfigs()");
    if (code.startsWith("new TalonFXConfiguration()") && limits.startsWith("new CurrentLimitsConfigs()")) {
        return readGroup(reader, "CurrentLimits", limits, name, skipped);
    }
    skipped.push(`the current limits of ${name}`);
    return {};
}

// Phoenix limits the stator current of drive motors to the slip current, whatever the file says.
const withoutStatorLimit = (config: MotorConfig) =>
    Object.fromEntries(Object.entries(config).filter(([key]) => !key.startsWith("CurrentLimits.Stator")));

// Phoenix always lets the motors of a swerve drive brake.
const motorConfig = (config: MotorConfig, isInverted: boolean): MotorConfig => ({
    ...config, "MotorOutput.NeutralMode": "Brake", "MotorOutput.Inverted": isInverted ? "Clockwise_Positive" : "CounterClockwise_Positive",
});

// Reads the settings of `schema` that can be worked out.
function readParams(schema: readonly Param[], readers: Readonly<Record<string, readonly [name: string, read: (name: string) => ParamValue]>>, skipped: string[]): Params {
    return Object.fromEntries(schema.flatMap((param) => {
        const [key] = param;
        const [name, read] = readers[key];
        try {
            const value = read(name);
            if (isParamValue(param, value)) return [[key, value]];
        } catch {
            // it is missing or not understood
        }
        skipped.push(name);
        return [];
    }));
}

function readDriveSettings({ number, choice }: Reader, skipped: string[]) {
    return readParams(DRIVETRAIN_SETTINGS, {
        driveGearRatio: ["kDriveGearRatio", number],
        steerGearRatio: ["kSteerGearRatio", number],
        coupleRatio: ["kCoupleRatio", number],
        wheelRadius: ["kWheelRadius", (name) => number(name, "Inches")],
        speedAt12Volts: ["kSpeedAt12Volts", (name) => number(name, "MetersPerSecond")],
        slipCurrent: ["kSlipCurrent", (name) => number(name, "Amps")],
        driveOutput: ["kDriveClosedLoopOutput", choice],
        steerOutput: ["kSteerClosedLoopOutput", choice],
        steerFeedback: ["kSteerFeedbackType", choice],
    }, skipped);
}

function readModuleSettings({ number, boolean }: Reader, name: string, skipped: string[]) {
    return readParams(MODULE_SETTINGS, {
        x: [`k${name}XPos`, (constant) => number(constant, "Inches")],
        y: [`k${name}YPos`, (constant) => number(constant, "Inches")],
        encoderOffset: [`k${name}EncoderOffset`, (constant) => number(constant, "Rotations")],
        encoderInverted: [`k${name}EncoderInverted`, boolean],
    }, skipped);
}

// Such as "X44" of SteerMotorArrangement.TalonFX_Integrated_KrakenX44. Before Phoenix 27, a file did not say.
const modelIn = ({ has, choice }: Reader, name: string) => (has(name) ? /_Kraken(X60|X44)$/.exec(choice(name))?.[1] as MotorModel | undefined : undefined);

function checkFile(java: string, { has, choice }: Reader) {
    if (java.trimStart().startsWith("{")) throw new Error("Choose the TunerConstants.java that Tuner X generates, not its project file.");
    if (has("kFrontLeftXPosInches")) throw new Error("It is from Tuner X of 2024. Generate it again with a newer one.");
    if (!has("kFrontLeftDriveMotorId")) throw new Error("It does not have the constants that the swerve generator of Tuner X writes, such as kFrontLeftDriveMotorId.");
    for (const name of ["kDriveMotorType", "kSteerMotorType"]) {
        if (has(name) && !choice(name).startsWith("TalonFX_Integrated")) throw new Error(`${name} is ${choice(name)}. The editor knows only motors with a TalonFX.`);
    }
}

export function parseTunerConstants(java: string): TunerConstants {
    const reader = readerOf(java);
    checkFile(java, reader);
    const { boolean, port, canBus } = reader;
    const skipped: string[] = [];
    const settingsOf = (kind: "drive" | "steer") =>
        ({ ...readGains(reader, `${kind}Gains`, skipped), ...readCurrentLimits(reader, `${kind}InitialConfigs`, skipped) });
    const driveSettings = withoutStatorLimit(settingsOf("drive"));
    const steerSettings = settingsOf("steer");

    const moduleAt = (name: string, isLeft: boolean): TunerModule => ({
        driveMotorPort: port(`k${name}DriveMotorId`),
        steerMotorPort: port(`k${name}SteerMotorId`),
        encoderPort: port(`k${name}EncoderId`),
        driveConfig: motorConfig(driveSettings, boolean(isLeft ? "kInvertLeftSide" : "kInvertRightSide")),
        steerConfig: motorConfig(steerSettings, boolean(`k${name}SteerMotorInverted`)),
        params: readModuleSettings(reader, name, skipped),
    });
    const modules = CORNERS.map(({ corner, left }) => [corner, moduleAt(corner[0].toUpperCase() + corner.slice(1), left === 1)]);
    return {
        java, canBus: canBus("kCANBus"), gyroPort: port("kPigeonId"),
        gyroType: /\bPigeon3/.test(withoutComments(java)) ? "PIGEON3" : "PIGEON2",
        driveModel: modelIn(reader, "kDriveMotorType"), steerModel: modelIn(reader, "kSteerMotorType"), params: readDriveSettings(reader, skipped),
        modules: Object.fromEntries(modules), skipped,
    };
}
