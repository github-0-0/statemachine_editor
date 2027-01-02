// Talks to robot code that runs in WPILib's simulation, through its extension "halsim_ws_server". Pure: messages in and out.
// The protocol is hardware_ws_api.md of allwpilib. Everything about motors goes through one device of the robot library's
// class OutsideWorld, because the devices of Phoenix itself are only updated once in a robot loop, which is too slow for gains.
import { CORNERS } from "../core/swerve.ts";
import type { FieldPose } from "../core/path-drive.ts";
import { shapeOf, type FieldShape } from "../core/season-fields.ts";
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

// Phoenix measures from the corner of the red alliance. The exported SwerveDrive.java turns points around in the same way, so both
// need the field that the project has, also if the simulated one is another.
function startOf({ x, y, heading }: FieldPose, { length, width }: FieldShape) {
    return { X: length - x, Y: width - y, Heading: heading + 180 };
}

// `drive` is the name of the swerve drive in the robot code, or null without one.
export function createRobotLink(drive: string | null, field: FieldShape = shapeOf()) {
    const received: Record<string, number> = {};
    let time: number | null = null; // of the robot code, in seconds
    let placed = 0;

    return {
        // Returns the seconds since the message before, if the robot code has sent everything for a step. Otherwise null.
        receive(text: string): number | null {
            const { type, device, data } = JSON.parse(text);
            if (type !== "SimDevice" || device !== WORLD) return null;
            for (const [key, value] of Object.entries(data)) if (key[0] === "<" && typeof value === "number") received[key.slice(1)] = value;
            if (typeof data["<time"] !== "number") return null;
            const passed = time === null ? 0 : data["<time"] - time;
            time = data["<time"];
            return Math.max(0, passed);
        },
        isWorldKnown: () => time !== null,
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
            const place = Object.entries(startOf(pose, field)).map(([key, value]) => [`>${drive}/start${key}`, value]);
            return [message("SimDevice", WORLD, { ...Object.fromEntries(place), [`>${drive}/placed`]: ++placed })];
        },
        connectMessage: (isConnected: boolean) => message("SimDevice", WORLD, { ">connected": isConnected }),
        sensorMessages({ battery, gyro, modules, mechanisms }: ReturnType<SimulatedWorld["sensors"]>) {
            const data: Data = { ">supplyVoltage": battery };
            const put = (name: string, values: object) => { for (const [key, value] of Object.entries(values)) data[`>${name}/${key}`] = value; };
            for (const [name, rotor] of Object.entries(mechanisms)) put(name, rotor);
            if (drive !== null) {
                put(drive, gyro);
                modules.forEach((module, i) => put(`${drive}/${i}`, module));
            }
            return [message("SimDevice", WORLD, data), message("Systemcore", "", { ">vin_voltage": battery })];
        },
    };
}
