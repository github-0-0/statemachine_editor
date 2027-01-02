// Motors, gearboxes and the battery. Pure. SI units: volts, amperes, newton meters, radians, seconds.
import type { MotorModel } from "../core/types.ts";

interface MotorConstants {
    readonly torquePerAmp: number;
    readonly speedPerVolt: number;
    readonly resistance: number;
}
// From DCMotor of WPILib 2027 beta 1.
const MOTORS: Readonly<Record<MotorModel, MotorConstants>> = {
    X60: { torquePerAmp: 0.019116, speedPerVolt: 53.211, resistance: 0.032051 },
    X44: { torquePerAmp: 0.014737, speedPerVolt: 68.19, resistance: 0.042995 },
};
// kg·m². Guesses from the size of the rotors, because their makers do not give them.
const ROTOR_INERTIA: Readonly<Record<MotorModel, number>> = { X60: 6e-5, X44: 2.5e-5 };

// Equal motors that turn one shaft together.
export interface Gearbox {
    readonly model: MotorModel;
    readonly count: number;
    readonly ratio: number; // turns of a motor for one turn of the shaft
}

export function torqueOf({ model, count, ratio }: Gearbox, voltage: number, speed: number) {
    const { torquePerAmp, speedPerVolt, resistance } = MOTORS[model];
    const current = (voltage - (speed * ratio) / speedPerVolt) / resistance;
    return { current: current * count, torque: current * torquePerAmp * count * ratio };
}

// The voltage of a motor that turns freely at this speed of the shaft, and the one at which it also takes `current` amperes.
export const backVoltage = ({ model, ratio }: Gearbox, speed: number) => (speed * ratio) / MOTORS[model].speedPerVolt;
export const speedAt = ({ model, ratio }: Gearbox, voltage: number) => (voltage * MOTORS[model].speedPerVolt) / ratio; // and the other way around
export const voltageFor = (gearbox: Gearbox, current: number, speed: number) => backVoltage(gearbox, speed) + current * MOTORS[gearbox.model].resistance;
// Of a motor controller, for one motor: what goes through the motor, and what comes from the battery. In amperes.
export interface CurrentLimits {
    readonly stator: number;
    readonly supply: number;
}
// What a motor controller makes of the voltage that it should give, to stay within its limits.
export function limitedVoltage(gearbox: Gearbox, voltage: number, speed: number, { stator, supply }: CurrentLimits, batteryVoltage: number) {
    const { resistance } = MOTORS[gearbox.model];
    const direction = Math.sign(voltage) || 1;
    const back = backVoltage(gearbox, speed) * direction; // positive if the motor already turns that way
    // There, the power into the motor is as large as the power from the battery.
    const bySupply = (back + Math.sqrt(back ** 2 + 4 * resistance * supply * batteryVoltage)) / 2;
    const highest = Math.min(batteryVoltage, bySupply, back + stator * resistance);
    return direction * Math.max(back - stator * resistance, Math.min(highest, Math.abs(voltage)));
}

// The speed after a step. The motor slows itself down so strongly that a simple step would overshoot, so this is the
// exact solution for a constant voltage and load. `load` is the torque of everything else, such as gravity.
export function speedAfter(gearbox: Gearbox, voltage: number, speed: number, load: number, inertia: number, seconds: number) {
    const standing = torqueOf(gearbox, voltage, 0).torque;
    const braking = (standing - torqueOf(gearbox, voltage, 1).torque) / inertia; // per second
    const finalSpeed = (standing + load) / inertia / braking;
    return finalSpeed + (speed - finalSpeed) * Math.exp(-braking * seconds);
}

// Of the rotors in the motors, as the shaft of the gearbox feels it. With a high gear ratio this is a large part of the whole.
export const rotorInertia = ({ model, count, ratio }: Gearbox) => ROTOR_INERTIA[model] * count * ratio ** 2;

// What a motor controller takes from the battery. It can also give some back while it brakes.
export const supplyCurrent = (voltage: number, current: number, batteryVoltage: number) => (voltage * current) / batteryVoltage;

// The torque at the shaft that the motors need to overcome friction, if they start to turn at this voltage.
export const frictionTorque = (gearbox: Gearbox, voltage: number) => torqueOf(gearbox, voltage, 0).torque;

/* ---- Battery ---- */
const FULL = 12.6; // volts, without a load
const RESISTANCE = 0.02; // ohms, of the battery and its wires, as in BatterySim of WPILib
const OTHER_DEVICES = 3; // amperes, for the computer, the radio and the sensors
const SMOOTHING = 0.02; // seconds. Current and voltage depend on each other, so the voltage follows slowly
const EMPTY = 4; // volts. Not less, because the current is divided by the voltage

export function createBattery() {
    let [voltage, current, lowest] = [FULL, 0, FULL];
    return {
        step(motorCurrent: number, seconds: number) {
            current = motorCurrent + OTHER_DEVICES;
            const next = Math.max(EMPTY, FULL - current * RESISTANCE);
            voltage += (next - voltage) * (1 - Math.exp(-seconds / SMOOTHING));
            lowest = Math.min(lowest, voltage);
        },
        state: () => ({ voltage, current, lowest }),
    };
}
