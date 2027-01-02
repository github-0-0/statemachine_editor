// Runs the simulated world beside the page, so that drawing and editing do not slow it down.
import RAPIER from "@dimforge/rapier3d-compat";
import type { FieldPose } from "../core/path-drive.ts";
import { driveWithGamepad, intakeWithGamepad } from "./built-in-driver.ts";
import { readFieldMesh } from "./field-mesh.ts";
import type { PartMotion } from "./intake.ts";
import { controlMessages, createRobotLink, withPieceHeld, type Controls } from "./robot-link.ts";
import type { RobotDescription } from "./robot-description.ts";
import { createWorld, type SimulatedWorld, type Voltages, type WorldState } from "./world.ts";

// "waiting" for robot code to start, "old library" if it has no OutsideWorld.
export type LinkState = "waiting" | "connected" | "old library";
export type ToWorker =
    | { readonly type: "start"; readonly field: string; readonly address: string; readonly robot: RobotDescription; readonly pose: FieldPose }
    | { readonly type: "controls"; readonly controls: Controls }
    | { readonly type: "place"; readonly pose: FieldPose }
    | { readonly type: "intake"; readonly motion: PartMotion }
    | { readonly type: "leave" }; // tells the robot code that the world ends. The page then ends the worker
export type FromWorker =
    | { readonly type: "state"; readonly state: WorldState; readonly link: LinkState }
    | { readonly type: "left" }
    | { readonly type: "failure"; readonly text: string };

const STEP = 4; // milliseconds, while no robot code gives the time
const LONGEST_GAP = 0.1; // seconds. After a longer pause, such as a breakpoint, the world goes on where it was
const FRAME = 16; // milliseconds between two states for the page
const CONTROLS = 20; // milliseconds between two messages of the driver station
const RETRY = 1000; // milliseconds
const PATIENCE = 3000; // milliseconds until robot code that says nothing about its motors counts as too old

const tell = (message: FromWorker) => postMessage(message);

function run(world: SimulatedWorld, robot: RobotDescription, address: string, start: FieldPose) {
    const names = robot.mechanisms.map(({ name }) => name);
    let link = createRobotLink(robot.drive?.name ?? null, robot.drive?.field);
    let socket: WebSocket | null = null; // only while it is open
    let openedAt = 0;
    let controls: Controls | null = null;
    let pose = start;
    let last = performance.now();
    let isLeaving = false;

    const send = (messages: readonly string[]) => { for (const message of messages) socket?.send(message); };
    const linkState = (): LinkState => {
        if (!socket) return "waiting";
        return !link.isWorldKnown() && performance.now() - openedAt > PATIENCE ? "old library" : "connected";
    };

    function connect() {
        const next = new WebSocket(address);
        next.onopen = () => {
            socket = next;
            openedAt = performance.now();
            link = createRobotLink(robot.drive?.name ?? null, robot.drive?.field);
            send([link.connectMessage(true), ...link.placeMessage(pose)]);
        };
        next.onmessage = ({ data }) => {
            const passed = link.receive(data);
            if (passed === null) return;
            if (passed > 0) world.step(link.voltages(names), Math.min(passed, LONGEST_GAP));
            send(link.sensorMessages(world.sensors()));
        };
        next.onclose = () => {
            socket = null;
            if (!isLeaving) setTimeout(connect, RETRY);
        };
    }
    connect();

    // Without robot code, the gamepad moves the robot directly.
    function driverVoltages(): Voltages {
        if (!controls?.isEnabled) return { mechanisms: {}, modules: [] };
        const { gamepad, alliance } = controls;
        return {
            mechanisms: robot.intake ? intakeWithGamepad(gamepad, robot.intake) : {},
            modules: robot.drive ? driveWithGamepad(gamepad, robot.drive, world, alliance) : [],
        };
    }

    setInterval(() => {
        const now = performance.now();
        const passed = Math.min((now - last) / 1000, LONGEST_GAP);
        last = now;
        if (socket) return; // the robot code gives the time
        world.step(driverVoltages(), passed);
    }, STEP);
    setInterval(() => tell({ type: "state", state: world.state(), link: linkState() }), FRAME);
    setInterval(() => { if (controls) send(controlMessages(world.isPieceHeld() ? withPieceHeld(controls) : controls)); }, CONTROLS);

    return (message: ToWorker) => {
        if (message.type === "controls") controls = message.controls;
        else if (message.type === "intake") world.moveIntake(message.motion);
        else if (message.type === "place") {
            pose = message.pose;
            world.reset(pose);
            send(link.placeMessage(pose));
        } else if (message.type === "leave") {
            isLeaving = true;
            if (controls) send(controlMessages({ ...controls, isEnabled: false }));
            send([link.connectMessage(false)]);
            socket?.close();
            tell({ type: "left" });
        }
    };
}

let handle: ((message: ToWorker) => void) | null = null;
onmessage = async ({ data }: MessageEvent<ToWorker>) => {
    if (data.type !== "start") return handle?.(data);
    try {
        const [response] = await Promise.all([fetch(data.field), RAPIER.init()]);
        if (!response.ok) throw new Error(`The field could not be loaded (${response.status}).`);
        const world = createWorld(RAPIER, readFieldMesh(await response.arrayBuffer()), data.robot, data.pose);
        handle = run(world, data.robot, data.address, data.pose);
    } catch (error) {
        tell({ type: "failure", text: (error as Error).message });
    }
};
