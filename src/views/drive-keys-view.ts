// The keys of the Simulation tab: a list to change them, and what happens when one is pressed.
import { DEFAULT_KEYS, DRIVE_ACTIONS, isUsableKey, keyName, withKey, type DriveAction, type DriveKeys } from "../simulation/gamepad.ts";
import { currentSession, pressAction, releaseActions } from "../simulation/session.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { button, buttonRow, element, field } from "../ui/controls.ts";
import { isModalOpen } from "../ui/modal.ts";
import { keyed } from "../ui/redraw.ts";
import { changeSettings, simulationSettings } from "./field-simulation-settings.ts";

let waitingFor: DriveAction | null = null; // the action that gets the next key

export const driveKeys = (): DriveKeys => ({ ...DEFAULT_KEYS, ...simulationSettings().keys });

function changeKeys(keys: DriveKeys) {
    releaseActions(); // the key that is down may mean something else now
    changeSettings({ keys });
}

export function keyList(render: () => void) {
    const keys = driveKeys();
    const list = keyed("key list", element("details", "", "simulation-keys"));
    const rows = DRIVE_ACTIONS.map(({ id, label }) => {
        const isWaiting = waitingFor === id;
        const change = button(isWaiting ? "Press a key…" : keyName(keys[id]), `Change the key for ${label}`, () => {
            waitingFor = id;
            render();
        });
        change.setAttribute("aria-pressed", String(isWaiting));
        return keyed(id, field(label, change));
    });
    const reset = button("Reset keys", "Bring the first keys back", () => {
        changeKeys(DEFAULT_KEYS);
        render();
    });
    list.append(element("summary", "Change keys"), ...rows, buttonRow(reset));
    return list;
}

function assignKey(action: DriveAction, code: string) {
    if (code === "Escape") return;
    if (!isUsableKey(code)) return showBanner("The browser needs this key. Choose another one.");
    clearError();
    changeKeys(withKey(driveKeys(), action, code));
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && target.matches("select, textarea, input:not([type=checkbox])");

export function setupDriveKeys(isActive: () => boolean, render: () => void, givePiece: () => void) {
    const actionOf = ({ code, target }: KeyboardEvent) => (isTyping(target) ? undefined : DRIVE_ACTIONS.find(({ id }) => driveKeys()[id] === code)?.id);

    // Before all others, because the next key belongs to the list, whatever it does elsewhere.
    window.addEventListener("keydown", (event) => {
        if (!waitingFor || !isActive()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return; // such as Enter, which chose the action and is still down
        const action = waitingFor;
        waitingFor = null;
        // Or Space would click the button again when it goes up.
        window.addEventListener("keyup", (up) => up.preventDefault(), { capture: true, once: true });
        assignKey(action, event.code);
        render();
    }, true);
    window.addEventListener("pointerdown", () => {
        if (!waitingFor) return;
        waitingFor = null;
        render();
    }, true);

    window.addEventListener("keydown", (event) => {
        if (!currentSession() || !isActive() || isModalOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
        const action = actionOf(event);
        if (!action) return;
        event.preventDefault(); // Space must not press a button, and the arrows must not scroll
        if (action === "humanPlayer" && !event.repeat) givePiece();
        pressAction(action, true);
    });
    window.addEventListener("keyup", (event) => {
        const action = DRIVE_ACTIONS.find(({ id }) => driveKeys()[id] === event.code)?.id;
        if (!action) return;
        if (currentSession() && isActive() && actionOf(event)) event.preventDefault();
        pressAction(action, false);
    });
    window.addEventListener("blur", releaseActions);
}
