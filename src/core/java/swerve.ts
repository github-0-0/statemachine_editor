// The files of a swerve drive: its settings and substates, and the class that they build on.
import { busOf } from "../devices.ts";
import { FOLLOW_PATH, GO_TO_POINT } from "../path-substates.ts";
import * as store from "../store.ts";
import { CORNERS, type SwerveSubsystem } from "../swerve.ts";
import { changeConfig } from "../talonfx-config.ts";
import { parseTunerConstants, type TunerConstants } from "../tuner-constants.ts";
import type { Corner, FromTemplate, Motor, MotorConfig, Params, Substate } from "../types.ts";
import type { Imports, JavaClass, Unit } from "./imports.ts";
import { HEADER, createJavaFile, type JavaContext, type Report } from "./java-file.ts";
import { checkNames, needsRobotCode, settingGroups, settingsOf, symbolOf } from "./subsystems.ts";
import { SWERVE_DRIVE } from "./swerve-drive.ts";
import { isForExport } from "./tuner-file.ts";
import { call, comment, createNames, indent, number, text } from "./text.ts";

export const SWERVE_CLASS = "SwerveDrive";

// The class that the files of all drives build on.
export const swerveClass = (packageName: string) => `${HEADER}\npackage ${packageName};\n\n${SWERVE_DRIVE}`;

// A substate has params, and so do the drive and each wheel.
type WithParams = Pick<FromTemplate, "params">;
const numberOf = ({ params }: WithParams, key: string) => number(Number(params[key]));

/* ---- Constants ---- */
// Constants at the top of the file. Wheels with the same settings share one.
function createConstants() {
    const constants = new Map<string, string>(); // type and code, to the name
    const newName = createNames();
    return {
        constant(name: string, type: JavaClass, code: string) {
            const key = `${type} ${code}`;
            if (!constants.has(key)) constants.set(key, newName(name));
            return constants.get(key)!;
        },
        code: () => [...constants].map(([key, name]) => {
            const [, type, code] = /^(\S+) (.*)$/s.exec(key)!;
            const [first, ...others] = code.split("\n");
            return [`private static final ${type} ${name} = ${first}`, ...others].join("\n") + ";";
        }).join("\n"),
    };
}
type Constants = ReturnType<typeof createConstants>;

/* ---- Wheels ---- */
const isInverted = ({ config }: Pick<Motor, "config">) => config?.["MotorOutput.Inverted"] === "Clockwise_Positive";
const settingsIn = (config: MotorConfig, start: string): MotorConfig => Object.fromEntries(Object.entries(config).filter(([key]) => key.startsWith(start)));

// What Phoenix takes from the settings of a motor. It sets the others itself, such as the stator limit of a drive motor.
function motorChanges(kind: "Drive" | "Steer", motor: Motor, inFile: MotorConfig, { constant }: Constants, context: JavaContext) {
    const { config = {} } = motor;
    const name = kind.toUpperCase();
    const isChanged = (start: string) => Object.hasOwn(changeConfig(settingsIn(inFile, start), settingsIn(config, start)), "config");
    const changes: string[] = [];
    if (kind === "Steer" && !config["Slot0.kP"] && (Object.hasOwn(inFile, "Slot0.kP") || isChanged("Slot0."))) {
        context.report(motor.id, ["Slot0.kP"], `${motor.name}: enter its kP, because it cannot turn the wheel without it`);
    }
    if (isChanged("Slot0.")) {
        const gains = settingGroups(settingsIn(config, "Slot0."), context).get("Slot0") ?? `new ${context.imports.use("Slot0Configs")}()`;
        changes.push(`.with${kind}MotorGains(${constant(`${name}_GAINS`, "Slot0Configs", gains)})`);
    }
    const limits = kind === "Drive" ? "CurrentLimits.Supply" : "CurrentLimits.";
    if (isChanged(limits)) {
        changes.push(`.with${kind}MotorInitialConfigs(${constant(`${name}_SETTINGS`, "TalonFXConfiguration", settingsOf(settingsIn(config, limits), context))})`);
    }
    if (isInverted(motor) !== isInverted({ config: inFile })) changes.push(`.with${kind}MotorInverted(${isInverted(motor)})`);
    return changes;
}

// How each setting of the drive and of a wheel is written.
type Setter = readonly [key: string, method: string, code: (value: string, imports: Imports) => string];
const plain = (value: string) => value;
const COMMON_SETTERS: readonly Setter[] = [
    ["driveGearRatio", "withDriveMotorGearRatio", plain],
    ["steerGearRatio", "withSteerMotorGearRatio", plain],
    ["coupleRatio", "withCouplingGearRatio", plain],
    ["wheelRadius", "withWheelRadius", (value, imports) => imports.amount("Inches", value)],
    ["speedAt12Volts", "withSpeedAt12Volts", () => "FULL_SPEED"],
    ["slipCurrent", "withSlipCurrent", (value, imports) => imports.amount("Amps", value)],
    ["driveOutput", "withDriveMotorClosedLoopOutput", (value, imports) => `${imports.use("ClosedLoopOutputType")}.${value}`],
    ["steerOutput", "withSteerMotorClosedLoopOutput", (value, imports) => `${imports.use("ClosedLoopOutputType")}.${value}`],
    ["steerFeedback", "withFeedbackSource", (value, imports) => `${imports.use("SteerFeedbackType")}.${value}`],
];
const WHEEL_SETTERS: readonly Setter[] = [
    ["encoderInverted", "withEncoderInverted", plain],
    ["encoderOffset", "withEncoderOffset", (value, imports) => imports.amount("Rotations", value)],
    ["x", "withLocationX", (value, imports) => imports.amount("Inches", value)],
    ["y", "withLocationY", (value, imports) => imports.amount("Inches", value)],
];
// A value that the editor could not read from the file stays as the file has it.
const settingChanges = (setters: readonly Setter[], params: Params, inFile: Params, imports: Imports) =>
    setters.filter(([key]) => Object.hasOwn(inFile, key) && params[key] !== inFile[key])
        .map(([key, method, code]) => `.${method}(${code(typeof params[key] === "number" ? number(params[key]) : String(params[key]), imports)})`);

// The constants of the file, and after them only what was changed in the editor since it was loaded.
const withChanges = (constants: string, changes: readonly string[]) => [constants, ...changes.map((change) => indent(change, 2))].join("\n");

function wheelCode({ swerve }: SwerveSubsystem, corner: Corner, file: TunerConstants, constants: Constants, context: JavaContext) {
    const { imports } = context;
    const { driveMotorId, steerMotorId, encoderId, params } = swerve.modules[corner];
    const [drive, steer, encoder] = [store.getAs("motor", driveMotorId), store.getAs("motor", steerMotorId), store.getAs("sensor", encoderId)];
    if (!drive || !steer || !encoder) return []; // named as unfinished
    const inFile = file.modules[corner];
    return [
        ...(drive.port !== inFile.driveMotorPort ? [`.withDriveMotorId(${drive.port})`] : []),
        ...motorChanges("Drive", drive, inFile.driveConfig, constants, context),
        ...(steer.port !== inFile.steerMotorPort ? [`.withSteerMotorId(${steer.port})`] : []),
        ...(file.steerModel && steer.model !== file.steerModel ? [`.withSteerMotorType(${imports.use("SteerMotorArrangement")}.TalonFX_Integrated_Kraken${steer.model})`] : []),
        ...motorChanges("Steer", steer, inFile.steerConfig, constants, context),
        ...(encoder.port !== inFile.encoderPort ? [`.withEncoderId(${encoder.port})`] : []),
        ...settingChanges(WHEEL_SETTERS, params, inFile.params, imports),
        ...settingChanges(COMMON_SETTERS, swerve.params, file.params, imports),
    ];
}

/* ---- Substates ---- */
// It is never finished while the library cannot follow it.
export const isPath = ({ templateId }: Substate) => templateId === FOLLOW_PATH;

// Why the robot library cannot do what a substate says, if that is so. The robot stands still in it.
export function whyNotYetDriven({ source, templateId, params }: Substate): string | undefined {
    if (source === "custom") return undefined;
    if (templateId === FOLLOW_PATH) return "the robot library cannot load paths yet";
    if (templateId !== "swerve.drive") return undefined;
    if (!params.fieldCentric) return "the robot library only drives field-centric yet";
    return params.speed === 1 ? undefined : "the robot library only drives at full speed yet";
}

function substateCode(subsystem: SwerveSubsystem, substate: Substate, context: JavaContext) {
    const name = text(substate.name);
    if (substate.source === "custom") return `${name}, robotCode.${symbolOf(subsystem, substate, context)}(drive)`;
    const why = whyNotYetDriven(substate);
    if (why) return `drive.lockWheels(${name})`;
    const { imports } = context;
    switch (substate.templateId) {
        case "swerve.drive":
            return call(`new ${imports.use("TeleopDrive")}`, ["drive", `new ${imports.use("XboxController")}(${numberOf(substate, "controllerPort")})`, name]);
        case GO_TO_POINT: {
            const heading = `${imports.use("Rotation2d")}.fromDegrees(${numberOf(substate, "heading")})`;
            const point = `new ${imports.use("Pose2d")}(${numberOf(substate, "x")}, ${numberOf(substate, "y")}, ${heading})`;
            return call("drive.goToPoint", [name, point, `/* mirrorForRed= */ ${substate.params.mirrorForRed}`]);
        }
        case "swerve.lock_wheels":
            return `drive.lockWheels(${name})`;
        default:
            return `drive.idle(${name})`;
    }
}

// The editor gives every path of the robot project a substate. Those that no state chooses are not written.
const isChosen = ({ id }: Substate) => store.list("state").some(({ assignments = {} }) => Object.values(assignments).includes(id));
const isWritten = (substate: Substate) => !whyNotYetDriven(substate) || isChosen(substate);

// The substates that a state chooses and that the robot library cannot do yet.
export const heldSubstates = ({ substates = [] }: SwerveSubsystem) =>
    substates.filter(isChosen).flatMap((substate) => {
        const why = whyNotYetDriven(substate);
        return why ? [{ substate, why }] : [];
    });

/* ---- The file ---- */
function drivetrainCode(subsystem: SwerveSubsystem, tunerClass: string, constants: Constants, context: JavaContext) {
    const { id, name, swerve } = subsystem;
    const gyro = store.getAs("sensor", swerve.gyroId);
    if (!gyro) return ""; // named as unfinished
    if (!isForExport(swerve.tunerFile)) {
        context.report(id, [], `${name}: press Load CTRE file and choose the TunerConstants.java of Tuner X for Phoenix 27, because the Java is built on it`);
        return "";
    }
    if (gyro.deviceType !== "PIGEON3") context.report(id, ["gyroId"], `${name}: choose a Pigeon 3 as its gyro, because the robot library works with no other`);
    const file = parseTunerConstants(swerve.tunerFile);
    const canBus = busOf(gyro.canBus);
    const changes = [
        ...(canBus === busOf(file.canBus) ? [] : [`.withNetwork(${context.busName(canBus)})`]),
        ...(gyro.port === file.gyroPort ? [] : [`.withPigeonId(${gyro.port})`]),
    ];
    const wheels = CORNERS.map(({ corner }) =>
        withChanges(`${tunerClass}.${corner[0].toUpperCase()}${corner.slice(1)}`, wheelCode(subsystem, corner, file, constants, context)));
    return call(`new ${tunerClass}.TunerSwerveDrivetrain`, [withChanges(`${tunerClass}.DrivetrainConstants`, changes), ...wheels]);
}

function configCode({ swerve }: SwerveSubsystem, { imports }: JavaContext) {
    const gains = (key: string) => `new ${imports.use("PidvConstants")}(${["KP", "KI", "KD"].map((gain) => numberOf(swerve, key + gain)).join(", ")})`;
    const turnLimits = call(`new ${imports.use("TrapezoidProfile")}.Constraints`, [
        `MAX_TURN_RATE.in(${imports.unit("RadiansPerSecond")})`, `MAX_TURN_ACCELERATION.in(${imports.unit("RadiansPerSecondPerSecond")})`,
    ]);
    return call(`new ${imports.use("SwerveConfig")}`, [
        "drivetrain", "FULL_SPEED", "MAX_TURN_RATE",
        imports.amount("MetersPerSecondPerSecond", numberOf(swerve, "maxAcceleration")), "MAX_TURN_ACCELERATION",
        `// To a point\n${gains("point")}`, call(`new ${imports.use("ProfiledPidvConstants")}`, [gains("pointTurn"), turnLimits]),
        `// Along a path\n${gains("path")}`, gains("pathTurn"),
        `// What counts as there\n${imports.amount("Meters", numberOf(swerve, "pointTolerance"))}`, imports.amount("Degrees", numberOf(swerve, "headingTolerance")),
    ]);
}

function limitsCode({ swerve }: SwerveSubsystem, { imports }: JavaContext) {
    const limit = (type: "LinearVelocity" | "AngularVelocity" | "AngularAcceleration", name: string, unit: Unit, key: string) =>
        `private static final ${imports.use(type)} ${name} = ${imports.amount(unit, numberOf(swerve, key))};`;
    return [
        `${limit("LinearVelocity", "FULL_SPEED", "MetersPerSecond", "speedAt12Volts")} // at 12 volts`,
        limit("AngularVelocity", "MAX_TURN_RATE", "RotationsPerSecond", "maxTurnRate"),
        limit("AngularAcceleration", "MAX_TURN_ACCELERATION", "RotationsPerSecondPerSecond", "maxTurnAcceleration"),
    ].join("\n");
}

function addSubstateCode(subsystem: SwerveSubsystem, substate: Substate, context: JavaContext) {
    const why = whyNotYetDriven(substate);
    const note = why ? `// ${comment(substate.name)} stands still, because ${why}.\n` : "";
    return `${note}${call("drive.addSubstate", [substateCode(subsystem, substate, context)])};`;
}

// `robotCode` is the full name of the interface for robot code, and `tunerClass` the class of the file from Tuner X.
export function swerveFile(subsystem: SwerveSubsystem, packageName: string, className: string, tunerClass: string, robotCode: string, report: Report) {
    const { context, constantCode, fileCode } = createJavaFile(report);
    const { imports } = context;
    const { name, substates = [] } = subsystem;
    checkNames(subsystem, context);
    const constants = createConstants();
    const steps = [
        `${tunerClass}.TunerSwerveDrivetrain drivetrain = ${drivetrainCode(subsystem, tunerClass, constants, context)};`,
        `${imports.use("SwerveConfig")} config = ${configCode(subsystem, context)};`,
        `${SWERVE_CLASS} drive = new ${SWERVE_CLASS}(${text(name)}, config);`,
        ...substates.filter(isWritten).map((substate) => addSubstateCode(subsystem, substate, context)),
        "return drive;",
    ];
    const params = needsRobotCode(subsystem) ? `${imports.useOwn(robotCode)} robotCode` : "";
    const body = [
        [constantCode(), limitsCode(subsystem, context), constants.code()].filter(Boolean).join("\n"),
        `public static ${SWERVE_CLASS} createSubsystem(${params}) {\n${indent(steps.join("\n"))}\n}`,
        `private ${className}() {}`,
    ].join("\n\n");
    return fileCode(packageName, `/** The drivetrain, settings and substates of ${comment(name)}. */`, className, body);
}
