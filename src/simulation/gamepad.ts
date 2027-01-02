// Turns a gamepad of the browser, or the keyboard, into what WPILib's driver station would send. Pure.
import type { Gamepad } from "./robot-link.ts";

const BUTTONS = 15; // of Gamepad.Button in WPILib 2027
// For each button of the browser's "standard" mapping, its number in WPILib. The triggers (6 and 7) are axes there.
const FROM_STANDARD = [0, 1, 2, 3, 9, 10, null, null, 4, 6, 7, 8, 11, 12, 13, 14, 5];
const [LEFT_X, LEFT_Y, RIGHT_X, , LEFT_TRIGGER, RIGHT_TRIGGER] = [0, 1, 2, 3, 4, 5];
// The names that triggers of a project use.
const BUTTON_NUMBERS: Readonly<Record<string, number>> = {
    a: 0, b: 1, x: 2, y: 3, back: 4, start: 6, leftStick: 7, rightStick: 8, leftBumper: 9, rightBumper: 10, povUp: 11, povDown: 12, povLeft: 13, povRight: 14,
};
const SLOW = 0.5; // of a full stick, which is a quarter of the speed
const PRESSED = 0.5; // of a trigger, as in the exported Java code

export function isPressed({ axes, buttons }: Gamepad, name: string) {
    if (name === "leftTrigger") return axes[LEFT_TRIGGER] > PRESSED;
    if (name === "rightTrigger") return axes[RIGHT_TRIGGER] > PRESSED;
    return buttons[BUTTON_NUMBERS[name]] ?? false;
}

// What a key can do: move an axis or press a button. `key` is a KeyboardEvent.code, so it is at the same place on every
// keyboard.
interface ActionDescription {
    readonly id: string;
    readonly label: string;
    readonly key: string; // at first
    readonly axis?: readonly [axis: number, value: number];
    readonly button?: number;
}
export const DRIVE_ACTIONS = [
    { id: "away", label: "Drive away", key: "KeyW", axis: [LEFT_Y, -1] },
    { id: "back", label: "Drive back", key: "KeyS", axis: [LEFT_Y, 1] },
    { id: "left", label: "Drive left", key: "KeyA", axis: [LEFT_X, -1] },
    { id: "right", label: "Drive right", key: "KeyD", axis: [LEFT_X, 1] },
    { id: "turnLeft", label: "Turn left", key: "KeyQ", axis: [RIGHT_X, -1] },
    { id: "turnRight", label: "Turn right", key: "KeyE", axis: [RIGHT_X, 1] },
    { id: "slow", label: "Move slowly while held", key: "ShiftLeft" },
    { id: "a", label: "Button A", key: "Digit1", button: 0 },
    { id: "b", label: "Button B", key: "Digit2", button: 1 },
    { id: "x", label: "Button X", key: "Digit3", button: 2 },
    { id: "y", label: "Button Y", key: "Digit4", button: 3 },
    { id: "leftBumper", label: "Left bumper", key: "Digit5", button: 9 },
    { id: "rightBumper", label: "Right bumper", key: "Digit6", button: 10 },
    { id: "leftTrigger", label: "Left trigger", key: "Digit7", axis: [LEFT_TRIGGER, 1] },
    { id: "rightTrigger", label: "Right trigger", key: "Digit8", axis: [RIGHT_TRIGGER, 1] },
    { id: "humanPlayer", label: "Human player gives a piece", key: "KeyH" }, // not part of the gamepad
] as const satisfies readonly ActionDescription[];
export type DriveAction = (typeof DRIVE_ACTIONS)[number]["id"];
export type DriveKeys = Readonly<Record<DriveAction, string>>;
export const DEFAULT_KEYS = Object.fromEntries(DRIVE_ACTIONS.map(({ id, key }) => [id, key])) as DriveKeys;

// Keys that the browser or the page needs. An unknown key has no code.
export const isUsableKey = (code: string) => code !== "" && !/^(Escape|Tab|CapsLock|ContextMenu|F\d+|(Control|Alt|Meta|OS).*)$/.test(code);

// As on a US keyboard, such as "W", "7", "Arrow Up" or "Space".
export const keyName = (code: string) => code.replace(/^(Key|Digit)/, "").replace(/([a-z])([A-Z0-9])/g, "$1 $2");

// If another action has this key, the two swap theirs, so that no key does two things.
export function withKey(keys: DriveKeys, action: DriveAction, code: string): DriveKeys {
    const other = DRIVE_ACTIONS.find(({ id }) => keys[id] === code)?.id;
    return { ...keys, ...(other && { [other]: keys[action] }), [action]: code };
}

export function keyHelp(keys: DriveKeys) {
    const names = (...actions: readonly DriveAction[]) => actions.map((action) => keyName(keys[action])).join(", ");
    return `${names("away", "left", "back", "right")} drive, and ${names("turnLeft", "turnRight")} turn, slowly with ${names("slow")}. `
        + `If only the gamepad moves the robot, ${names("leftTrigger")} pulls a piece in and ${names("rightTrigger")} pushes it out.`;
}

interface BrowserGamepad {
    readonly axes: readonly number[];
    readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

// A gamepad that lies still and the keyboard work together. `actions` are the ids of those whose keys are down.
export function driverGamepad(pad: BrowserGamepad | null, actions: ReadonlySet<string>): Gamepad {
    const axes = [0, 1, 2, 3].map((axis) => pad?.axes[axis] ?? 0);
    axes.push(pad?.buttons[6]?.value ?? 0, pad?.buttons[7]?.value ?? 0);
    const buttons = Array<boolean>(BUTTONS).fill(false);
    pad?.buttons.forEach(({ pressed }, i) => {
        const button = FROM_STANDARD[i];
        if (pressed && typeof button === "number") buttons[button] = true;
    });
    const isStick = (axis: number) => axis <= RIGHT_X;
    for (const { id, axis, button } of DRIVE_ACTIONS as readonly ActionDescription[]) {
        if (!actions.has(id)) continue;
        if (axis) axes[axis[0]] += axis[1] * (isStick(axis[0]) && actions.has("slow") ? SLOW : 1);
        if (button !== undefined) buttons[button] = true;
    }
    return { axes: axes.map((value) => Math.min(1, Math.max(-1, value))), buttons };
}
