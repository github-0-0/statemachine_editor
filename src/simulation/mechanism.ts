// One subsystem that is moved by one gearbox: an elevator, an arm or a roller. Pure.
import { speedAfter, supplyCurrent, torqueOf } from "./motors.ts";
import type { MechanismDescription } from "./robot-description.ts";

const TURN = 2 * Math.PI;

export function createMechanism({ type, gearbox, range: [min, max], inertia, radius, gravity }: MechanismDescription) {
    // It starts at its lower end, as in the robot library.
    let position = Number.isFinite(min) ? min : 0; // meters or radians
    let speed = 0;
    let current = 0;

    return {
        // Returns the current that it takes from the battery. `blocked` is the direction in which something holds it, or 0.
        step(voltage: number, batteryVoltage: number, seconds: number, blocked: number) {
            const load = type === "arm" ? -gravity * Math.cos(position) : -gravity;
            const shaftSpeed = speedAfter(gearbox, voltage, speed / radius, load, inertia, seconds);
            const next = position + ((speed / radius + shaftSpeed) / 2) * radius * seconds;
            const isBlocked = shaftSpeed * blocked > 0;
            if (!isBlocked) position = Math.min(max, Math.max(min, next));
            speed = isBlocked || position !== next ? 0 : shaftSpeed * radius; // it stops at a hardstop
            current = torqueOf(gearbox, voltage, speed / radius).current;
            return supplyCurrent(voltage, current, batteryVoltage);
        },
        // `angle` is that of the shaft in radians, `travel` what it moves in meters. It is null for an arm or roller.
        state: () => ({ angle: position / radius, travel: type === "elevator" ? position : null, speed, current }),
        // In turns, as a TalonFX measures it.
        rotor: () => ({ position: ((position / radius) * gearbox.ratio) / TURN, velocity: ((speed / radius) * gearbox.ratio) / TURN }),
    };
}
export type Mechanism = ReturnType<typeof createMechanism>;
