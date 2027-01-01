// The field simulation that is running, if any: starts and ends its worker, and passes on what the driver does.
import type { FieldPose } from "../core/path-drive.ts";
import { driverGamepad, type DriveAction } from "./gamepad.ts";
import type { PartMotion, RobotDescription } from "./robot-description.ts";
import type { Controls } from "./robot-link.ts";
import type { FromWorker, LinkState, SimulationStart, ToWorker } from "./worker.ts";
import type { WorldState } from "./world.ts";

const CONTROLS = 20; // milliseconds between two looks at the gamepad
const LONGEST_GOODBYE = 500; // milliseconds that the worker has to tell the robot code that it ends

type DriverStation = Omit<Controls, "gamepad">;
interface Session {
    readonly worker: Worker;
    readonly timer: number;
    readonly game: string;
    readonly robot: RobotDescription;
    state: WorldState | null; // null while the field is loading
    link: LinkState;
    edges: Float32Array | null; // of all colliders, while they are shown
}

let session: Session | null = null;
let refill: string | null = null;
let hasEdges = false;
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
    send({ type: "controls", refill, hasEdges, controls: { ...station, gamepad: driverGamepad(connectedGamepad(), pressedActions) } });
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

export function startSession(start: SimulationStart) {
    stopSession();
    station = { ...station, isEnabled: false };
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const { game, robot, meshes } = start;
    const started: Session = { worker, game, robot, state: null, link: "waiting", edges: null, timer: window.setInterval(sendControls, CONTROLS) };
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
        const { state, link, edges } = data;
        Object.assign(started, { state, link, edges });
        tellAll();
    };
    worker.postMessage({ type: "start", ...start } satisfies ToWorker, meshes.flatMap(({ vertices, indices }) => [vertices.buffer, indices.buffer]));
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

// Says where the parts are now that only the 3D view can move.
export const carryParts = (motions: Readonly<Record<string, PartMotion>>) => send({ type: "carry", motions });
// Puts everything back to where it started, without a match.
export const placeRobot = (pose: FieldPose) => send({ type: "place", pose, isMatch: false });
export const startMatch = (pose: FieldPose) => send({ type: "place", pose, isMatch: true });
// What the human players do: give one piece now, or put one of this kind on each empty shelf by themselves.
export const givePiece = (stationId: string, kind: string) => send({ type: "give", station: stationId, kind });
export const showEdges = (isShown: boolean) => { hasEdges = isShown; };
export const refillShelves = (kind: string | null) => { refill = kind; };
