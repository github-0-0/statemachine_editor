// The files of a swerve drive: its wheels, gyro and substates, and the classes that they build on.
import { busOf } from "../devices.ts";
import { FOLLOW_PATH } from "../path-substates.ts";
import * as store from "../store.ts";
import { CORNERS, type SwerveSubsystem } from "../swerve.ts";
import type { Corner, FromTemplate, Motor, MotorConfig, Substate } from "../types.ts";
import { TUNER_SWERVE_DRIVETRAIN, commandSwerveDrivetrain } from "./ctre-drivetrain.ts";
import type { JavaClass, Unit } from "./imports.ts";
import { HEADER, createJavaFile, type JavaContext, type Report } from "./java-file.ts";
import { checkNames, needsRobotCode, settingGroups, settingsOf, symbolOf } from "./subsystems.ts";
import { SWERVE_SUBSYSTEM } from "./swerve-subsystem.ts";
import { call, comment, createNames, indent, number, text } from "./text.ts";

export const SWERVE_CLASS = "SwerveSubsystem";

// The classes that the file of a drive builds on, by their names.
export function swerveClasses({ swerve }: SwerveSubsystem, packageName: string) {
    const file = (code: string) => `${HEADER}\npackage ${packageName};\n\n${code}`;
    return {
        [SWERVE_CLASS]: file(SWERVE_SUBSYSTEM),
        CommandSwerveDrivetrain: file(commandSwerveDrivetrain(numberOf(swerve, "pathPositionGain"), numberOf(swerve, "pathRotationGain"))),
        TunerSwerveDrivetrain: file(TUNER_SWERVE_DRIVETRAIN),
    };
}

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
        ...(Object.keys(limits).length
            ? [`.with${kind}MotorInitialConfigs(${constant(`${name}_SETTINGS`, "TalonFXConfiguration", settingsOf(limits, context))})`] : []),
    ];
}

function wheelCode({ swerve }: SwerveSubsystem, corner: Corner, constants: Constants, context: JavaContext) {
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
        `.withFeedbackSource(${imports.use("SteerFeedbackType")}.${params.steerFeedback})`,
    ];
    const type = moduleType(context);
    return `/** What all wheels have in common. */\nprivate static ${type} wheel() {\n${indent(`return new ${type}()\n${indent(setters.join("\n"), 2)};`)}\n}`;
}

/* ---- Substates ---- */
// An argument whose value does not say what it is for.
const named = (name: string, value: string) => `/* ${name}= */ ${value}`;

function pointCode(subsystem: SwerveSubsystem, substate: Substate & FromTemplate, { imports, report }: JavaContext) {
    const amount = (unit: Unit, key: string) => {
        if (!substate.params[key]) report(subsystem.id, [substate.id, key], `${subsystem.name}: enter a limit above 0 for ${substate.name}, or it never gets there`);
        return imports.amount(unit, numberOf(substate, key));
    };
    const heading = `${imports.use("Rotation2d")}.fromDegrees(${numberOf(substate, "heading")})`;
    return [
        `new ${imports.use("Pose2d")}(${numberOf(substate, "x")}, ${numberOf(substate, "y")}, ${heading})`,
        named("mirrorForRed", String(substate.params.mirrorForRed)),
        call(`new ${imports.use("PathConstraints")}`, [
            amount("MetersPerSecond", "maxVelocity"), amount("MetersPerSecondPerSecond", "maxAcceleration"),
            amount("DegreesPerSecond", "maxTurnRate"), amount("DegreesPerSecondPerSecond", "maxTurnAcceleration"),
        ]),
    ];
}

function substateCode(subsystem: SwerveSubsystem, substate: Substate, context: JavaContext) {
    const name = text(substate.name);
    if (substate.source === "custom") return `${name}, robotCode.${symbolOf(subsystem, substate, context)}(drive)`;
    const { params } = substate;
    const flag = (key: string) => named(key, String(params[key]));
    switch (substate.templateId) {
        case "swerve.drive":
            return call("drive.drive", [
                name, named("controllerPort", numberOf(substate, "controllerPort")), flag("fieldCentric"), named("speed", numberOf(substate, "speed")),
                context.imports.amount("RotationsPerSecond", numberOf(substate, "turnRate")), named("deadband", numberOf(substate, "deadband")),
            ]);
        case FOLLOW_PATH:
            return call("drive.followPath", [name, text(String(params.pathName)), flag("mirrorForRed"), flag("startsHere")]);
        case "swerve.go_to_point":
            return call("drive.goToPoint", [name, ...pointCode(subsystem, substate, context)]);
        case "swerve.lock_wheels":
            return `drive.lockWheels(${name})`;
        default:
            return `drive.idle(${name})`;
    }
}

// The editor gives every path of the robot project a substate. Those that no state chooses are not written, because the
// robot reads the file of each when it starts, and stops if one is gone.
const isChosen = ({ id }: Substate) => store.list("state").some(({ assignments = {} }) => Object.values(assignments).includes(id));

/* ---- The file ---- */
function drivetrainCode({ swerve }: SwerveSubsystem, { imports, busName }: JavaContext) {
    const gyro = store.getAs("sensor", swerve.gyroId);
    if (!gyro) return ""; // named as unfinished
    return `new ${imports.use("SwerveDrivetrainConstants")}().withNetwork(${busName(busOf(gyro.canBus))}).withPigeon2Id(${gyro.port})`;
}

function followingCode({ swerve }: SwerveSubsystem, { imports }: JavaContext) {
    return call(`new ${SWERVE_CLASS}.Following`, [
        named("positionGain", numberOf(swerve, "pathPositionGain")), named("rotationGain", numberOf(swerve, "pathRotationGain")),
        named("pointTolerance", numberOf(swerve, "pointTolerance")), `${imports.use("Rotation2d")}.fromDegrees(${numberOf(swerve, "headingTolerance")})`,
    ]);
}

// `robotCode` is the full name of the interface for robot code.
export function swerveFile(subsystem: SwerveSubsystem, packageName: string, className: string, robotCode: string, report: Report) {
    const { context, constantCode, fileCode } = createJavaFile(report);
    const { imports } = context;
    const { name, swerve, substates = [] } = subsystem;
    checkNames(subsystem, context);
    const constants = createConstants();
    const wheels = CORNERS.map(({ corner, label }) => `// ${label}\n${wheelCode(subsystem, corner, constants, context)}`);
    const creation = call(`new ${SWERVE_CLASS}`, [text(name), "FULL_SPEED", followingCode(subsystem, context), drivetrainCode(subsystem, context), ...wheels]);
    const steps = [
        `${SWERVE_CLASS} drive = ${creation};`,
        ...substates.filter((substate) => substate.templateId !== FOLLOW_PATH || isChosen(substate)).map((substate) => `${call("drive.addSubstate", [substateCode(subsystem, substate, context)])};`),
        "return drive;",
    ];
    const linearVelocity = imports.use("LinearVelocity");
    const params = needsRobotCode(subsystem) ? `${imports.useOwn(robotCode)} robotCode` : "";
    const body = [
        [constantCode(), `private static final ${linearVelocity} FULL_SPEED = ${imports.amount("MetersPerSecond", numberOf(swerve, "speedAt12Volts"))}; // at 12 volts`, constants.code()].filter(Boolean).join("\n"),
        commonCode(subsystem, context),
        `public static ${SWERVE_CLASS} createSubsystem(${params}) {\n${indent(steps.join("\n"))}\n}`,
        `private ${className}() {}`,
    ].join("\n\n");
    return fileCode(packageName, `/** The wheels, gyro and substates of ${comment(name)}. */`, className, body);
}
