// Turns a gamepad of the browser, or the keyboard, into what WPILib's driver station would send. Pure.
import type { Gamepad } from "./robot-link.ts";

const BUTTONS = 15; // of Gamepad.Button in WPILib 2027
// For each button of the browser's "standard" mapping, its number in WPILib. The triggers (6 and 7) are axes there.
const FROM_STANDARD = [0, 1, 2, 3, 9, 10, null, null, 4, 6, 7, 8, 11, 12, 13, 14, 5];
const [LEFT_X, LEFT_Y, RIGHT_X, , LEFT_TRIGGER, RIGHT_TRIGGER] = [0, 1, 2, 3, 4, 5];

// What a key does, by its KeyboardEvent.code, so it is at the same place on every keyboard.
const AXIS_KEYS: Readonly<Record<string, readonly [axis: number, value: number]>> = {
    KeyW: [LEFT_Y, -1], KeyS: [LEFT_Y, 1], KeyA: [LEFT_X, -1], KeyD: [LEFT_X, 1],
    KeyQ: [RIGHT_X, -0.6], KeyE: [RIGHT_X, 0.6], Digit7: [LEFT_TRIGGER, 1], Digit8: [RIGHT_TRIGGER, 1],
};
const BUTTON_KEYS: Readonly<Record<string, number>> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 9, Digit6: 10 };
export const KEY_HELP = "W A S D drive, Q and E turn. 1 to 4 are the buttons A, B, X and Y, 5 and 6 the bumpers, 7 and 8 the triggers. Without robot code, the left trigger pulls a piece in and the right one pushes it out.";

export const isDriveKey = (code: string) => code in AXIS_KEYS || code in BUTTON_KEYS;

interface BrowserGamepad {
    readonly axes: readonly number[];
    readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

// A gamepad that lies still and the keyboard work together. `keys` are the codes of the keys that are down.
export function driverGamepad(pad: BrowserGamepad | null, keys: ReadonlySet<string>): Gamepad {
    const axes = [0, 1, 2, 3].map((axis) => pad?.axes[axis] ?? 0);
    axes.push(pad?.buttons[6]?.value ?? 0, pad?.buttons[7]?.value ?? 0);
    const buttons = Array<boolean>(BUTTONS).fill(false);
    pad?.buttons.forEach(({ pressed }, i) => {
        const button = FROM_STANDARD[i];
        if (pressed && typeof button === "number") buttons[button] = true;
    });
    for (const key of keys) {
        if (key in AXIS_KEYS) {
            const [axis, value] = AXIS_KEYS[key];
            axes[axis] += value;
        } else if (key in BUTTON_KEYS) buttons[BUTTON_KEYS[key]] = true;
    }
    return { axes: axes.map((value) => Math.min(1, Math.max(-1, value))), buttons };
}
