// The swerve drive, a kind of subsystem: at each corner, one motor drives, one steers, and a CANcoder measures the
// steering. The names and units follow the TunerConstants.java of CTRE's Tuner X.
import { defaultParams, type Param } from "./registry.ts";
import type { Corner, DeviceType, Subsystem, Swerve, SwerveModule } from "./types.ts";

export type SwerveSubsystem = Subsystem & { readonly swerve: Swerve };
export const isSwerve = (subsystem: Subsystem): subsystem is SwerveSubsystem => subsystem.swerve !== undefined;

const POSITIVE = { min: 0 };
const ABOVE_ZERO = { min: 0, notZero: true };

const gains = (key: string, label: string, kP: number): readonly Param[] => [
    [`${key}KP`, `${label} kP`, "number", kP, POSITIVE],
    [`${key}KI`, `${label} kI`, "number", 0, POSITIVE],
    [`${key}KD`, `${label} kD`, "number", 0, POSITIVE],
];

// How the drive moves by itself, as in the SwerveConfig of the robot library. Its full speed is the speed at 12 V.
export const MOTION_SETTINGS: readonly Param[] = [
    ["maxAcceleration", "Max acceleration (m/s²)", "number", 3, ABOVE_ZERO],
    ["maxTurnRate", "Max turn rate (rot/s)", "number", 0.75, ABOVE_ZERO],
    ["maxTurnAcceleration", "Max turn acceleration (rot/s²)", "number", 2, ABOVE_ZERO],
    ...gains("point", "Point", 3),
    ...gains("pointTurn", "Point turn", 7),
    ...gains("path", "Path", 10),
    ...gains("pathTurn", "Path turn", 7),
    ["pointTolerance", "Point tolerance (m)", "number", 0.05, ABOVE_ZERO],
    ["headingTolerance", "Heading tolerance (deg)", "number", 2, ABOVE_ZERO],
];

// The settings that a TunerConstants.java also has. The gear ratios and the speed have no usual value. 0 is still to be entered.
export const DRIVETRAIN_SETTINGS: readonly Param[] = [
    ["driveGearRatio", "Drive gear ratio", "number", 0, POSITIVE],
    ["steerGearRatio", "Steer gear ratio", "number", 0, POSITIVE],
    ["coupleRatio", "Couple ratio", "number", 0],
    ["wheelRadius", "Wheel radius (in)", "number", 2, ABOVE_ZERO],
    ["speedAt12Volts", "Speed at 12 V (m/s)", "number", 0, POSITIVE],
    ["slipCurrent", "Slip current (A)", "number", 120, POSITIVE],
    ["driveOutput", "Drive output", "choice", "Voltage", ["Voltage", "TorqueCurrentFOC"]],
    ["steerOutput", "Steer output", "choice", "Voltage", ["Voltage", "TorqueCurrentFOC"]],
    ["steerFeedback", "Steer feedback", "choice", "FusedCANcoder", ["FusedCANcoder", "SyncCANcoder", "RemoteCANcoder"]],
];
export const SWERVE_SETTINGS: readonly Param[] = [...DRIVETRAIN_SETTINGS, ...MOTION_SETTINGS];
const MUST_BE_ENTERED = ["driveGearRatio", "steerGearRatio", "speedAt12Volts"];

// Positions are measured from the middle of the robot.
export const MODULE_SETTINGS: readonly Param[] = [
    ["x", "Forward (in)", "number", 10],
    ["y", "Left (in)", "number", 10],
    ["encoderOffset", "Encoder offset (rot)", "number", 0, { min: -1, max: 1 }],
    ["encoderInverted", "Encoder inverted", "boolean", false],
];

interface CornerInfo {
    readonly corner: Corner;
    readonly label: string;
    readonly prefix: string; // of the names of its devices
    readonly forward: 1 | -1;
    readonly left: 1 | -1;
}
export const CORNERS: readonly CornerInfo[] = [
    { corner: "frontLeft", label: "Front left", prefix: "FL", forward: 1, left: 1 },
    { corner: "frontRight", label: "Front right", prefix: "FR", forward: 1, left: -1 },
    { corner: "backLeft", label: "Back left", prefix: "BL", forward: -1, left: 1 },
    { corner: "backRight", label: "Back right", prefix: "BR", forward: -1, left: -1 },
];

export type ModuleDevice = "driveMotorId" | "steerMotorId" | "encoderId";

// One of the 13 devices of a swerve drive. `id` is "" if it is still to be chosen.
export interface DeviceSlot {
    readonly path: readonly ["gyroId"] | readonly [Corner, ModuleDevice];
    readonly role: string;
    readonly name: string; // for a new device
    readonly deviceTypes?: readonly DeviceType[]; // that fit, the first for a new one. Missing for a motor
    readonly id: string;
}

export function slotsOf({ gyroId, modules }: Swerve): DeviceSlot[] {
    const slotsAt = ({ corner, label, prefix }: CornerInfo): DeviceSlot[] => {
        const { driveMotorId, steerMotorId, encoderId } = modules[corner];
        return [
            { path: [corner, "driveMotorId"], role: `${label} drive motor`, name: `${prefix} DRIVE`, id: driveMotorId },
            { path: [corner, "steerMotorId"], role: `${label} steer motor`, name: `${prefix} STEER`, id: steerMotorId },
            { path: [corner, "encoderId"], role: `${label} encoder`, name: `${prefix} ENCODER`, deviceTypes: ["CANCODER"], id: encoderId },
        ];
    };
    return [...CORNERS.flatMap(slotsAt), { path: ["gyroId"], role: "Gyro", name: "PIGEON", deviceTypes: ["PIGEON3", "PIGEON2"], id: gyroId }];
}

export function withModule(swerve: Swerve, corner: Corner, changes: Partial<SwerveModule>): Swerve {
    return { ...swerve, modules: { ...swerve.modules, [corner]: { ...swerve.modules[corner], ...changes } } };
}

export function withDevice(swerve: Swerve, [place, device]: DeviceSlot["path"], id: string): Swerve {
    return place === "gyroId" ? { ...swerve, gyroId: id } : withModule(swerve, place, { [device!]: id });
}

export function newSwerve(): Swerve {
    const moduleAt = ({ corner, forward, left }: CornerInfo) => {
        const params = defaultParams({ label: corner, params: MODULE_SETTINGS });
        return [corner, {
            driveMotorId: "", steerMotorId: "", encoderId: "",
            params: { ...params, x: Number(params.x) * forward, y: Number(params.y) * left },
        }];
    };
    return {
        gyroId: "", params: defaultParams({ label: "Swerve drive", params: SWERVE_SETTINGS }),
        modules: Object.fromEntries(CORNERS.map(moduleAt)),
    };
}

export const missingSettings = ({ params }: Swerve) => SWERVE_SETTINGS.filter(([key]) => MUST_BE_ENTERED.includes(key) && !params[key]);
