// The models and colors of motors.
import * as store from "./store.ts";
import type { Entity, Motor, MotorColor, MotorModel } from "./types.ts";

export const MOTOR_MODELS: Readonly<Record<MotorModel, string>> = { X60: "Kraken X60", X44: "Kraken X44" };

// In the order in which motors get them, so that motors next to each other look different. g.css has the hue of each.
export const MOTOR_COLORS: readonly MotorColor[] = ["blue", "orange", "green", "pink", "sky", "yellow", "purple", "gray"];

// The first color that no motor has, or the first of those used least.
export function nextColor(motors: readonly Pick<Motor, "color">[]): MotorColor {
    const count = (color: MotorColor) => motors.filter((motor) => motor.color === color).length;
    const least = Math.min(...MOTOR_COLORS.map(count));
    return MOTOR_COLORS.find((color) => count(color) === least)!;
}

// A new motor probably is of the same model as the last one.
export function newMotorLook(): Pick<Motor, "color" | "model"> {
    const motors = store.list("motor");
    return { color: nextColor(motors), model: motors.at(-1)?.model ?? "X60" };
}

// Older projects have motors without a model and a color.
export function withMotorLooks(items: readonly Entity[]): Entity[] {
    const motors = items.filter((item) => item.kind === "motor" && item.color) as Motor[];
    return items.map((item) => {
        if (item.kind !== "motor") return item;
        const motor: Motor = { ...item, model: item.model ?? "X60", color: item.color ?? nextColor(motors) };
        if (!item.color) motors.push(motor);
        return motor;
    });
}
