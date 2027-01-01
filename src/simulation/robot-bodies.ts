// The robot as bodies of the physics engine: its frame, and one body for each part that a mechanism moves, such as an arm.
// All of them are in the coordinates of the robot with every part at rest, so a part at rest has the same place as the frame.
//
// A motor behind a gearbox pushes with a torque that falls in a straight line as it gets faster. That is exactly what the
// engine calls a motor with a target speed and a damping, and it solves that without the overshoot of a simple step. The
// inertia of the rotors is part of it: they resist each change of the speed, like a damping toward the speed of now.
import type { Collider, RevoluteImpulseJoint, PrismaticImpulseJoint, RigidBody, Rotation, Vector, World } from "@dimforge/rapier3d-compat";
import { UPRIGHT, type Placed, type Solid } from "../games/game.ts";
import { rotorInertia, supplyCurrent, torqueOf } from "./motors.ts";
import { mechanismState, rotorOf, startOf, type SimulatedMechanism } from "./mechanism.ts";
import { GROUPS, LOOK_AHEAD, type Physics } from "./physics.ts";
import { boundsOf, massesOf } from "./robot-masses.ts";
import type { BodyDescription, MechanismDescription, RobotDescription } from "./robot-description.ts";
import { colliderOf } from "./solids.ts";
import { add, dot, inverse, product, scaled, turnAbout, turnBetween, turnFromX, turned } from "./vectors.ts";

const FRAME_HEIGHT = 0.5; // meters, for its inertia
const CENTER_OF_MASS = { whole: 0.2, low: 0.14 }; // meters above the floor. Guesses. Lower if the arm is a body of its own
const BUMPERS = { from: 0.05, to: 0.2 }; // meters above the floor
const FRICTION = { bumpers: 0.5, parts: 0.4 };
const STILL: Vector = { x: 0, y: 0, z: 0 };
const Y: Vector = { x: 0, y: 1, z: 0 };

export interface DrivenBody extends SimulatedMechanism {
    readonly name: string; // of its mechanism
    readonly id: string;
    push(voltage: number, seconds: number): void; // what its motors do during the next step
    readonly current: (voltage: number, batteryVoltage: number) => number; // from the battery, after the step
}
// Where something is mounted: on a body, and how far that place is from its rest on the body.
export interface Mount {
    readonly body: RigidBody;
    readonly moved: Placed;
}

const atRest: Placed = { position: STILL, rotation: UPRIGHT };
export const placeOfBody = (body: RigidBody): Placed => ({ position: body.translation(), rotation: body.rotation() });
// A place inside another one, and the other way around.
export const within = (outer: Placed, inner: Placed): Placed =>
    ({ position: add(outer.position, turned(outer.rotation, inner.position)), rotation: product(outer.rotation, inner.rotation) });
export function seenFrom(outer: Placed, { position, rotation }: Placed): Placed {
    const back = inverse(outer.rotation);
    return { position: turned(back, add(position, scaled(outer.position, -1))), rotation: product(back, rotation) };
}

// How far a part is moved by its joint.
function displacement({ motion, axis, pivot }: NonNullable<BodyDescription["joint"]>, value: number): Placed {
    if (motion === "linear") return { position: scaled(axis, value), rotation: UPRIGHT };
    const rotation = turnAbout(axis, value);
    return { position: add(pivot, scaled(turned(rotation, pivot), -1)), rotation };
}

export function createRobotBodies(RAPIER: Physics, world: World, robot: RobotDescription) {
    const { RigidBodyDesc, ColliderDesc, JointData, MotorModel } = RAPIER;
    const { size, bodies, mechanisms, frameSolids, intake } = robot;
    const mechanismOf = new Map(mechanisms.map((mechanism) => [mechanism.name, mechanism]));
    const masses = massesOf(robot);

    /* ---- The frame ---- */
    const inertiaOf = (a: number, b: number) => (masses.frame * (a ** 2 + b ** 2)) / 12;
    const height = bodies.some(({ joint }) => joint) ? CENTER_OF_MASS.low : CENTER_OF_MASS.whole;
    // The drive applies gravity itself, or the robot would creep down a slope while its wheels hold it.
    const frame = world.createRigidBody((robot.drive ? RigidBodyDesc.dynamic() : RigidBodyDesc.fixed()).setCanSleep(false).setSoftCcdPrediction(LOOK_AHEAD).setGravityScale(0)
        .setAdditionalMassProperties(masses.frame, { x: size.offsetX, y: height, z: -size.offsetY },
            { x: inertiaOf(size.width, FRAME_HEIGHT), y: inertiaOf(size.width, size.length), z: inertiaOf(size.length, FRAME_HEIGHT) }, UPRIGHT));
    world.createCollider(ColliderDesc.cuboid(size.length / 2, (BUMPERS.to - BUMPERS.from) / 2, size.width / 2).setDensity(0)
        .setTranslation(size.offsetX, (BUMPERS.to + BUMPERS.from) / 2, -size.offsetY).setFriction(FRICTION.bumpers).setCollisionGroups(GROUPS.frame), frame);

    function addSolids(body: RigidBody, solids: readonly Solid[], collisionGroups: number) {
        const added: { readonly collider: Collider; readonly rest: Placed }[] = [];
        for (const solid of solids) {
            const shape = colliderOf(RAPIER, solid);
            if (!shape) continue;
            const collider = world.createCollider(shape.setDensity(0).setFriction(FRICTION.parts).setCollisionGroups(collisionGroups), body);
            added.push({ collider, rest: { position: solid.at ?? STILL, rotation: solid.turn ?? UPRIGHT } });
        }
        return added;
    }
    addSolids(frame, frameSolids, GROUPS.frame);

    /* ---- The parts ---- */
    const mounts = new Map<string, Mount>();
    const mountOf = (part: string | null): Mount => mounts.get(part!) ?? { body: frame, moved: atRest };
    const carried = new Map<string, { readonly base: RigidBody; readonly colliders: ReturnType<typeof addSolids> }>();

    function createDriven(description: BodyDescription, mechanism: MechanismDescription): DrivenBody {
        const joint = description.joint!;
        const { motion, axis, pivot, scale, offset } = joint;
        const { body: parent } = mountOf(description.parent);
        const start = within(placeOfBody(parent), displacement(joint, startOf(mechanism) * scale + offset));
        const { mass, middle, inertia, frame: axes } = masses.parts.get(description.name)!;
        const body = world.createRigidBody(RigidBodyDesc.dynamic().setCanSleep(false).setSoftCcdPrediction(LOOK_AHEAD)
            .setTranslation(start.position.x, start.position.y, start.position.z).setRotation(start.rotation)
            .setAdditionalMassProperties(mass, middle, inertia, axes));
        addPart(body, description);
        mounts.set(description.name, { body, moved: atRest });

        const ends = mechanism.range.map((end) => end * scale + offset).sort((a, b) => a - b);
        const isLimited = ends.every(Number.isFinite);
        const data = motion === "linear" ? JointData.prismatic(pivot, pivot, axis) : JointData.revolute(pivot, pivot, axis);
        const link = world.createImpulseJoint(data, parent, body, true) as RevoluteImpulseJoint | PrismaticImpulseJoint;
        // The engine measures angles from -180 to 180 degrees, so the middle of the travel is its zero.
        const zero = motion === "rotational" && isLimited ? (ends[0] + ends[1]) / 2 : 0;
        if (zero) link.setLocalFrame1(pivot, product(turnFromX(axis), turnAbout({ x: 1, y: 0, z: 0 }, zero)));
        if (zero) link.setLocalFrame2(pivot, turnFromX(axis));
        if (isLimited) link.setLimits(ends[0] - zero, ends[1] - zero);
        link.configureMotorModel(MotorModel.ForceBased);

        // How far one radian of the shaft moves the joint.
        const perRadian = scale * mechanism.radius;
        const braking = torqueOf(mechanism.gearbox, 0, -1).torque; // N·m for each radian per second
        const rotors = rotorInertia(mechanism.gearbox);
        let last = startOf(mechanism) * scale + offset;
        function value() {
            const { position, rotation } = seenFrom(placeOfBody(parent), placeOfBody(body));
            if (motion === "linear") return dot(position, axis);
            const angle = 2 * Math.atan2(dot(rotation, axis), rotation.w);
            return last + Math.atan2(Math.sin(angle - last), Math.cos(angle - last)); // counts whole turns
        }
        const speed = () => {
            const along = turned(parent.rotation(), axis);
            if (motion === "rotational") return dot(add(body.angvel(), scaled(parent.angvel(), -1)), along);
            const point = body.worldCom();
            return dot(add(body.velocityAtPoint(point), scaled(parent.velocityAtPoint(point), -1)), along);
        };
        const now = () => {
            last = value();
            return { position: (last - offset) / scale, speed: speed() / scale };
        };
        let applied = 0;
        const amperes = (voltage: number, moving: number) => torqueOf(mechanism.gearbox, voltage, moving / mechanism.radius).current;
        return {
            name: mechanism.name, id: mechanism.id,
            push(voltage, seconds) {
                applied = voltage;
                const keeping = rotors / seconds;
                const torque = torqueOf(mechanism.gearbox, voltage, 0).torque + (keeping * speed()) / perRadian;
                const damping = braking + keeping;
                link.configureMotorVelocity((torque / damping) * perRadian, damping / perRadian ** 2);
            },
            current: (voltage, batteryVoltage) => supplyCurrent(voltage, amperes(voltage, now().speed), batteryVoltage),
            state() {
                const { position, speed: moving } = now();
                return mechanismState(mechanism, position, moving, amperes(applied, moving));
            },
            rotor() {
                const { position, speed: moving } = now();
                return rotorOf(mechanism, position, moving);
            },
        };
    }

    // The rollers, as far as the field stops them. What they do to pieces is in rollers.ts.
    const tubesOf = (part: string | null) => (intake?.rollers ?? []).filter((roller) => roller.part === part).map(({ position, axis, radius, width }): Solid =>
        ({ shape: "cylinder", radius, height: width, at: position, turn: turnBetween(Y, axis) }));
    const addPart = (body: RigidBody, { name, solids }: BodyDescription) => [...addSolids(body, solids, GROUPS.arm), ...addSolids(body, tubesOf(name), GROUPS.roller)];
    addSolids(frame, tubesOf(null), GROUPS.roller);

    const driven: DrivenBody[] = [];
    for (const description of bodies) {
        const mechanism = description.joint && mechanismOf.get(description.joint.mechanism);
        if (mechanism) driven.push(createDriven(description, mechanism));
        else {
            const { body: base } = mountOf(description.parent);
            carried.set(description.name, { base, colliders: addPart(base, description) });
            mounts.set(description.name, { body: base, moved: atRest });
        }
    }

    const all = [frame, ...[...mounts.values()].map(({ body }) => body).filter((body, i, list) => body !== frame && list.indexOf(body) === i)];
    return {
        frame, driven, mountOf,
        mass: robot.mass,
        // What a part that the 3D view moves is called, with how far it is from its rest on the body that carries it.
        carry(part: string, moved: Placed) {
            const found = carried.get(part);
            if (!found) return;
            mounts.set(part, { body: found.base, moved });
            for (const { collider, rest } of found.colliders) {
                const { position, rotation } = within(moved, rest);
                collider.setTranslationWrtParent(position);
                collider.setRotationWrtParent(rotation);
            }
        },
        owns: (body: RigidBody | null) => body !== null && all.some(({ handle }) => handle === body.handle),
        // Puts the robot somewhere else at a standstill, with its parts as they are.
        place(next: Placed) {
            const places = all.map((body) => seenFrom(placeOfBody(frame), placeOfBody(body)));
            all.forEach((body, i) => {
                const { position, rotation } = within(next, places[i]);
                body.setTranslation(position, true);
                body.setRotation(rotation as Rotation, true);
                body.setLinvel(STILL, true);
                body.setAngvel(STILL, true);
            });
        },
        bounds: () => boundsOf(frameSolids),
    };
}
export type RobotBodies = ReturnType<typeof createRobotBodies>;
