// A charge station of the 2023 field: a platform that tilts to both sides, with a ramp on each. Its sizes are from the
// game manual. How heavy it is and how much it brakes itself is a guess, because the manual does not say.
import type { RigidBody, Vector } from "@dimforge/rapier3d-compat";
import { GROUPS } from "../../simulation/physics.ts";
import type { MovingPart, MovingPartKind } from "../game.ts";

export const PLATFORM = { height: 0.232, depth: 1.22, width: 2.44, thickness: 0.04 }; // meters, while it is level
export const RAMP = { length: 0.384, thickness: 0.02 };
const END = { below: 0.09, height: 0.3, thickness: 0.04 }; // meters. It is this far below the top, so a robot that drives up is above it
const HINGE_BELOW_TOP = 0.02;
const MAX_TILT = (15 * Math.PI) / 180;
const INERTIA = 8; // kg·m²
const DAMPING = 40; // N·m·s
export const STATIONS: readonly Vector[] = [-1, 1].map((side) => ({ x: side * 4.385, y: PLATFORM.height, z: 1.265 }));

const SIDES = [-1, 1] as const;
const turnAboutZ = (angle: number) => ({ x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) });

// Where a ramp is. It hangs on the edge of the platform, and its other end lies on the floor.
function rampPlace(side: -1 | 1, tilt: number) {
    const edge = { x: side * (PLATFORM.depth / 2) * Math.cos(tilt), y: PLATFORM.height - HINGE_BELOW_TOP + side * (PLATFORM.depth / 2) * Math.sin(tilt) };
    const slope = Math.asin(Math.min(1, edge.y / RAMP.length));
    return { x: edge.x + (side * RAMP.length * Math.cos(slope)) / 2, y: edge.y / 2, angle: -side * slope };
}

const COLORS = { platform: 0xb9bec7, ramp: 0x9ca3af };

function createChargeStation({ RAPIER, world }: Parameters<MovingPartKind["create"]>[0], middle: Vector): MovingPart {
    const { RigidBodyDesc, ColliderDesc } = RAPIER;
    const slab = (depth: number, thickness: number) =>
        ColliderDesc.cuboid(depth / 2, thickness / 2, PLATFORM.width / 2).setCollisionGroups(GROUPS.station).setFriction(0.8);

    const platform = world.createRigidBody(RigidBodyDesc.kinematicPositionBased().setTranslation(middle.x, middle.y, middle.z));
    const top = world.createCollider(slab(PLATFORM.depth, PLATFORM.thickness).setTranslation(0, -PLATFORM.thickness / 2, 0), platform);
    const ramps = SIDES.map((side) => {
        const body = world.createRigidBody(RigidBodyDesc.kinematicPositionBased());
        return { side, body, collider: world.createCollider(slab(RAMP.length, RAMP.thickness), body) };
    });
    // The wheels climb the ramps, so the robot's frame does not touch them. These keep it from driving in from the ends.
    for (const end of SIDES) {
        world.createCollider(ColliderDesc.cuboid(PLATFORM.depth / 2, END.height / 2, END.thickness / 2).setCollisionGroups(GROUPS.stationEnd)
            .setTranslation(0, -END.below - END.height / 2, (end * PLATFORM.width) / 2), platform);
    }

    let tilt = 0; // positive lifts the side away from the blue alliance
    let speed = 0;

    function place(body: RigidBody, x: number, y: number, angle: number, isNow: boolean) {
        const position = { x: middle.x + x, y, z: middle.z };
        if (isNow) {
            body.setTranslation(position, true);
            body.setRotation(turnAboutZ(angle), true);
        } else {
            body.setNextKinematicTranslation(position);
            body.setNextKinematicRotation(turnAboutZ(angle));
        }
    }
    function placeAll(isNow = false) {
        place(platform, 0, PLATFORM.height, tilt, isNow);
        for (const { side, body } of ramps) {
            const { x, y, angle } = rampPlace(side, tilt);
            place(body, x, y, angle, isNow);
        }
    }
    placeAll(true);

    return {
        // A wheel pushes on this collider. Returns whether it belongs to the station.
        push(collider, { x }, { x: impulseX, y: impulseY }) {
            const offset = x - middle.x;
            if (collider.handle === top.handle) {
                speed += (offset * impulseY - offset * Math.tan(tilt) * impulseX) / INERTIA;
                return true;
            }
            const ramp = ramps.find((other) => other.collider.handle === collider.handle);
            if (!ramp) return false;
            // The floor and the hinge share the load of a ramp.
            const edge = ramp.side * (PLATFORM.depth / 2) * Math.cos(tilt);
            const share = 1 - Math.min(1, Math.abs(offset - edge) / Math.max(0.01, 2 * Math.abs(rampPlace(ramp.side, tilt).x - edge)));
            speed += (edge * impulseY * share) / INERTIA;
            return true;
        },
        step(seconds) {
            speed *= Math.exp((-DAMPING / INERTIA) * seconds);
            const next = tilt + speed * seconds;
            tilt = Math.min(MAX_TILT, Math.max(-MAX_TILT, next));
            if (tilt !== next) speed = 0;
            placeAll();
        },
        reset() {
            [tilt, speed] = [0, 0];
            placeAll(true);
        },
        places: () => placesOf(middle, tilt),
    };
}

const placesOf = (middle: Vector, tilt: number) => [{ x: 0, y: PLATFORM.height, angle: tilt }, ...SIDES.map((side) => rampPlace(side, tilt))]
    .map(({ x, y, angle }) => ({ position: { x: middle.x + x, y, z: middle.z }, rotation: turnAboutZ(angle) }));

// The platform and its two ramps.
const slabLook = (depth: number, thickness: number, color: number, below = 0) =>
    ({ shape: "box", size: { x: depth, y: thickness, z: PLATFORM.width }, at: { x: 0, y: -below, z: 0 }, color }) as const;
const LOOKS = [
    slabLook(PLATFORM.depth, PLATFORM.thickness, COLORS.platform, PLATFORM.thickness / 2),
    slabLook(RAMP.length, RAMP.thickness, COLORS.ramp), slabLook(RAMP.length, RAMP.thickness, COLORS.ramp),
];
export const CHARGE_STATIONS: readonly MovingPartKind[] = STATIONS.map((middle) => ({ looks: LOOKS, rest: placesOf(middle, 0), create: (engine) => createChargeStation(engine, middle) }));

// How far a platform is from level, from the place of its first look.
export const tiltOf = ({ z, w }: { readonly z: number; readonly w: number }) => 2 * Math.atan2(z, w);
