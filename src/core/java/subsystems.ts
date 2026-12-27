// The file of a motor subsystem: its config for MechanismConfigs of the robot library.
import { UNIT_BASES } from "../../preview/pose.ts";
import { busOf } from "../devices.ts";
import { MECHANISMS } from "../simulation.ts";
import * as store from "../store.ts";
import type { MechanismType, Motor, MotorConfig, MotorModel, Params, Substate, Subsystem, UnitBasis } from "../types.ts";
import type { JavaClass, Unit } from "./imports.ts";
import { createJavaFile, type JavaContext, type Report } from "./java-file.ts";
import { call, comment, indent, isMethodName, number, text } from "./text.ts";

/* ---- Control modes ---- */
type Measured = "position" | "velocity";
// The ControlMode of each template, and what its setpoint is, if it is something to reach.
const MODES: Readonly<Record<string, readonly [mode: string, measured?: Measured]>> = {
    "talonfx.neutral": ["NEUTRAL"],
    "talonfx.duty_cycle": ["DUTY_CYCLE"],
    "talonfx.voltage": ["VOLTAGE"],
    "talonfx.torque_current_foc": ["CURRENT"],
    "talonfx.position_voltage": ["POSITION_VOLTAGE", "position"],
    "talonfx.position_motion_magic": ["POSITION_VOLTAGE_TRAPEZOIDAL", "position"],
    "talonfx.position_motion_magic_expo": ["POSITION_VOLTAGE_EXPONENTIAL", "position"],
    "talonfx.position_torque_current_foc": ["POSITION_CURRENT", "position"],
    "talonfx.position_motion_magic_torque_current_foc": ["POSITION_CURRENT_TRAPEZOIDAL", "position"],
    "talonfx.position_motion_magic_expo_torque_current_foc": ["POSITION_CURRENT_EXPONENTIAL", "position"],
    "talonfx.velocity_voltage": ["VELOCITY_VOLTAGE", "velocity"],
    "talonfx.velocity_motion_magic": ["VELOCITY_VOLTAGE_TRAPEZOIDAL", "velocity"],
    "talonfx.velocity_torque_current_foc": ["VELOCITY_CURRENT", "velocity"],
    "talonfx.velocity_motion_magic_torque_current_foc": ["VELOCITY_CURRENT_TRAPEZOIDAL", "velocity"],
};

// Whether a substate has a position or velocity to reach. Custom code and the other templates have none.
export const measuredBy = ({ templateId }: Substate): Measured | undefined => MODES[templateId!]?.[1];

/* ---- Units ---- */
const LINEAR: readonly UnitBasis[] = ["m", "cm", "in"];
export const unitBasisOf = ({ unitBasis }: Subsystem): UnitBasis => (UNIT_BASES.includes(unitBasis!) ? unitBasis! : "rot");

const sprocketRadius = ({ simulation }: Subsystem, { imports }: JavaContext) =>
    (simulation?.mechanism === "elevator" ? imports.amount("Inches", number(Number(simulation.params.sprocketRadius))) : "null");

// Whether the motor is this close to what it was told to reach.
export function isNear(subsystem: Subsystem, field: string, measured: Measured, tolerance: number, context: JavaContext) {
    const units = `${context.imports.use("UnitBasis")}.${unitBasisOf(subsystem).toUpperCase()}`;
    const convert = measured === "position" ? "toAngle" : "toVelocity";
    return `${field}.motor.${measured}IsNear(${units}.${convert}(${number(tolerance)}, ${sprocketRadius(subsystem, context)}))`;
}

/* ---- Motors ---- */
const MODELS: Readonly<Record<MotorModel, string>> = { X60: "KRAKEN_X60", X44: "KRAKEN_X44" };
// The class of each setting that is chosen from a list.
const SETTING_CLASSES: Readonly<Record<string, JavaClass>> = {
    Inverted: "InvertedValue", NeutralMode: "NeutralModeValue", GravityType: "GravityTypeValue",
    StaticFeedforwardSign: "StaticFeedforwardSignValue", GainSchedBehavior: "GainSchedBehaviorValue",
};

// The settings as one configs object for each group, such as new Slot0Configs().withKP(1).
export function settingGroups(config: MotorConfig, { imports }: JavaContext): Map<string, string> {
    const groups = new Map<string, string[]>();
    for (const [key, value] of Object.entries(config)) {
        const [group, name] = key.split(".");
        const java = typeof value === "number" ? number(value)
            : typeof value === "string" ? `${imports.use(SETTING_CLASSES[name])}.${value}` : String(value);
        const setter = `.with${name[0].toUpperCase()}${name.slice(1)}(${java})`;
        groups.set(group, [...(groups.get(group) ?? []), setter]);
    }
    return new Map([...groups].map(([group, setters]) =>
        [group, `new ${imports.use(`${group}Configs` as JavaClass)}()${setters.length > 1 ? `\n${indent(setters.join("\n"), 2)}` : setters[0]}`]));
}

export function settingsOf(config: MotorConfig, context: JavaContext) {
    const groups = [...settingGroups(config, context)].map(([group, code]) => indent(call(`.with${group}`, [code]), 2));
    return [`new ${context.imports.use("TalonFXConfiguration")}()`, ...groups].join("\n");
}

function motorCode({ name, model, port, canBus }: Motor, config: MotorConfig, context: JavaContext) {
    const { imports } = context;
    return call(`new ${imports.use("MotorConfig")}`, [
        text(name), `${imports.use("MotorModel")}.${MODELS[model]}`, String(port), context.busName(busOf(canBus)), settingsOf(config, context),
    ]);
}

function followersOf({ id, name, followers = [] }: Subsystem, leader: Motor, context: JavaContext) {
    return followers.flatMap(({ id: followerId, motorId, motorAlignment }) => {
        const motor = store.getAs("motor", motorId);
        if (!motor) return []; // named as unfinished
        // The editor lets "*" stand for any CANivore, but the library compares the names.
        if (busOf(motor.canBus) !== busOf(leader.canBus)) {
            context.report(id, [followerId, "motorId"], `${name}: give ${motor.name} the same CAN bus name as its leader ${leader.name}`);
        }
        return [call(".withFollower", [motorCode(motor, {}, context), `${context.imports.use("MotorAlignmentValue")}.${motorAlignment}`])];
    });
}

/* ---- Substates ---- */
// The name of the method in robot code that makes the state of a custom substate.
export function symbolOf({ id: subsystemId, name }: Subsystem, { id, name: substateName, symbol = "" }: Substate, { report }: JavaContext) {
    if (!isMethodName(symbol.trim())) report(subsystemId, [id, "symbol"], `${name}: enter a Java name for the symbol of ${substateName}, such as wiggle`);
    return symbol.trim();
}

export function checkNames({ id, name, substates = [] }: Subsystem, { report }: JavaContext) {
    const repeated = substates.find((substate, i) => substates.findIndex((other) => other.name === substate.name) < i);
    if (repeated) report(id, [repeated.id], `${name} has two substates called ${repeated.name}`);
}

function substateCode(subsystem: Subsystem, substate: Substate, context: JavaContext) {
    const { imports } = context;
    const { id, name } = substate;
    const config = imports.use("SubstateConfig");
    const report = (key: string, problem: string) => context.report(subsystem.id, [id, key], `${subsystem.name}: ${problem}`);
    if (substate.source === "custom") return `${config}.custom(${text(name)}, robotCode::${symbolOf(subsystem, substate, context)})`;
    const [mode] = MODES[substate.templateId];
    if (mode === "NEUTRAL") return `${config}.neutral(${text(name)})`;
    const { setpoint, enableFOC = true, feedforward = 0, slot = 0 } = substate.params;
    if (slot !== 0) report("slot", `${name} uses gain slot ${slot}, but the editor has only the gains of slot 0`);
    return [
        `${config}.of(${text(name)}, ${imports.use("ControlMode")}.${mode}, ${number(Number(setpoint))})`,
        ...(enableFOC ? [] : [".withFoc(false)"]),
        ...(feedforward ? [`.withFeedforward(${number(Number(feedforward))})`] : []),
    ].join("");
}

/* ---- Mechanisms ---- */
const MECHANISM_CLASSES = { elevator: "ElevatorConfig", arm: "ArmConfig", roller: "RollerConfig" } as const satisfies Record<MechanismType, JavaClass>;
const mechanismClass = ({ simulation }: Subsystem) => MECHANISM_CLASSES[simulation?.mechanism ?? "roller"];

// The constants of each mechanism in the order of the library's constructors, which is that of the editor.
const CONSTANT_UNITS: Readonly<Record<string, Unit>> = {
    sprocketRadius: "Inches", minHeight: "Inches", maxHeight: "Inches", carriageMass: "Pounds",
    minAngle: "Degrees", maxAngle: "Degrees", cogDistance: "Inches", momentOfInertia: "PoundSquareInches",
};
const constantsOf = (mechanism: MechanismType, params: Params, { imports }: JavaContext) =>
    MECHANISMS[mechanism].params.map(([key]) => imports.amount(CONSTANT_UNITS[key], number(Number(params[key]))));

// Null if the leader or the mechanism is missing. A missing leader is already named as unfinished.
function subsystemConfig(subsystem: Subsystem, context: JavaContext) {
    const { id, name, motorId, simulation, substates = [] } = subsystem;
    const { imports } = context;
    const leader = store.getAs("motor", motorId);
    if (!simulation) context.report(id, ["simulation", "mechanism"], `${name}: choose its mechanism on the simulation card`);
    if (!simulation || !leader) return null;

    const units = unitBasisOf(subsystem);
    if (LINEAR.includes(units) && simulation.mechanism !== "elevator") {
        context.report(id, ["unitBasis"], `${name} only turns, so its unit basis cannot be ${units}. Only an elevator has a length`);
    }
    checkNames(subsystem, context);

    const chain = [
        ...followersOf(subsystem, leader, context),
        `.withUnits(${imports.use("UnitBasis")}.${units.toUpperCase()})`,
        ...(substates.length ? [call(".withSubstates", substates.map((substate) => substateCode(subsystem, substate, context)))] : []),
    ];
    const config = `${call(`${imports.use("SubsystemConfig")}.of`, [text(name), motorCode(leader, leader.config ?? {}, context)])}\n${indent(chain.join("\n"), 2)}`;
    return call(`new ${imports.use(mechanismClass(subsystem))}`, [config, ...constantsOf(simulation.mechanism, simulation.params, context)]);
}

/* ---- The file ---- */
// Robot code makes the state of a custom substate, so the config of such a subsystem needs it.
export const needsRobotCode = ({ substates = [] }: Subsystem) => substates.some(({ source }) => source === "custom");

// `robotCode` is the full name of the interface for robot code.
export function subsystemFile(subsystem: Subsystem, packageName: string, className: string, robotCode: string, report: Report) {
    const { context, constantCode, fileCode } = createJavaFile(report);
    const config = subsystemConfig(subsystem, context);
    if (!config) return "";
    const type = mechanismClass(subsystem);
    const configCode = needsRobotCode(subsystem)
        ? `public static ${type} config(${context.imports.useOwn(robotCode)} robotCode) {\n${indent(`return ${config};`)}\n}`
        : `public static final ${type} CONFIG =\n${indent(config, 2)};`;
    const body = [constantCode(), configCode, `private ${className}() {}`].join("\n\n");
    return fileCode(packageName, `/** The motors and substates of ${comment(subsystem.name)}. */`, className, body);
}
