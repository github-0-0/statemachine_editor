// What a TalonFX does with its gains, for a simulation without robot code. Pure. Positions are in turns of the mechanism.
import type { Measured, MotorCode, MotorRequest } from "./project-code.ts";
import { backVoltage, voltageFor, type Gearbox } from "./motors.ts";

const TURN = 2 * Math.PI;

interface Aim { // where the mechanism should be now
    position: number;
    velocity: number;
    acceleration: number;
}

// The next moment of a move that speeds up, cruises and slows down, as Motion Magic does. The jerk is left out.
function nextAim({ position, velocity }: Aim, target: number, { cruiseVelocity, acceleration }: MotorCode, seconds: number): Aim {
    const gap = target - position;
    const fastest = Math.min(cruiseVelocity, Math.sqrt(2 * acceleration * Math.abs(gap))); // from which it can still stop
    const change = Math.max(-acceleration * seconds, Math.min(acceleration * seconds, Math.sign(gap) * fastest - velocity));
    const speed = velocity + change;
    if (Math.abs(gap) <= Math.abs(speed * seconds) && Math.abs(speed) <= 2 * acceleration * seconds) return { position: target, velocity: 0, acceleration: 0 };
    return { position: position + speed * seconds, velocity: speed, acceleration: change / seconds };
}

export function createMotorControl(code: MotorCode, gearbox: Gearbox) {
    const { gains: { kP, kI, kD, kS, kV, kA, kG, isArm }, tolerance } = code;
    let request: MotorRequest = { type: "neutral" };
    let aim: Aim | null = null; // of a move with a profile
    let sum = 0; // of the error over time
    let measured: Readonly<Record<Measured, number>> = { position: 0, velocity: 0 };

    // What the gains make of an error, in volts or amperes.
    function output(seconds: number): number {
        if (request.type === "output") return request.value;
        if (request.type === "neutral") return 0;
        const { type, setpoint, isProfiled, feedforward } = request;
        const { position, velocity } = measured;
        let wanted: Aim = { position: setpoint, velocity: type === "velocity" ? setpoint : 0, acceleration: 0 };
        if (isProfiled && type === "position") wanted = aim = nextAim(aim ?? { position, velocity, acceleration: 0 }, setpoint, code, seconds);
        const error = wanted[type] - measured[type];
        sum += error * seconds;
        const change = type === "position" ? wanted.velocity - velocity : 0;
        const gravity = kG * (isArm ? Math.cos(position * TURN) : 1);
        return kP * error + kI * sum + kD * change + kS * Math.sign(wanted.velocity) + kV * wanted.velocity + kA * wanted.acceleration + gravity + feedforward;
    }

    return {
        set(next: MotorRequest) {
            if (next.type !== "position" || request.type !== "position") aim = null;
            if (next !== request) sum = 0;
            request = next;
        },
        // `rotor` is in turns of the motor.
        volts(rotor: { readonly position: number; readonly velocity: number }, batteryVoltage: number, seconds: number) {
            measured = { position: rotor.position / gearbox.ratio, velocity: rotor.velocity / gearbox.ratio };
            const speed = measured.velocity * TURN;
            if (request.type === "neutral") return code.isBraking ? 0 : backVoltage(gearbox, speed);
            const wanted = output(seconds);
            const volts = request.unit === "amps" ? voltageFor(gearbox, wanted, speed) : wanted;
            const [lowest, highest] = [-1, 1].map((sign) => voltageFor(gearbox, sign * code.currentLimit, speed));
            return Math.max(-batteryVoltage, Math.min(batteryVoltage, Math.max(lowest, Math.min(highest, volts))));
        },
        // Whether it is where it was told to be.
        isNear: (within: number | null = null) => (request.type !== "position" && request.type !== "velocity")
            || Math.abs(measured[request.type] - request.setpoint) <= (within ?? tolerance[request.type]),
    };
}
export type MotorControl = ReturnType<typeof createMotorControl>;
