// The field simulation that is running, if any: starts and ends its worker, and passes on what the driver does.
import type { FieldPose } from "../core/path-drive.ts";
import { driverGamepad, type DriveAction } from "./gamepad.ts";
import type { PartMotion } from "./intake.ts";
import type { RobotDescription } from "./robot-description.ts";
import type { Controls } from "./robot-link.ts";
import type { FromWorker, LinkState, ToWorker } from "./worker.ts";
import type { WorldState } from "./world.ts";

export const FIELD_2023_MODEL = new URL("../../vendor/advantagescope/field23.glb", import.meta.url).href;
const CONTROLS = 20; // milliseconds between two looks at the gamepad
const LONGEST_GOODBYE = 500; // milliseconds that the worker has to tell the robot code that it ends

type DriverStation = Omit<Controls, "gamepad">;
interface Session {
    readonly worker: Worker;
    readonly timer: number;
    readonly robot: RobotDescription;
    state: WorldState | null; // null while the field is loading
    link: LinkState;
}
export interface SessionStart {
    readonly address: string;
    readonly robot: RobotDescription;
    readonly pose: FieldPose;
}

let session: Session | null = null;
let station: DriverStation = { isEnabled: false, mode: "teleop", alliance: "blue", sensors: [] };
const pressedActions = new Set<DriveAction>(); // whose keys are down
const listeners: ((failure?: string) => void)[] = [];

export const currentSession = () => session;
export const driverStation = () => station;

// Called with each new state of the world and when the simulation starts or ends, with a text if that was a failure.
export function onSession(listener: (failure?: string) => void) {
    listeners.push(listener);
}
const tellAll = (failure?: string) => { for (const listener of listeners) listener(failure); };
const send = (message: ToWorker) => session?.worker.postMessage(message);

export const connectedGamepad = () => navigator.getGamepads?.().find((pad) => pad?.connected) ?? null;

function sendControls() {
    send({ type: "controls", controls: { ...station, gamepad: driverGamepad(connectedGamepad(), pressedActions) } });
}

export function setDriverStation(changes: Partial<DriverStation>) {
    station = { ...station, ...changes };
    sendControls();
}
export function pressAction(action: DriveAction, isDown: boolean) {
    if (isDown) pressedActions.add(action);
    else pressedActions.delete(action);
}
export const releaseActions = () => pressedActions.clear();

export function startSession({ address, robot, pose }: SessionStart) {
    stopSession();
    station = { ...station, isEnabled: false };
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const started: Session = { worker, robot, state: null, link: "waiting", timer: window.setInterval(sendControls, CONTROLS) };
    session = started;
    const fail = (text: string) => {
        if (session !== started) return;
        end(started);
        worker.terminate();
        tellAll(text);
    };
    worker.onerror = ({ message }) => fail(message || "The simulation could not start in this browser.");
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === "failure") return fail(data.text);
        if (data.type !== "state" || session !== started) return;
        started.state = data.state;
        started.link = data.link;
        tellAll();
    };
    send({ type: "start", field: FIELD_2023_MODEL, address, robot, pose });
    tellAll();
}

function end(ending: Session) {
    clearInterval(ending.timer);
    session = null;
    station = { ...station, isEnabled: false };
}

export function stopSession() {
    if (!session) return;
    const { worker } = session;
    end(session);
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => { if (data.type === "left") worker.terminate(); };
    worker.postMessage({ type: "leave" } satisfies ToWorker);
    setTimeout(() => worker.terminate(), LONGEST_GOODBYE);
    tellAll();
}

// Says where the part with the intake is now. Only the 3D view knows that.
export const moveIntake = (motion: PartMotion) => send({ type: "intake", motion });
export const placeRobot = (pose: FieldPose) => send({ type: "place", pose });
