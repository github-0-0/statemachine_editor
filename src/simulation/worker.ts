// Runs the simulated world beside the page, so that drawing and editing do not slow it down.
import RAPIER from "@dimforge/rapier3d-compat";
import type { FieldPose } from "../core/path-drive.ts";
import { gameOf } from "../games/registry.ts";
import type { CameraView } from "./cameras.ts";
import { readFieldMesh } from "./field-mesh.ts";
import { withSolids } from "./mesh-solids.ts";
import type { ProjectCode } from "./project-code.ts";
import { createProjectRunner } from "./project-runner.ts";
import type { PartMesh, PartMotion, RobotDescription } from "./robot-description.ts";
import { controlMessages, createRobotLink, withPieceHeld, type Controls } from "./robot-link.ts";
import type { MachineState } from "./state-machines.ts";
import { createWorld, type SimulatedWorld, type WorldState } from "./world.ts";

// "waiting" for robot code to start, "old library" if it has no OutsideWorld.
export type LinkState = "waiting" | "connected" | "old library";
export interface SimulationStart {
    readonly game: string; // its id
    readonly address: string; // of the robot code
    readonly robot: RobotDescription;
    readonly meshes: readonly PartMesh[]; // of the robot model, if there is one
    readonly pose: FieldPose;
    readonly held: string | null; // the kind of piece that the robot starts with
    readonly code: ProjectCode | null; // what runs while no robot code is connected, or null for only the gamepad
}
export type ToWorker =
    | (SimulationStart & { readonly type: "start" })
    // `refill` is the kind of piece that human players put on each empty shelf by themselves.
    | { readonly type: "controls"; readonly controls: Controls; readonly refill: string | null; readonly hasEdges: boolean }
    | { readonly type: "place"; readonly pose: FieldPose; readonly held: string | null; readonly isMatch: boolean } // and starts a match, or ends one
    | { readonly type: "carry"; readonly motions: Readonly<Record<string, PartMotion>> } // of the parts that only the 3D view can move
    | { readonly type: "give"; readonly station: string; readonly kind: string } // what a human player does
    | { readonly type: "leave" }; // tells the robot code that the world ends. The page then ends the worker
export interface ShownCamera extends Omit<CameraView, "seen" | "unblocked"> {
    readonly seen: readonly number[] | null; // the AprilTags in its picture, or null if the robot code has no such camera
}
export interface SimulationReport {
    readonly state: WorldState;
    readonly link: LinkState;
    readonly usualPause: number; // seconds between two answers of the robot code
    readonly edges: Float32Array | null; // of all colliders, if wanted
    readonly cameras: readonly ShownCamera[];
    readonly estimate: FieldPose | null; // where the robot code thinks that the robot is
    readonly machines: Readonly<Record<string, MachineState>>; // by the ids, unless robot code runs them
}
export type FromWorker =
    | ({ readonly type: "state" } & SimulationReport)
    | { readonly type: "left" }
    | { readonly type: "failure"; readonly text: string };

const STEP = 4; // milliseconds, while no robot code gives the time
const LONGEST_GAP = 0.1; // seconds. After a longer pause, such as a breakpoint, the world goes on where it was
const FRAME = 16; // milliseconds between two states for the page
const CONTROLS = 20; // milliseconds between two messages of the driver station
const RETRY = 1000; // milliseconds
const PATIENCE = 3000; // milliseconds until robot code that says nothing about its motors counts as too old

const tell = (message: FromWorker) => postMessage(message);

function run(world: SimulatedWorld, robot: RobotDescription, { address, game, code, pose: start }: SimulationStart) {
    const runner = createProjectRunner(code, robot, gameOf(game).field, world);
    const names = robot.mechanisms.map(({ name }) => name);
    let link = createRobotLink(robot.drive?.name ?? null, robot.drive?.field);
    let socket: WebSocket | null = null; // only while it is open
    let openedAt = 0;
    let controls: Controls | null = null;
    let hasEdges = false;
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
            send([link.fieldMessage(gameOf(game)), link.connectMessage(true), ...link.placeMessage(pose)]);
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

    // With robot code, what its cameras see.
    const shownCameras = () => world.cameras().map(({ id, name, position, seen }): ShownCamera => ({ id, name, position, seen: socket ? link.seenBy(name) : seen }));

    // What the driver station says now.
    function stationNow() {
        const station = controls && world.control(controls);
        return station && world.isPieceHeld() ? withPieceHeld(station) : station;
    }

    // Without robot code, the editor itself does its work, as often as a motor controller does.
    function stepAlone(passed: number) {
        const station = stationNow();
        const count = Math.ceil((passed * 1000) / STEP);
        for (let i = 0; i < count; i++) world.step(runner.voltages(station, passed / count), passed / count);
    }

    setInterval(() => {
        const now = performance.now();
        const passed = Math.min((now - last) / 1000, LONGEST_GAP);
        last = now;
        if (!socket) stepAlone(passed); // otherwise, the robot code gives the time
    }, STEP);
    setInterval(() => tell({
        type: "state", state: world.state(), link: linkState(), usualPause: link.usualPause(), edges: hasEdges ? world.edges() : null,
        cameras: shownCameras(), estimate: socket && link.estimate(), machines: socket ? {} : runner.states(),
    }), FRAME);
    setInterval(() => {
        const station = socket && stationNow();
        if (station) send([...controlMessages(station), link.camerasMessage(world.cameras())]);
    }, CONTROLS);

    return (message: ToWorker) => {
        if (message.type === "controls") {
            ({ controls, hasEdges } = message);
            world.setAlliance(controls.alliance);
            world.setRefill(message.refill);
        } else if (message.type === "carry") world.carry(message.motions);
        else if (message.type === "give") world.give(message.station, message.kind);
        else if (message.type === "place") {
            pose = message.pose;
            runner.restart();
            if (message.isMatch) world.startMatch(pose, message.held);
            else world.reset(pose, message.held);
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

async function loadMesh(address: string) {
    const response = await fetch(address);
    if (!response.ok) throw new Error(`The field could not be loaded (${response.status}).`);
    return readFieldMesh(await response.arrayBuffer());
}

let handle: ((message: ToWorker) => void) | null = null;
const early: ToWorker[] = []; // what the user does while the field is loading

onmessage = async ({ data }: MessageEvent<ToWorker>) => {
    if (data.type !== "start") {
        if (handle) handle(data);
        else if (data.type !== "controls") early.push(data); // the next controls come soon
        return;
    }
    const { meshes, pose: start, held } = data;
    const game = gameOf(data.game);
    try {
        const [mesh] = await Promise.all([game.field.model ? loadMesh(game.field.model) : null, RAPIER.init()]);
        const robot = withSolids(RAPIER, data.robot, meshes);
        handle = run(createWorld(RAPIER, { game, mesh, robot, start, held }), robot, data);
        for (const message of early) handle(message);
    } catch (error) {
        tell({ type: "failure", text: (error as Error).message });
    }
};
