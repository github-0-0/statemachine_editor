// One subsystem that is moved by one gearbox and is no body of the physics engine: a roller, or an elevator or arm whose
// part of the robot model is not known. Pure.
import { rotorInertia, speedAfter, supplyCurrent, torqueOf } from "./motors.ts";
import type { MechanismDescription } from "./robot-description.ts";

const TURN = 2 * Math.PI;

export interface MechanismState {
    readonly angle: number; // of the shaft, in radians
    readonly travel: number | null; // what it moves in meters, or null for an arm or roller
    readonly speed: number; // meters or radians per second
    readonly current: number; // amperes in all its motors
}
export interface SimulatedMechanism {
    state(): MechanismState;
    rotor(): { readonly position: number; readonly velocity: number }; // in turns, as a TalonFX measures it
}

// From where a mechanism is, in meters or radians, and how fast it moves.
export const mechanismState = ({ type, radius }: Pick<MechanismDescription, "type" | "radius">, position: number, speed: number, current: number): MechanismState =>
    ({ angle: position / radius, travel: type === "elevator" ? position : null, speed, current });
export const rotorOf = ({ gearbox, radius }: MechanismDescription, position: number, speed: number) =>
    ({ position: ((position / radius) * gearbox.ratio) / TURN, velocity: ((speed / radius) * gearbox.ratio) / TURN });
// As the robot is drawn in CAD, or as near to that as the mechanism can get.
export const startOf = ({ range: [min, max] }: MechanismDescription) => Math.min(max, Math.max(min, 0));

type Resist = (shaftSpeed: number, inertia: number) => number;

export function createMechanism(description: MechanismDescription) {
    const { type, gearbox, range: [min, max], radius, gravity } = description;
    const inertia = description.inertia + rotorInertia(gearbox);
    let position = startOf(description); // meters or radians
    let speed = 0;
    let current = 0;

    return {
        // Returns the current that it takes from the battery. `resist` says how fast the shaft still is after something, such
        // as a piece in a roller, held it back. Both are in radians per second.
        step(voltage: number, batteryVoltage: number, seconds: number, resist: Resist = (shaftSpeed) => shaftSpeed) {
            const load = type === "arm" ? -gravity * Math.cos(position) : -gravity;
            const shaftSpeed = resist(speedAfter(gearbox, voltage, speed / radius, load, inertia, seconds), inertia);
            const next = position + ((speed / radius + shaftSpeed) / 2) * radius * seconds;
            position = Math.min(max, Math.max(min, next));
            speed = position !== next ? 0 : shaftSpeed * radius; // it stops at a hardstop
            current = torqueOf(gearbox, voltage, speed / radius).current;
            return supplyCurrent(voltage, current, batteryVoltage);
        },
        state: () => mechanismState(description, position, speed, current),
        rotor: () => rotorOf(description, position, speed),
    };
}
export type Mechanism = ReturnType<typeof createMechanism>;
