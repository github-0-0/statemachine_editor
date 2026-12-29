// The files of a swerve drive: its wheels, gyro and substates, and the classes that they build on.
import { busOf } from "../devices.ts";
import { FOLLOW_PATH, GO_TO_POINT } from "../path-substates.ts";
import * as store from "../store.ts";
import { CORNERS, type SwerveSubsystem } from "../swerve.ts";
import type { Corner, FromTemplate, Motor, MotorConfig, Substate } from "../types.ts";
import type { JavaClass, Unit } from "./imports.ts";
import { HEADER, createJavaFile, type JavaContext, type Report } from "./java-file.ts";
import { checkNames, needsRobotCode, settingGroups, settingsOf, symbolOf } from "./subsystems.ts";
import { SWERVE_DRIVE } from "./swerve-drive.ts";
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
const isInverted = ({ config }: Motor) => config?.["MotorOutput.Inverted"] === "Clockwise_Positive";
const settingsIn = (config: MotorConfig, start: string): MotorConfig => Object.fromEntries(Object.entries(config).filter(([key]) => key.startsWith(start)));

// The type of the constants of a wheel.
function moduleType({ imports }: JavaContext) {
    const motor = imports.use("TalonFXConfiguration");
    return `${imports.use("SwerveModuleConstants")}<${motor}, ${motor}, ${imports.use("CANcoderConfiguration")}>`;
}

// What Phoenix takes from the settings of a motor. It sets the others itself, such as the stator limit of a drive motor.
function motorSettings(kind: "Drive" | "Steer", { config = {} }: Motor, { constant }: Constants, context: JavaContext) {
    const { imports } = context;
    const name = kind.toUpperCase();
    const gains = settingGroups(settingsIn(config, "Slot0."), context).get("Slot0") ?? `new ${imports.use("Slot0Configs")}()`;
    const limits = settingsIn(config, kind === "Drive" ? "CurrentLimits.Supply" : "CurrentLimits.");
    return [
        `.with${kind}MotorGains(${constant(`${name}_GAINS`, "Slot0Configs", gains)})`,
        `.with${kind}MotorInitialConfigs(${constant(`${name}_SETTINGS`, "TalonFXConfiguration", settingsOf(limits, context))})`,
    ];
}

function wheelCode({ swerve }: Pick<SwerveSubsystem, "swerve">, corner: Corner, constants: Constants, context: JavaContext) {
    const { imports, report } = context;
    const { driveMotorId, steerMotorId, encoderId, params } = swerve.modules[corner];
    const [drive, steer, encoder] = [store.getAs("motor", driveMotorId), store.getAs("motor", steerMotorId), store.getAs("sensor", encoderId)];
    if (!drive || !steer || !encoder) return ""; // named as unfinished
    if (!steer.config?.["Slot0.kP"]) report(steer.id, ["Slot0.kP"], `${steer.name}: enter its kP, because it cannot turn the wheel without it`);
    const place = (key: "x" | "y") => imports.amount("Inches", numberOf({ params }, key));
    return ["wheel()", ...[
        `.withDriveMotorId(${drive.port})`,
        `.withDriveMotorInverted(${isInverted(drive)})`,
        ...motorSettings("Drive", drive, constants, context),
        `.withSteerMotorId(${steer.port})`,
        ...(steer.model === "X44" ? [`.withSteerMotorType(${imports.use("SteerMotorArrangement")}.TalonFX_Integrated_KrakenX44)`] : []),
        `.withSteerMotorInverted(${isInverted(steer)})`,
        ...motorSettings("Steer", steer, constants, context),
        `.withEncoderId(${encoder.port})`,
        `.withEncoderInverted(${params.encoderInverted})`,
        `.withEncoderOffset(${imports.amount("Rotations", numberOf({ params }, "encoderOffset"))})`,
        `.withLocationX(${place("x")})`,
        `.withLocationY(${place("y")})`,
    ].map((line) => indent(line, 2))].join("\n");
}

function commonCode({ swerve }: SwerveSubsystem, context: JavaContext) {
    const { imports } = context;
    const { params } = swerve;
    const amount = (unit: Unit, key: string) => imports.amount(unit, numberOf(swerve, key));
    const setters = [
        `.withDriveMotorGearRatio(${numberOf(swerve, "driveGearRatio")})`,
        `.withSteerMotorGearRatio(${numberOf(swerve, "steerGearRatio")})`,
        `.withCouplingGearRatio(${numberOf(swerve, "coupleRatio")})`,
        `.withWheelRadius(${amount("Inches", "wheelRadius")})`,
        `.withSpeedAt12Volts(FULL_SPEED)`,
        `.withSlipCurrent(${amount("Amps", "slipCurrent")})`,
        `.withDriveMotorClosedLoopOutput(${imports.use("ClosedLoopOutputType")}.${params.driveOutput})`,
        `.withSteerMotorClosedLoopOutput(${imports.use("ClosedLoopOutputType")}.${params.steerOutput})`,
        `.withEncoderInitialConfigs(new ${imports.use("CANcoderConfiguration")}())`, // Phoenix needs all three, also without a setting
        `.withFeedbackSource(${imports.use("SteerFeedbackType")}.${params.steerFeedback})`,
    ];
    const type = moduleType(context);
    return `/** What all wheels have in common. */\nprivate static ${type} wheel() {\n${indent(`return new ${type}()\n${indent(setters.join("\n"), 2)};`)}\n}`;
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
function drivetrainCode({ id, name, swerve }: SwerveSubsystem, constants: Constants, context: JavaContext) {
    const { imports, busName, report } = context;
    const gyro = store.getAs("sensor", swerve.gyroId);
    if (!gyro) return ""; // named as unfinished
    if (gyro.deviceType !== "PIGEON3") report(id, ["gyroId"], `${name}: choose a Pigeon 3 as its gyro, because the robot library works with no other`);
    const settings = [
        `new ${imports.use("SwerveDrivetrainConstants")}<${imports.use("Pigeon3Configuration")}>()`,
        `\t\t.withNetwork(${busName(busOf(gyro.canBus))})`,
        `\t\t.withPigeonType(${imports.use("PigeonArrangement")}.Pigeon3)`,
        `\t\t.withPigeonId(${gyro.port})`,
    ].join("\n");
    const wheels = CORNERS.map(({ corner, label }) => `// ${label}\n${wheelCode({ swerve }, corner, constants, context)}`);
    return call(`new ${imports.use("TunerSwerveDrivetrain")}`, [settings, ...wheels]);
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

// `robotCode` is the full name of the interface for robot code.
export function swerveFile(subsystem: SwerveSubsystem, packageName: string, className: string, robotCode: string, report: Report) {
    const { context, constantCode, fileCode } = createJavaFile(report);
    const { imports } = context;
    const { name, substates = [] } = subsystem;
    checkNames(subsystem, context);
    const constants = createConstants();
    const steps = [
        `${imports.use("TunerSwerveDrivetrain")} drivetrain = ${drivetrainCode(subsystem, constants, context)};`,
        `${imports.use("SwerveConfig")} config = ${configCode(subsystem, context)};`,
        `${SWERVE_CLASS} drive = new ${SWERVE_CLASS}(${text(name)}, config);`,
        ...substates.filter(isWritten).map((substate) => addSubstateCode(subsystem, substate, context)),
        "return drive;",
    ];
    const params = needsRobotCode(subsystem) ? `${imports.useOwn(robotCode)} robotCode` : "";
    const body = [
        [constantCode(), limitsCode(subsystem, context), constants.code()].filter(Boolean).join("\n"),
        commonCode(subsystem, context),
        `public static ${SWERVE_CLASS} createSubsystem(${params}) {\n${indent(steps.join("\n"))}\n}`,
        `private ${className}() {}`,
    ].join("\n\n");
    return fileCode(packageName, `/** The wheels, gyro and substates of ${comment(name)}. */`, className, body);
}
