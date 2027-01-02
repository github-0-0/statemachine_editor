// Talks to robot code that runs in WPILib's simulation, through its extension "halsim_ws_server". Pure: messages in and out.
// The protocol is hardware_ws_api.md of allwpilib. Everything about motors goes through one device of the robot library's
// class OutsideWorld, because the devices of Phoenix itself are only updated once in a robot loop, which is too slow for gains.
import { CORNERS } from "../core/swerve.ts";
import type { FieldPose } from "../core/path-drive.ts";
import { shapeOf, type FieldShape } from "../core/season-fields.ts";
import type { Game } from "../games/game.ts";
import type { CameraView } from "./cameras.ts";
import type { SimulatedWorld, Voltages } from "./world.ts";

export const DEFAULT_ADDRESS = "ws://localhost:3300/wpilibws";
const WORLD = "Monophonic World";

export type RobotMode = "autonomous" | "teleop";
const MODES: Readonly<Record<RobotMode, number>> = { autonomous: 1, teleop: 2 };

export interface Gamepad {
    readonly axes: readonly number[]; // in the order of Gamepad.Axis of WPILib 2027
    readonly buttons: readonly boolean[]; // in the order of Gamepad.Button
}
export interface TrippedSensor {
    readonly id: string;
    readonly type: "DIO" | "CANRANGE";
    readonly port: number;
    readonly bus: string;
    readonly isTripped: boolean; // on, or near something
    readonly isAtIntake: boolean; // it changes when the intake holds a piece
}
export interface Controls {
    readonly isEnabled: boolean;
    readonly mode: RobotMode;
    readonly alliance: "blue" | "red";
    readonly gamepad: Gamepad;
    readonly sensors: readonly TrippedSensor[];
}

type Data = Record<string, unknown>;
const message = (type: string, device: string | number, data: Data) => JSON.stringify({ type, device: String(device), data });

const NEAR = 0.02; // meters that a CANrange measures to an object, and to nothing
const FAR = 3;

function sensorMessage({ type, port, bus, isTripped }: TrippedSensor) {
    if (type === "DIO") return message("DIO", port, { "<>value": isTripped });
    return message("CAN", `CANrange (v6)[${bus}][${port}]`, { ">distance": isTripped ? NEAR : FAR });
}

// The sensors while the intake holds a piece. The one at the intake is then the other way around.
export const withPieceHeld = (controls: Controls): Controls =>
    ({ ...controls, sensors: controls.sensors.map((sensor) => ({ ...sensor, isTripped: sensor.isTripped !== sensor.isAtIntake })) });

// What the driver station, gamepad and sensors say.
export const controlMessages = ({ isEnabled, mode, alliance, gamepad: { axes, buttons }, sensors }: Controls) => [
    ...sensors.map(sensorMessage),
    message("Joystick", 0, { ">axes": axes, ">buttons": buttons, ">povs": [] }),
    message("DriverStation", "", { ">ds": true, ">enabled": isEnabled, ">robotMode": MODES[mode], ">station": `${alliance}1`, ">new_data": true }),
];

// Phoenix measures from the corner of the red alliance. The exported SwerveDrive.java turns points around in the same way, so
// both need the field that the project has, also if the simulated one is another. It is its own inverse.
const fromOtherCorner = ({ x, y, heading }: FieldPose, { length, width }: FieldShape): FieldPose => ({ x: length - x, y: width - y, heading: heading + 180 });

// A set of AprilTags is a number, with the binary digit for 2^ID set for each of them.
const numberOf = (tags: readonly number[]) => tags.reduce((sum, id) => sum + 2 ** id, 0);
const HIGHEST_TAG = 52;
const tagsIn = (number: number) => Array.from({ length: HIGHEST_TAG + 1 }, (_, id) => id).filter((id) => Math.floor(number / 2 ** id) % 2 === 1);

/* ---- Answers that come late ---- */
const LONGEST_PAUSE = 0.05; // seconds. A longer one, such as a breakpoint, says nothing about the next
const MEMORY = 0.2; // seconds that the usual pause looks back
// The robot code takes the sensors one pause after they are sent, and its voltages last until the pause after that.
const PAUSES_AHEAD = 1.5;

type Sensors = ReturnType<SimulatedWorld["sensors"]>;

// What the sensors will say in `seconds`, if nothing speeds up or slows down. With older values, the gains of the robot code
// would stop a wheel or an arm too late, and it would swing.
function sensorsIn(seconds: number, { gyro, modules, mechanisms, ...others }: Sensors): Sensors {
    return {
        ...others,
        gyro: { ...gyro, yaw: gyro.yaw + gyro.yawRate * seconds },
        modules: modules.map((module) => ({
            ...module,
            drivePosition: module.drivePosition + module.driveVelocity * seconds,
            steerPosition: module.steerPosition + module.steerVelocity * seconds,
            encoderPosition: module.encoderPosition + module.encoderVelocity * seconds,
        })),
        mechanisms: Object.fromEntries(Object.entries(mechanisms).map(([name, { position, velocity }]) =>
            [name, { position: position + velocity * seconds, velocity }])),
    };
}

// `drive` is the name of the swerve drive in the robot code, or null without one.
export function createRobotLink(drive: string | null, field: FieldShape = shapeOf()) {
    const received: Record<string, number> = {};
    let time: number | null = null; // of the robot code, in seconds
    let usualPause = 0; // seconds between two answers of the robot code
    let placed = 0;

    return {
        // Returns the seconds since the message before, if the robot code has sent everything for a step. Otherwise null.
        receive(text: string): number | null {
            const { type, device, data } = JSON.parse(text);
            if (type !== "SimDevice" || device !== WORLD) return null;
            for (const [key, value] of Object.entries(data)) if (key[0] === "<" && typeof value === "number") received[key.slice(1)] = value;
            if (typeof data["<time"] !== "number") return null;
            const passed = time === null ? 0 : Math.max(0, data["<time"] - time);
            time = data["<time"];
            usualPause += (Math.min(passed, LONGEST_PAUSE) - usualPause) * Math.min(1, passed / MEMORY);
            return passed;
        },
        isWorldKnown: () => time !== null,
        usualPause: () => usualPause,
        voltages(mechanisms: readonly string[]): Voltages {
            return {
                mechanisms: Object.fromEntries(mechanisms.map((name) => [name, received[`${name}/voltage`] ?? 0])),
                modules: drive === null ? [] : CORNERS.map((_, i) => ({
                    drive: received[`${drive}/${i}/driveVoltage`] ?? 0, steer: received[`${drive}/${i}/steerVoltage`] ?? 0,
                })),
            };
        },
        // Tells the robot code where it stands, as if it had seen that with a camera.
        placeMessage(pose: FieldPose) {
            if (drive === null) return [];
            const { x, y, heading } = fromOtherCorner(pose, field);
            return [message("SimDevice", WORLD, { [`>${drive}/startX`]: x, [`>${drive}/startY`]: y, [`>${drive}/startHeading`]: heading, [`>${drive}/placed`]: ++placed })];
        },
        // Which field it is. The robot library knows the AprilTags of each year.
        fieldMessage({ year, field: { length, width } }: Game) {
            const { x, y } = fromOtherCorner({ x: length / 2, y: width / 2, heading: 0 }, field);
            return message("SimDevice", WORLD, { ">field/season": year, ">field/centerX": x, ">field/centerY": y });
        },
        camerasMessage: (cameras: readonly CameraView[]) =>
            message("SimDevice", WORLD, Object.fromEntries(cameras.map(({ name, unblocked }) => [`>camera/${name}/unblocked`, numberOf(unblocked)]))),
        // The tags in the picture of a camera in the robot code, or null if that has no such camera.
        seenBy(camera: string) {
            const seen = received[`camera/${camera}/seen`];
            return seen === undefined ? null : tagsIn(seen);
        },
        // Where the robot code thinks that the robot is, or null if it does not say.
        estimate(): FieldPose | null {
            const [x, y, heading] = ["X", "Y", "Heading"].map((key) => received[`${drive}/estimate${key}`]);
            return x === undefined ? null : fromOtherCorner({ x, y, heading }, field);
        },
        connectMessage: (isConnected: boolean) => message("SimDevice", WORLD, { ">connected": isConnected }),
        sensorMessages(sensors: Sensors) {
            const { battery, gyro, modules, mechanisms, pose } = sensorsIn(usualPause * PAUSES_AHEAD, sensors);
            const data: Data = { ">supplyVoltage": battery };
            const put = (name: string, values: object) => { for (const [key, value] of Object.entries(values)) data[`>${name}/${key}`] = value; };
            for (const [name, rotor] of Object.entries(mechanisms)) put(name, rotor);
            if (drive !== null) {
                put(drive, gyro);
                put("robot", { ...fromOtherCorner(pose, field), z: pose.height, pitch: gyro.pitch, roll: gyro.roll }); // for its cameras
                modules.forEach((module, i) => put(`${drive}/${i}`, module));
            }
            return [message("SimDevice", WORLD, data), message("Systemcore", "", { ">vin_voltage": battery })];
        },
    };
}
