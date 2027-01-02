// What the simulated world needs to know about the robot of the open project. Plain data in SI units, because it goes to a
// worker.
import { robotSize, type RobotSize } from "../core/robot-paths.ts";
import { missingConstants, simulatedMotors } from "../core/simulation.ts";
import { shapeOf, type FieldShape } from "../core/season-fields.ts";
import * as store from "../core/store.ts";
import { CORNERS, isSwerve, missingSettings, type SwerveSubsystem } from "../core/swerve.ts";
import type { MechanismType, Motor, Subsystem } from "../core/types.ts";
import type { Rotation, Vector } from "@dimforge/rapier3d-compat";
import type { Solid } from "../games/game.ts";
import { GRAVITY } from "./physics.ts";
import { camerasWithoutPlace, describeCameras, type CameraDescription } from "./cameras.ts";
import type { CurrentLimits, Gearbox } from "./motors.ts";

export interface MechanismDescription {
    readonly id: string;
    readonly name: string; // also its name in the robot code
    readonly type: MechanismType;
    readonly gearbox: Gearbox;
    readonly range: readonly [min: number, max: number]; // meters or radians. A roller has no ends
    readonly inertia: number; // kg·m² at the shaft of the gearbox, or that of the mass of an elevator
    readonly radius: number; // meters of travel for one radian of the shaft. 1 if it only turns
    readonly gravity: number; // the torque at the shaft in N·m. For an arm, while it is horizontal
    readonly mass: number; // kg of all that it moves. 0 for a roller
    readonly reach: number; // meters from the joint of an arm to its center of mass
}
// A part of the robot model, in the coordinates of the robot while all its parts are at rest: X is forward, Y up and Z to
// the right.
export interface BodyDescription {
    readonly name: string;
    readonly parent: string | null; // the part that carries it, or null for the frame. It comes earlier in the list
    // Null if the physics engine cannot move it by itself, such as a part of a linkage. The 3D view says where it is then.
    readonly joint: {
        readonly mechanism: string;
        readonly motion: "linear" | "rotational";
        readonly axis: Vector; // of length 1
        readonly pivot: Vector;
        readonly scale: number; // meters or radians of the part for each one of the mechanism
        readonly offset: number; // where the part is while the mechanism is at 0
    } | null;
    readonly solids: readonly Solid[];
}
// A piece of the robot model, in the same coordinates. mesh-solids.ts makes solids of it.
export interface PartMesh {
    readonly part: string | null; // or null for the frame
    readonly vertices: Float32Array; // x, y, z, x, …
    readonly indices: Uint32Array; // three for each triangle
}
// One roller of the intake, in the same coordinates.
export interface RollerDescription {
    readonly part: string | null;
    readonly position: Vector; // its middle
    readonly axis: Vector; // of length 1
    readonly radius: number;
    readonly width: number; // along its axis
    readonly spin: 1 | -1; // which way it turns about its axis while the voltage is positive
    readonly ratio: number; // its turns for one turn of the mechanism
}
export interface IntakeDescription {
    readonly mechanism: string; // the name of the subsystem that turns the rollers
    readonly inward: 1 | -1; // the sign of the voltage that pulls a piece in
    readonly rollers: readonly RollerDescription[];
}
// How far a part has moved from its rest on the body that carries it.
export interface PartMotion {
    readonly position: Vector;
    readonly rotation: Rotation;
}
export interface ModuleDescription {
    readonly x: number; // meters forward from the middle of the robot
    readonly y: number; // meters to the left
    readonly drive: Gearbox;
    readonly steer: Gearbox;
    readonly limits: { readonly drive: CurrentLimits; readonly steer: CurrentLimits };
}
export interface DriveDescription {
    readonly name: string;
    readonly wheelRadius: number;
    readonly coupleRatio: number;
    readonly topSpeed: number; // meters per second with a full stick
    readonly turnRate: number; // radians per second with a full stick
    readonly modules: readonly ModuleDescription[]; // in the order of CORNERS, as in the robot code
    readonly field: FieldShape; // that the exported code knows
}
export interface RobotDescription {
    readonly size: RobotSize;
    readonly mass: number;
    readonly mechanisms: readonly MechanismDescription[];
    readonly drive: DriveDescription | null;
    readonly bodies: readonly BodyDescription[]; // without a robot model, there are none
    readonly frameSolids: readonly Solid[]; // what never moves, besides the bumpers
    readonly cameras: readonly CameraDescription[];
    readonly intake: IntakeDescription | null; // its roller is one of the mechanisms
}

const INCH = 0.0254;
const POUND = 0.45359237;
const DEGREE = Math.PI / 180;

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
        return { ...common, range: [value("minHeight", INCH), value("maxHeight", INCH)], inertia: mass * radius ** 2, radius, gravity: mass * GRAVITY * radius, mass, reach: 0 };
    }
    const inertia = value("momentOfInertia", POUND * INCH ** 2);
    if (type === "roller") return { ...common, range: [-Infinity, Infinity], inertia, radius: 1, gravity: 0, mass: 0, reach: 0 };
    // Its mass is not known. For an even rod, the inertia is 4/3 of mass times distance².
    const reach = value("cogDistance", INCH);
    const mass = (0.75 * inertia) / reach ** 2;
    return { ...common, range: [value("minAngle", DEGREE), value("maxAngle", DEGREE)], inertia, radius: 1, gravity: mass * GRAVITY * reach, mass, reach };
}

// The defaults are those of Phoenix.
export function currentLimitsOf(config: Motor["config"] = {}): CurrentLimits {
    const limit = (name: string, fallback: number) => ((config[`CurrentLimits.${name}Enable`] ?? true) ? Number(config[`CurrentLimits.${name}`] ?? fallback) : Infinity);
    return { stator: limit("StatorCurrentLimit", 120), supply: limit("SupplyCurrentLimit", 70) };
}

function driveOf({ name, swerve }: SwerveSubsystem): DriveDescription | string {
    const { params, modules } = swerve;
    const missing = missingSettings(swerve);
    if (missing.length) return `${name} has no ${missing.map(([, label]) => label.toLowerCase()).join(" and no ")}`;
    const gearbox = (motor: Motor | undefined, ratio: string): Gearbox => ({ model: motor?.model ?? "X60", count: 1, ratio: Number(params[ratio]) });
    return {
        name, wheelRadius: Number(params.wheelRadius) * INCH, coupleRatio: Number(params.coupleRatio), field: shapeOf(swerve.field),
        topSpeed: Number(params.speedAt12Volts), turnRate: Number(params.maxTurnRate) * 2 * Math.PI,
        modules: CORNERS.map(({ corner }) => {
            const { driveMotorId, steerMotorId, params: place } = modules[corner];
            const [driveMotor, steerMotor] = [driveMotorId, steerMotorId].map((id) => store.getAs("motor", id));
            return {
                x: Number(place.x) * INCH, y: Number(place.y) * INCH,
                drive: gearbox(driveMotor, "driveGearRatio"), steer: gearbox(steerMotor, "steerGearRatio"),
                // Phoenix keeps the drive motors below the slip current, so that the wheels do not spin.
                limits: { drive: { ...currentLimitsOf(driveMotor?.config), stator: Number(params.slipCurrent ?? 120) }, steer: currentLimitsOf(steerMotor?.config) },
            };
        }),
    };
}


// `problems` names what cannot be simulated. The rest of the robot works without it.
export function describeRobot(mass: number, intake: IntakeDescription | null, bodies: readonly BodyDescription[] = []): { readonly robot: RobotDescription; readonly problems: readonly string[] } {
    const subsystems = store.list("subsystem");
    const described = subsystems.filter((subsystem) => !isSwerve(subsystem)).map(mechanismOf);
    const mechanisms = described.filter((mechanism) => typeof mechanism !== "string");
    const [drive, ...otherDrives] = subsystems.filter(isSwerve).map(driveOf);
    const problems = [...described, ...(drive === undefined ? ["The project has no swerve drive, so the robot stands still"] : [drive]),
        ...camerasWithoutPlace().map(({ name }) => `${name} has no place on the robot. Enter it on the Hardware tab`)];
    return {
        robot: {
            size: robotSize(), mass, mechanisms, bodies, frameSolids: [], cameras: describeCameras(),
            drive: typeof drive === "object" ? drive : null,
            intake: mechanisms.some(({ name }) => name === intake?.mechanism) ? intake : null,
        },
        problems: [...problems.filter((problem) => typeof problem === "string"), ...(otherDrives.length ? ["Only the first swerve drive is simulated"] : [])],
    };
}
