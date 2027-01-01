// The simulated world: the 2023 field with its charge stations, cones and cubes, and the robot on it.
// Its coordinates are those of the 3D view: the origin is the middle of the field, X points away from the blue alliance,
// and Y up. A robot with the heading 0 faces along X.
import type { RigidBody, Rotation, Vector } from "@dimforge/rapier3d-compat";
import type { FieldPose } from "../core/path-drive.ts";
import { createChargeStation, STATIONS } from "./charge-station.ts";
import { createDrive } from "./drive.ts";
import type { FieldMesh } from "./field-mesh.ts";
import { createIntake, type PartMotion } from "./intake.ts";
import { createMechanism } from "./mechanism.ts";
import { createBattery } from "./motors.ts";
import { GROUPS, type Physics } from "./physics.ts";
import type { RobotDescription } from "./robot-description.ts";
import { turned } from "./vectors.ts";

export const FIELD_2023 = { length: 16.54, width: 8.01 }; // meters
export type PieceType = "cone" | "cube";
export const CONE = { height: 0.325, base: 0.213, baseHeight: 0.02, radius: 0.085, mass: 0.653 };
export const CUBE = { size: 0.24, rounding: 0.03, mass: 0.071 };

const GRAVITY = 9.81;
const LONGEST_STEP = 0.004; // seconds
const CENTER_OF_MASS = 0.2; // meters above the floor. A guess, like the height for the inertia
const ROBOT_HEIGHT = 0.5;
const BUMPERS = { from: 0.05, to: 0.2 }; // meters above the floor
const DEGREES = 180 / Math.PI;

// The four staging marks on each side. Teams choose what is on them, so this is only an example.
const PIECES: readonly { readonly type: PieceType; readonly x: number; readonly z: number }[] = [-1.2, 1.2].flatMap((x) =>
    [3.09, 1.87, 0.65, -0.57].map((z, i) => ({ type: i % 2 ? "cone" as const : "cube" as const, x, z })));

export interface Placed {
    readonly position: Vector;
    readonly rotation: Rotation;
}
export interface Voltages {
    readonly mechanisms: Readonly<Record<string, number>>; // by the subsystem's name. A missing one gets 0 V
    readonly modules: readonly { readonly drive: number; readonly steer: number }[]; // empty without a drive
}
export type WorldState = ReturnType<SimulatedWorld["state"]>;
export type SimulatedWorld = ReturnType<typeof createWorld>;

const headingTurn = (heading: number): Rotation => ({ x: 0, y: Math.sin(heading / DEGREES / 2), z: 0, w: Math.cos(heading / DEGREES / 2) });
const placeOf = (body: RigidBody): Placed => ({ position: { ...body.translation() }, rotation: { ...body.rotation() } });

// `RAPIER` has to be initialized. `mesh` is the field, or null for only its floor and an edge.
export function createWorld(RAPIER: Physics, mesh: FieldMesh | null, robot: RobotDescription, start: FieldPose) {
    const { ColliderDesc, RigidBodyDesc, TriMeshFlags } = RAPIER;
    const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    const fixed = (collider: InstanceType<typeof ColliderDesc>) => world.createCollider(collider.setCollisionGroups(GROUPS.field).setFriction(0.7));

    /* ---- Field ---- */
    fixed(ColliderDesc.cuboid(15, 0.5, 15).setTranslation(0, -0.5, 0));
    if (mesh) fixed(ColliderDesc.trimesh(mesh.vertices, mesh.indices, TriMeshFlags.FIX_INTERNAL_EDGES));
    // Behind the walls of the field, so that nothing that is fast enough to pass through them is lost.
    for (const side of [-1, 1]) {
        fixed(ColliderDesc.cuboid(0.5, 2, 6).setTranslation(side * (FIELD_2023.length / 2 + 0.5), 2, 0));
        fixed(ColliderDesc.cuboid(12, 2, 0.5).setTranslation(0, 2, side * (FIELD_2023.width / 2 + 0.5)));
    }
    const stations = STATIONS.map((middle) => createChargeStation({ RAPIER, world }, middle));

    /* ---- Cones and cubes ---- */
    function shapesOf(type: PieceType) {
        if (type === "cube") {
            const half = CUBE.size / 2 - CUBE.rounding;
            return [ColliderDesc.roundCuboid(half, half, half, CUBE.rounding).setMass(CUBE.mass).setRestitution(0.4).setFriction(0.8)];
        }
        const rubber = (shape: InstanceType<typeof ColliderDesc>, mass: number) => shape.setMass(mass).setFriction(0.9).setRestitution(0.1);
        const [base, body] = [CONE.baseHeight, CONE.height - CONE.baseHeight];
        return [
            rubber(ColliderDesc.cuboid(CONE.base / 2, base / 2, CONE.base / 2).setTranslation(0, (base - CONE.height) / 2, 0), CONE.mass / 2),
            rubber(ColliderDesc.cone(body / 2, CONE.radius).setTranslation(0, base / 2, 0), CONE.mass / 2),
        ];
    }
    const heightOf = (type: PieceType) => (type === "cube" ? CUBE.size : CONE.height) / 2;
    const pieces = PIECES.map((place) => {
        const body = world.createRigidBody(RigidBodyDesc.dynamic().setTranslation(place.x, heightOf(place.type), place.z).setCcdEnabled(true).setAngularDamping(0.5));
        for (const shape of shapesOf(place.type)) world.createCollider(shape.setCollisionGroups(GROUPS.piece), body);
        return { ...place, body };
    });

    /* ---- Robot ---- */
    const { size, mass } = robot;
    const inertiaOf = (a: number, b: number) => (mass * (a ** 2 + b ** 2)) / 12;
    // The drive applies gravity itself, or the robot would creep down a slope while its wheels hold it.
    const frame = world.createRigidBody((robot.drive ? RigidBodyDesc.dynamic() : RigidBodyDesc.fixed()).setCanSleep(false).setCcdEnabled(true).setGravityScale(0).setAdditionalMassProperties(
        mass, { x: size.offsetX, y: CENTER_OF_MASS, z: -size.offsetY },
        { x: inertiaOf(size.width, ROBOT_HEIGHT), y: inertiaOf(size.width, size.length), z: inertiaOf(size.length, ROBOT_HEIGHT) }, headingTurn(0)));
    world.createCollider(ColliderDesc.cuboid(size.length / 2, (BUMPERS.to - BUMPERS.from) / 2, size.width / 2).setDensity(0)
        .setTranslation(size.offsetX, (BUMPERS.to + BUMPERS.from) / 2, -size.offsetY).setFriction(0.5).setCollisionGroups(GROUPS.frame), frame);

    function placeRobot({ x, y, heading }: FieldPose) {
        frame.setTranslation({ x: x - FIELD_2023.length / 2, y: 0, z: FIELD_2023.width / 2 - y }, true);
        frame.setRotation(headingTurn(heading), true);
        frame.setLinvel({ x: 0, y: 0, z: 0 }, true);
        frame.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    placeRobot(start);
    world.timestep = 1e-6;
    world.step(); // the engine works out masses and finds colliders only in a step

    const drive = robot.drive && createDrive(RAPIER, world, frame, robot.drive, GRAVITY);
    const mechanisms = new Map(robot.mechanisms.map((mechanism) => [mechanism.name, { id: mechanism.id, ...createMechanism(mechanism) }]));
    const intake = robot.intake && createIntake(robot.intake, frame, pieces);
    const battery = createBattery();
    let yaw = start.heading; // degrees. It counts whole turns, as a gyro does
    let seconds = 0;

    function stepOnce(voltages: Voltages, passed: number) {
        const { voltage } = battery.state();
        const limited = (wanted = 0) => Math.min(voltage, Math.max(-voltage, wanted));
        let current = 0;
        let intakeVoltage = 0;
        for (const [name, mechanism] of mechanisms) {
            const applied = limited(voltages.mechanisms[name]);
            const isIntake = name === robot.intake?.mechanism;
            if (isIntake) intakeVoltage = applied;
            const blocked = isIntake ? intake!.blocked() : 0;
            current += mechanism.step(applied, voltage, passed, blocked);
        }
        frame.setLinvel({ ...frame.linvel(), y: frame.linvel().y - GRAVITY * passed }, true);
        if (drive) {
            const modules = drive.modules().map((_, i) => ({ drive: limited(voltages.modules[i]?.drive), steer: limited(voltages.modules[i]?.steer) }));
            current += drive.step(modules, voltage, passed, (collider, point, impulse) => { stations.some((station) => station.push(collider, point, impulse)); });
        }
        battery.step(current, passed);
        for (const station of stations) station.step(passed);
        yaw += frame.angvel().y * DEGREES * passed;
        world.timestep = passed;
        world.step();
        if (intake) intake.step(mechanisms.get(robot.intake!.mechanism)!.state().speed, intakeVoltage, passed);
        seconds += passed;
    }

    // Measured on the robot, in degrees. Positive pitch is nose down and positive roll is right side down, as WPILib turns
    // about its axes.
    function gyro() {
        const rotation = frame.rotation();
        const [forward, up, left] = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }].map((axis) => turned(rotation, axis));
        return { yaw, yawRate: frame.angvel().y * DEGREES, pitch: -Math.asin(forward.y) * DEGREES, roll: Math.atan2(left.y, up.y) * DEGREES };
    }

    return {
        step(voltages: Voltages, passed: number) {
            const count = Math.ceil(passed / LONGEST_STEP - 1e-6);
            for (let i = 0; i < count; i++) stepOnce(voltages, passed / count);
        },
        // Puts everything back. The mechanisms and wheels stay as they are, because the robot code knows them.
        reset(next: FieldPose) {
            intake?.release();
            placeRobot(next);
            yaw = next.heading;
            drive?.reset();
            for (const station of stations) station.reset();
            for (const { type, x, z, body } of pieces) {
                body.setTranslation({ x, y: heightOf(type), z }, true);
                body.setRotation(headingTurn(0), true);
                body.setLinvel({ x: 0, y: 0, z: 0 }, true);
                body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            }
        },
        sensors: () => ({
            battery: battery.state().voltage, gyro: gyro(), modules: drive?.rotors() ?? [],
            mechanisms: Object.fromEntries([...mechanisms].map(([name, mechanism]) => [name, mechanism.rotor()])),
        }),
        // Says where the part with the intake is now.
        moveIntake: (motion: PartMotion) => intake?.move(motion),
        // Whether the intake has a piece all the way in, where its sensor sees it.
        isPieceHeld: () => intake?.state()?.isHeld ?? false,
        state() {
            const { x, z } = frame.translation();
            const gripped = intake?.state();
            return {
                seconds, robot: placeOf(frame), battery: battery.state(), speed: Math.hypot(frame.linvel().x, frame.linvel().z),
                pose: { x: x + FIELD_2023.length / 2, y: FIELD_2023.width / 2 - z, heading: yaw } satisfies FieldPose,
                modules: drive?.modules() ?? [], stations: stations.map((station) => station.tilt()),
                intake: gripped ? { type: gripped.piece.type, isHeld: gripped.isHeld } : null,
                pieces: pieces.map(({ type, body }) => ({ type, ...placeOf(body) })),
                mechanisms: [...mechanisms.values()].map(({ id, state }) => ({ id, ...state() })),
            };
        },
        free: () => world.free(),
    };
}
