// The swerve drive: four wheels that carry the robot, steer, push and slip.
import type { Collider, RigidBody, Vector, World } from "@dimforge/rapier3d-compat";
import { frictionTorque, speedAfter, supplyCurrent, torqueOf } from "./motors.ts";
import { GROUPS, type Physics } from "./physics.ts";
import type { DriveDescription, ModuleDescription } from "./robot-description.ts";
import { add, cross, dot, length, scaled, turned } from "./vectors.ts";

// The first three are what CTRE's Tuner X writes for a simulated drive.
const WHEEL_INERTIA = 0.01; // kg·m²
const STEER_INERTIA = 0.01;
const FRICTION_VOLTAGE = 0.2;
const GRIP = 1.1; // the friction of the tread on carpet
const SAG = 0.003; // meters that the frame and the tread give way under the robot's own weight
const DAMPING = 0.5; // of that spring. 1 would not swing at all
const REACH = 0.04; // meters above the middle of a wheel where the search for the ground starts
const STEEPEST = 0.3; // a wheel cannot stand on something steeper, which is a wall
const ROUNDS = 6; // the wheels share the load better with more of them
const TURN = 2 * Math.PI;

export interface ModuleVoltages {
    readonly drive: number;
    readonly steer: number;
}
export type PushGround = (collider: Collider, point: Vector, impulse: Vector) => void;

interface Wheel extends ModuleDescription {
    angle: number; // radians to the left of forward
    steerSpeed: number;
    turned: number; // radians that the wheel has rolled
    speed: number;
    slip: number; // m/s between the tread and the ground
    braked: number; // the angular impulse of the friction in the gears during this step
}
interface Contact {
    readonly wheel: Wheel;
    readonly point: Vector;
    readonly collider: Collider;
    readonly grip: number; // the largest impulse that the tread can hold
    readonly along: Vector; // where the wheel rolls
    readonly across: Vector;
    readonly alongMass: number; // what an impulse in this direction has to move
    readonly acrossMass: number;
    pushed: readonly [along: number, across: number];
}

export function createDrive(RAPIER: Physics, world: World, body: RigidBody, { wheelRadius, coupleRatio, modules }: DriveDescription, gravity: number) {
    const wheels: Wheel[] = modules.map((module) => ({ ...module, angle: 0, steerSpeed: 0, turned: 0, speed: 0, slip: 0, braked: 0 }));
    const mass = body.mass();
    const stiffness = (mass * gravity) / wheels.length / SAG;
    const damping = 2 * DAMPING * Math.sqrt((stiffness * mass) / wheels.length);

    // How easily an impulse at a point changes the velocity there, in its own direction.
    function mobility(point: Vector, direction: Vector) {
        const lever = cross(add(point, scaled(body.worldCom(), -1)), direction);
        const { m11, m12, m13, m22, m23, m33 } = body.effectiveWorldInvInertia();
        const turning = {
            x: m11 * lever.x + m12 * lever.y + m13 * lever.z, y: m12 * lever.x + m22 * lever.y + m23 * lever.z,
            z: m13 * lever.x + m23 * lever.y + m33 * lever.z,
        };
        return 1 / mass + dot(turning, lever);
    }

    function push(point: Vector, impulse: Vector, collider: Collider, pushGround: PushGround) {
        body.applyImpulseAtPoint(impulse, point, true);
        pushGround(collider, point, scaled(impulse, -1));
    }

    // Holds the robot up where the wheel touches something.
    function standOn(wheel: Wheel, seconds: number, pushGround: PushGround): Contact | null {
        const rotation = body.rotation();
        const up = turned(rotation, { x: 0, y: 1, z: 0 });
        const start = add(body.translation(), turned(rotation, { x: wheel.x, y: wheelRadius + REACH, z: -wheel.y }));
        const reach = wheelRadius + REACH + SAG;
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(start, scaled(up, -1)), reach, true, undefined, GROUPS.wheel);
        if (!hit) return null;
        const normal = scaled(hit.normal, Math.sign(dot(hit.normal, up)) || 1);
        if (dot(normal, up) < STEEPEST) return null;
        const point = add(start, scaled(up, -hit.timeOfImpact));
        const force = stiffness * (reach - hit.timeOfImpact) - damping * dot(body.velocityAtPoint(point), normal);
        const support = Math.max(0, force) * seconds;
        push(point, scaled(normal, support), hit.collider, pushGround);

        const heading = turned(rotation, { x: Math.cos(wheel.angle), y: 0, z: -Math.sin(wheel.angle) });
        const flat = add(heading, scaled(normal, -dot(heading, normal)));
        const along = scaled(flat, 1 / length(flat));
        const across = cross(normal, along);
        return {
            wheel, point, collider: hit.collider, grip: support * GRIP, along, across, pushed: [0, 0],
            alongMass: 1 / (mobility(point, along) + wheelRadius ** 2 / WHEEL_INERTIA), acrossMass: 1 / mobility(point, across),
        };
    }

    // The tread sticks to the ground until it would need more than its grip.
    function hold(contact: Contact, pushGround: PushGround) {
        const { wheel, point, collider, grip, along, across, alongMass, acrossMass, pushed } = contact;
        const velocity = body.velocityAtPoint(point);
        const [rolling, sliding] = [dot(velocity, along) - wheel.speed * wheelRadius, dot(velocity, across)];
        const wanted = [pushed[0] - rolling * alongMass, pushed[1] - sliding * acrossMass] as const;
        const share = Math.min(1, grip / (Math.hypot(...wanted) || 1));
        const next = [wanted[0] * share, wanted[1] * share] as const;
        const [byRolling, bySliding] = [next[0] - pushed[0], next[1] - pushed[1]];
        push(point, add(scaled(along, byRolling), scaled(across, bySliding)), collider, pushGround);
        wheel.speed -= (byRolling * wheelRadius) / WHEEL_INERTIA;
        contact.pushed = next;
        wheel.slip = Math.hypot(rolling, sliding);
    }

    // Friction in the gears, which also holds a robot on a slope.
    function brake(wheel: Wheel, seconds: number) {
        const most = frictionTorque(wheel.drive, FRICTION_VOLTAGE) * seconds;
        const next = Math.min(most, Math.max(-most, wheel.braked - wheel.speed * WHEEL_INERTIA));
        wheel.speed += (next - wheel.braked) / WHEEL_INERTIA;
        wheel.braked = next;
    }

    return {
        // Returns the current that the motors take from the battery.
        step(voltages: readonly ModuleVoltages[], batteryVoltage: number, seconds: number, pushGround: PushGround) {
            wheels.forEach((wheel, i) => {
                const { drive, steer } = voltages[i];
                const steerSpeed = speedAfter(wheel.steer, steer, wheel.steerSpeed, 0, STEER_INERTIA, seconds);
                const slowed = (frictionTorque(wheel.steer, FRICTION_VOLTAGE) * seconds) / STEER_INERTIA;
                wheel.steerSpeed = Math.sign(steerSpeed) * Math.max(0, Math.abs(steerSpeed) - slowed);
                wheel.angle += wheel.steerSpeed * seconds;
                wheel.speed = speedAfter(wheel.drive, drive, wheel.speed, 0, WHEEL_INERTIA, seconds);
                wheel.slip = 0;
                wheel.braked = 0;
            });
            const contacts = wheels.map((wheel) => standOn(wheel, seconds, pushGround)).filter((contact) => contact !== null);
            for (let round = 0; round < ROUNDS; round++) {
                for (const wheel of wheels) brake(wheel, seconds);
                for (const contact of contacts) hold(contact, pushGround);
            }
            let current = 0;
            wheels.forEach((wheel, i) => {
                wheel.turned += wheel.speed * seconds;
                const { drive, steer } = voltages[i];
                current += supplyCurrent(drive, torqueOf(wheel.drive, drive, wheel.speed).current, batteryVoltage)
                    + supplyCurrent(steer, torqueOf(wheel.steer, steer, wheel.steerSpeed).current, batteryVoltage);
            });
            return current;
        },
        reset() {
            for (const wheel of wheels) Object.assign(wheel, { steerSpeed: 0, speed: 0, slip: 0 }); // the robot code knows where they point
        },
        modules: () => wheels.map(({ angle, speed, slip }) => ({ angle, speed: speed * wheelRadius, slip })),
        // In turns, as the TalonFX and CANcoder measure them. Steering also turns the drive motor.
        rotors: () => wheels.map(({ drive, steer, angle, steerSpeed, turned: rolled, speed }) => ({
            drivePosition: (rolled * drive.ratio + angle * coupleRatio) / TURN, driveVelocity: (speed * drive.ratio + steerSpeed * coupleRatio) / TURN,
            steerPosition: (angle * steer.ratio) / TURN, steerVelocity: (steerSpeed * steer.ratio) / TURN,
            encoderPosition: angle / TURN, encoderVelocity: steerSpeed / TURN,
        })),
    };
}
export type SimulatedDrive = ReturnType<typeof createDrive>;
