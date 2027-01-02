// What the simulated world needs to know about the robot of the open project. Plain data in SI units, because it goes to a
// worker.
import { robotSize, type RobotSize } from "../core/robot-paths.ts";
import { missingConstants, simulatedMotors } from "../core/simulation.ts";
import { shapeOf, type FieldShape } from "../core/season-fields.ts";
import * as store from "../core/store.ts";
import { CORNERS, isSwerve, missingSettings, type SwerveSubsystem } from "../core/swerve.ts";
import type { MechanismType, Motor, Subsystem } from "../core/types.ts";
import type { IntakeDescription } from "./intake.ts";
import type { Gearbox } from "./motors.ts";

export interface MechanismDescription {
    readonly id: string;
    readonly name: string; // also its name in the robot code
    readonly type: MechanismType;
    readonly gearbox: Gearbox;
    readonly range: readonly [min: number, max: number]; // meters or radians. A roller has no ends
    readonly inertia: number; // kg·m² at the shaft of the gearbox, or that of the mass of an elevator
    readonly radius: number; // meters of travel for one radian of the shaft. 1 if it only turns
    readonly gravity: number; // the torque at the shaft in N·m. For an arm, while it is horizontal
}
export interface ModuleDescription {
    readonly x: number; // meters forward from the middle of the robot
    readonly y: number; // meters to the left
    readonly drive: Gearbox;
    readonly steer: Gearbox;
}
export interface DriveDescription {
    readonly name: string;
    readonly wheelRadius: number;
    readonly coupleRatio: number;
    readonly modules: readonly ModuleDescription[]; // in the order of CORNERS, as in the robot code
    readonly field: FieldShape; // that the exported code knows
}
export interface RobotDescription {
    readonly size: RobotSize;
    readonly mass: number;
    readonly mechanisms: readonly MechanismDescription[];
    readonly drive: DriveDescription | null;
    readonly intake: IntakeDescription | null; // its roller is one of the mechanisms
}

const INCH = 0.0254;
const POUND = 0.45359237;
const DEGREE = Math.PI / 180;
const GRAVITY = 9.81;

function mechanismOf(subsystem: Subsystem): MechanismDescription | string {
    const { id, name, simulation } = subsystem;
    const motors = simulatedMotors(subsystem);
    if (!motors) return `${name} has no motor`;
    if (!simulation || missingConstants(simulation).length) return `${name} has no complete simulation card on the Subsystems tab`;
    if (!(motors.gearRatio > 0)) return `${name} has no positive gear ratio`;
    const { mechanism: type, params } = simulation;
    const value = (key: string, unit: number) => Number(params[key] ?? 0) * unit;
    const common = { id, name, type, gearbox: { model: motors.leader.model, count: motors.count, ratio: motors.gearRatio } };
    if (type === "elevator") {
        const [radius, mass] = [value("sprocketRadius", INCH), value("carriageMass", POUND)];
        return { ...common, range: [value("minHeight", INCH), value("maxHeight", INCH)], inertia: mass * radius ** 2, radius, gravity: mass * GRAVITY * radius };
    }
    const inertia = value("momentOfInertia", POUND * INCH ** 2);
    if (type === "roller") return { ...common, range: [-Infinity, Infinity], inertia, radius: 1, gravity: 0 };
    // Its mass is not known. For an even rod, the inertia is 4/3 of mass times distance².
    const gravity = (0.75 * inertia * GRAVITY) / value("cogDistance", INCH);
    return { ...common, range: [value("minAngle", DEGREE), value("maxAngle", DEGREE)], inertia, radius: 1, gravity };
}

function driveOf({ name, swerve }: SwerveSubsystem): DriveDescription | string {
    const { params, modules } = swerve;
    const missing = missingSettings(swerve);
    if (missing.length) return `${name} has no ${missing.map(([, label]) => label.toLowerCase()).join(" and no ")}`;
    const gearbox = (motor: Motor | undefined, ratio: string): Gearbox => ({ model: motor?.model ?? "X60", count: 1, ratio: Number(params[ratio]) });
    return {
        name, wheelRadius: Number(params.wheelRadius) * INCH, coupleRatio: Number(params.coupleRatio), field: shapeOf(swerve.field),
        modules: CORNERS.map(({ corner }) => {
            const { driveMotorId, steerMotorId, params: place } = modules[corner];
            return {
                x: Number(place.x) * INCH, y: Number(place.y) * INCH,
                drive: gearbox(store.getAs("motor", driveMotorId), "driveGearRatio"), steer: gearbox(store.getAs("motor", steerMotorId), "steerGearRatio"),
            };
        }),
    };
}

// `problems` names what cannot be simulated. The rest of the robot works without it.
export function describeRobot(mass: number, intake: IntakeDescription | null): { readonly robot: RobotDescription; readonly problems: readonly string[] } {
    const subsystems = store.list("subsystem");
    const described = subsystems.filter((subsystem) => !isSwerve(subsystem)).map(mechanismOf);
    const mechanisms = described.filter((mechanism) => typeof mechanism !== "string");
    const [drive, ...otherDrives] = subsystems.filter(isSwerve).map(driveOf);
    const problems = [...described, ...(drive === undefined ? ["The project has no swerve drive, so the robot stands still"] : [drive])];
    return {
        robot: {
            size: robotSize(), mass, mechanisms,
            drive: typeof drive === "object" ? drive : null,
            intake: mechanisms.some(({ name }) => name === intake?.mechanism) ? intake : null,
        },
        problems: [...problems.filter((problem) => typeof problem === "string"), ...(otherDrives.length ? ["Only the first swerve drive is simulated"] : [])],
    };
}
