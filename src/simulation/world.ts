// The simulated world: the field of a game with all that lies on it, and the robot. What is special about one game is in
// src/games. The coordinates are those of the 3D view, see game.ts. A robot with the heading 0 faces along X.
import type { Collider, ColliderDesc, RigidBody, Rotation, Vector } from "@dimforge/rapier3d-compat";
import type { FieldPose } from "../core/path-drive.ts";
import { wrapAngle } from "../core/path-file.ts";
import { ALLIANCES, isInside, type Alliance, type AllianceScore, type Game, type HumanStation, type Placed } from "../games/game.ts";
import { createCameras } from "./cameras.ts";
import { createDrive } from "./drive.ts";
import type { FieldMesh } from "./field-mesh.ts";
import { createMatch } from "./match.ts";
import { createMechanism, type Mechanism } from "./mechanism.ts";
import { createBattery } from "./motors.ts";
import { GRAVITY, GROUPS, LOOK_AHEAD, type Physics } from "./physics.ts";
import { createRobotBodies, placeOfBody, type DrivenBody } from "./robot-bodies.ts";
import type { PartMotion, RobotDescription } from "./robot-description.ts";
import { createRollers, type RollerPiece } from "./rollers.ts";
import { colliderOf } from "./solids.ts";
import { add, length, product, scaled, turnAbout, turnBetween, turned } from "./vectors.ts";

const LONGEST_STEP = 0.004; // seconds
const SOLVER_ROUNDS = 8; // of the engine for each step. An arm with a heavy end needs more than the usual 4
const FIELD_FRICTION = 0.7;
const TAPE = 0.01; // meters above the floor. What is lower is only drawn
const DEGREES = 180 / Math.PI;
const WATCH = 0.1; // seconds between two looks of the referee and the human players
const SURFACE = 0.03; // meters in front of an AprilTag that count as the tag, because it is on something
const NEAR_ROBOT = 2.5; // meters. A piece farther away cannot touch the robot

export interface Voltages {
    readonly mechanisms: Readonly<Record<string, number>>; // by the subsystem's name. A missing one gets 0 V
    readonly modules: readonly { readonly drive: number; readonly steer: number }[]; // empty without a drive
}
export interface ShownPiece extends Placed {
    readonly id: number; // stays the same as long as the piece exists
    readonly kind: string;
}
export type WorldState = ReturnType<SimulatedWorld["state"]>;
export type SimulatedWorld = ReturnType<typeof createWorld>;

interface Piece extends RollerPiece {
    readonly id: number;
    readonly name: string; // of its kind
    readonly colliders: readonly Collider[];
}

const pull = (body: RigidBody, seconds: number) => body.setLinvel({ ...body.linvel(), y: body.linvel().y - GRAVITY * seconds }, false);
const headingTurn = (heading: number): Rotation => turnAbout({ x: 0, y: 1, z: 0 }, heading / DEGREES);
function headingOf(rotation: Rotation) {
    const ahead = turned(rotation, { x: 1, y: 0, z: 0 });
    return Math.atan2(-ahead.z, ahead.x) * DEGREES;
}

// The triangles of the field without those that `solids` of the game replaces, and without the tape on the carpet. The floor
// is flat, or bumpers would catch on the edge of a tape when the robot brakes and its nose goes down.
function withoutReplaced({ vertices, indices }: FieldMesh, { field: { leftOut } }: Game) {
    const isLeftOut = (first: number) => {
        const corners = [0, 1, 2].map((corner) => indices[first + corner] * 3);
        if (corners.every((at) => vertices[at + 1] < TAPE)) return true;
        const middleOf = (axis: number) => corners.reduce((sum, at) => sum + vertices[at + axis], 0) / 3;
        const middle = { x: middleOf(0), y: middleOf(1), z: middleOf(2) };
        return leftOut.some((box) => isInside(box, middle));
    };
    const kept: number[] = [];
    for (let i = 0; i < indices.length; i += 3) if (!isLeftOut(i)) kept.push(indices[i], indices[i + 1], indices[i + 2]);
    return Uint32Array.from(kept);
}

export interface WorldSetup {
    readonly game: Game;
    readonly mesh: FieldMesh | null; // null for only the floor and the game's own solids
    readonly robot: RobotDescription;
    readonly start: FieldPose;
    readonly alliance?: Alliance;
    readonly held?: string | null; // the kind of piece that the robot starts with
}

// `RAPIER` has to be initialized.
export function createWorld(RAPIER: Physics, { game, mesh, robot, start, alliance: firstAlliance = "blue", held = null }: WorldSetup) {
    const { ColliderDesc: Desc, RigidBodyDesc } = RAPIER;
    const { field } = game;
    const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    world.numSolverIterations = SOLVER_ROUNDS;
    world.integrationParameters.maxCcdSubsteps = 0; // slower than everything else together. LOOK_AHEAD is enough

    /* ---- Field ---- */
    const fixed = (shape: ColliderDesc | null, friction = FIELD_FRICTION) =>
        shape && world.createCollider(shape.setCollisionGroups(GROUPS.field).setFriction(friction));
    fixed(Desc.cuboid(15, 0.5, 15).setTranslation(0, -0.5, 0));
    // Without FIX_INTERNAL_EDGES, which needs triangles that all face outward. Those of the model do not, and then the engine
    // sometimes pushed a robot that only touched the grid right through it.
    const fieldMesh = mesh && fixed(Desc.trimesh(mesh.vertices, withoutReplaced(mesh, game)));
    for (const solid of field.solids) fixed(colliderOf(RAPIER, solid), solid.friction);
    for (const wall of field.walls) fixed(colliderOf(RAPIER, wall));
    const moving = game.moving.map(({ create }) => create({ RAPIER, world }));

    /* ---- Pieces ---- */
    let pieces: Piece[] = [];
    let nextId = 0;

    function addPiece(name: string, { position, rotation }: Placed, velocity?: Vector) {
        const kind = game.kinds[name];
        const body = world.createRigidBody(RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z).setRotation(rotation).setSoftCcdPrediction(LOOK_AHEAD).setAngularDamping(0.5).setGravityScale(0));
        const colliders = kind.solids.flatMap((solid) => {
            const shape = colliderOf(RAPIER, solid);
            return shape ? [world.createCollider(shape.setMass(kind.mass * solid.share).setFriction(kind.friction).setRestitution(kind.bounce).setCollisionGroups(GROUPS.piece), body)] : [];
        });
        if (velocity) body.setLinvel(velocity, true);
        pieces.push({ id: nextId++, name, kind, body, colliders });
    }

    /* ---- Robot ---- */
    const bodies = createRobotBodies(RAPIER, world, robot);
    const { frame } = bodies;
    const placeAt = ({ x, y, heading }: FieldPose): Placed => ({ position: { x: x - field.length / 2, y: 0, z: field.width / 2 - y }, rotation: headingTurn(heading) });
    bodies.place(placeAt(start));
    world.timestep = 1e-6;
    world.step(); // the engine works out masses and finds colliders only in a step

    const drive = robot.drive && createDrive(RAPIER, world, frame, robot.drive, robot.mass, GRAVITY);
    const byBody = new Map<string, DrivenBody>(bodies.driven.map((driven) => [driven.name, driven]));
    const mechanisms = new Map<string, DrivenBody | (Mechanism & { readonly id: string })>(robot.mechanisms.map((mechanism) =>
        [mechanism.name, byBody.get(mechanism.name) ?? { id: mechanism.id, ...createMechanism(mechanism) }]));
    const rollers = robot.intake && createRollers(robot.intake.rollers, bodies.mountOf);
    const battery = createBattery();

    // Puts a piece where the intake holds it, if it can hold one.
    function preload(name: string) {
        const mouth = rollers?.mouth();
        if (!mouth) return;
        const { into, along, at } = game.kinds[name].held;
        const inward = turnBetween(into, scaled(mouth.out, -1));
        const rotation = product(turnBetween(turned(inward, along), mouth.axis), inward);
        addPiece(name, { position: add(mouth.middle, scaled(turned(rotation, at), -1)), rotation });
    }
    function layOut(held: string | null) {
        for (const { body } of pieces) world.removeRigidBody(body);
        pieces = [];
        for (const { kind, ...place } of game.staged) addPiece(kind, place);
        if (held) preload(held);
    }
    layOut(held);
    let yaw = start.heading; // degrees. It counts whole turns, as a gyro does
    let seconds = 0;

    /* ---- Rules and human players ---- */
    const match = createMatch(game.times);
    const referee = game.createReferee?.() ?? null;
    let alliance: Alliance = firstAlliance;
    let refill: string | null = null; // the kind that human players put on an empty shelf by themselves
    const fullStock = () => Object.fromEntries(ALLIANCES.map((side) => [side, { ...game.stock }]));
    let stock = fullStock();
    const scoreNow = () => referee && Object.fromEntries(ALLIANCES.map((side) => [side, referee.score(side)])) as Record<Alliance, AllianceScore>;
    let score = scoreNow(); // null without a referee
    let sinceWatch = 0;

    const isFree = ({ space: { middle, radius } }: HumanStation) =>
        pieces.every(({ body }) => length(add(body.translation(), scaled(middle, -1))) > radius);
    const canGive = (station: HumanStation, kind: string) => station.kinds.includes(kind) && stock[station.alliance][kind] > 0 && isFree(station);
    function give(stationId: string, kind: string) {
        const station = game.stations.find(({ id }) => id === stationId);
        if (!station || !canGive(station, kind)) return;
        stock[station.alliance][kind]--;
        const { velocity, ...place } = station.give(kind);
        addPiece(kind, place, velocity);
    }

    function isOnRobot(piece: Piece) {
        const { body, colliders } = piece;
        if (length(add(body.translation(), scaled(frame.translation(), -1))) > NEAR_ROBOT) return false;
        if (rollers?.touched().has(piece)) return true;
        return colliders.some((own) => {
            let isTouching = false;
            world.contactPairsWith(own, (other) => {
                if (isTouching || !bodies.owns(other.parent())) return;
                world.contactPair(own, other, (manifold) => { isTouching ||= manifold.numContacts() > 0; });
            });
            return isTouching;
        });
    }

    function bumperCorners() {
        const { length: depth, width, offsetX, offsetY } = robot.size;
        return [-1, 1].flatMap((ahead) => [-1, 1].map((aside) =>
            add(frame.translation(), turned(frame.rotation(), { x: offsetX + (ahead * depth) / 2, y: 0, z: -offsetY + (aside * width) / 2 }))));
    }

    function watch() {
        const { period, isEndgame } = match.state();
        referee?.watch({
            period, isEndgame, moving: moving.map((part) => part.places()),
            robot: { ...placeOfBody(frame), alliance, corners: bumperCorners() },
            pieces: pieces.map((piece) => ({ kind: piece.name, ...placeOfBody(piece.body), speed: length(piece.body.linvel()), isOnRobot: isOnRobot(piece) })),
        });
        score = scoreNow();
        if (refill && period !== "over") for (const station of game.stations) if (station.isShelf && station.alliance === alliance) give(station.id, refill);
    }

    /* ---- Time ---- */
    function stepOnce(voltages: Voltages, passed: number) {
        const { voltage } = battery.state();
        // Wheels and rollers hold up what they touch. So they have to know about gravity before the engine does.
        for (const body of [frame, ...pieces.map((piece) => piece.body)]) if (!body.isSleeping()) pull(body, passed);
        const limited = (wanted = 0) => Math.min(voltage, Math.max(-voltage, wanted));
        let current = 0;
        for (const [name, mechanism] of mechanisms) {
            const applied = limited(voltages.mechanisms[name]);
            if ("push" in mechanism) mechanism.push(applied, passed);
            else if (name === robot.intake?.mechanism) current += mechanism.step(applied, voltage, passed, (speed, inertia) => rollers!.step(speed, inertia, pieces, passed));
            else current += mechanism.step(applied, voltage, passed);
        }
        if (drive) {
            const modules = drive.modules().map((_, i) => ({ drive: limited(voltages.modules[i]?.drive), steer: limited(voltages.modules[i]?.steer) }));
            current += drive.step(modules, voltage, passed, (collider, point, impulse) => { moving.some((part) => part.push(collider, point, impulse)); });
        }
        for (const part of moving) part.step(passed);
        world.timestep = passed;
        world.step();
        yaw += wrapAngle(headingOf(frame.rotation()) - yaw);
        drive?.learn(passed);
        rollers?.learn(passed);
        for (const driven of bodies.driven) current += driven.current(limited(voltages.mechanisms[driven.name]), voltage);
        battery.step(current, passed);
        seconds += passed;
        match.step(passed);
        sinceWatch += passed;
        if (sinceWatch >= WATCH) {
            sinceWatch = 0;
            watch();
        }
    }

    // Measured on the robot, in degrees. Positive pitch is nose down and positive roll is right side down, as WPILib turns
    // about its axes.
    function gyro() {
        const rotation = frame.rotation();
        const [forward, up, left] = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }].map((axis) => turned(rotation, axis));
        return { yaw, yawRate: frame.angvel().y * DEGREES, pitch: -Math.asin(forward.y) * DEGREES, roll: Math.atan2(left.y, up.y) * DEGREES };
    }

    // The piece that the sensor of the intake sees.
    function seenPiece(): Piece | null {
        const beam = rollers?.beam();
        if (!beam) return null;
        const hit = world.castRay(new RAPIER.Ray(beam.start, beam.direction), beam.length, true, undefined, GROUPS.beam);
        const body = hit?.collider.parent();
        return pieces.find((piece) => piece.body.handle === body?.handle) ?? null;
    }

    function isHidden(from: Vector, to: Vector) {
        const way = add(to, scaled(from, -1));
        const distance = length(way);
        return world.castRay(new RAPIER.Ray(from, scaled(way, 1 / distance)), distance - SURFACE, true, undefined, GROUPS.sight) !== null;
    }
    const look = createCameras(robot.cameras, field.tags, isHidden);

    function reset(next: FieldPose, held: string | null) {
        bodies.place(placeAt(next));
        yaw = next.heading;
        drive?.reset();
        for (const part of moving) part.reset();
        layOut(held);
        stock = fullStock();
        referee?.reset();
        sinceWatch = WATCH; // the score changes at once
    }

    const poseNow = (): FieldPose => {
        const { x, z } = frame.translation();
        return { x: x + field.length / 2, y: field.width / 2 - z, heading: yaw };
    };

    return {
        step(voltages: Voltages, passed: number) {
            const count = Math.ceil(passed / LONGEST_STEP - 1e-6);
            for (let i = 0; i < count; i++) stepOnce(voltages, passed / count);
        },
        // Puts everything back. The mechanisms and wheels stay as they are, because the robot code knows them.
        reset(next: FieldPose, held: string | null = null) {
            match.practice();
            reset(next, held);
        },
        startMatch(next: FieldPose, held: string | null = null) {
            reset(next, held);
            match.start();
        },
        control: match.control,
        setAlliance(next: Alliance) { alliance = next; },
        give,
        setRefill(kind: string | null) { refill = kind; },
        sensors: () => ({
            battery: battery.state().voltage, gyro: gyro(), modules: drive?.rotors() ?? [],
            mechanisms: Object.fromEntries([...mechanisms].map(([name, mechanism]) => [name, mechanism.rotor()])),
            pose: { ...poseNow(), height: frame.translation().y },
        }),
        cameras: () => look(placeOfBody(frame)),
        currentOf: (mechanism: string) => mechanisms.get(mechanism)?.state().current ?? 0, // in all its motors
        pose: poseNow,
        // Says where the parts are that the physics engine does not move by itself.
        carry(motions: Readonly<Record<string, PartMotion>>) {
            for (const [part, motion] of Object.entries(motions)) bodies.carry(part, motion);
        },
        // Whether the sensor of the intake sees a piece.
        isPieceHeld: () => seenPiece() !== null,
        state() {
            return {
                seconds, robot: placeOfBody(frame), battery: battery.state(), speed: Math.hypot(frame.linvel().x, frame.linvel().z),
                pose: poseNow(),
                modules: drive?.modules() ?? [], moving: moving.map((part) => part.places()),
                seen: seenPiece()?.name ?? null, touched: rollers?.touched().size ?? 0,
                pieces: pieces.map(({ id, name, body }): ShownPiece => ({ id, kind: name, ...placeOfBody(body) })),
                mechanisms: [...mechanisms.values()].map(({ id, state }) => ({ id, ...state() })),
                match: match.state(), score, stock: stock[alliance],
                ready: game.stations.filter((station) => station.kinds.some((kind) => canGive(station, kind))).map(({ id }) => id),
            };
        },
        // The edges of everything that can touch something, but for the field, which is drawn anyway: x, y, z of both ends of
        // each line. Slow, so this is only for looking at them.
        edges: () => world.debugRender(undefined, (collider) => collider.handle !== fieldMesh?.handle).vertices,
        free: () => world.free(),
    };
}
