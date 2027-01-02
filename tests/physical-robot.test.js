// How a robot model becomes bodies for the physics: joints, solid shapes, masses and rollers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, CylinderGeometry, LatheGeometry, Matrix4, Quaternion, Vector2, Vector3 } from "../vendor/three/three.module.js";
import { describeParts } from "../src/preview/physical-robot.ts";
import { roundPartOf } from "../src/preview/round-part.ts";
import { withSolids } from "../src/simulation/mesh-solids.ts";
import { massesOf } from "../src/simulation/robot-masses.ts";
import { DRIVER, LIFTER, RAPIER } from "./simulated-robot.js";

const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not about ${expected}`);
const nearPoint = (actual, expected, tolerance) => ["x", "y", "z"].forEach((axis, i) => near(actual[axis], expected[i], tolerance));

/* ---- Joints ---- */
const PIVOT = new Vector3(0.2, 0.3, 0);
const move = (x, y, z) => new Matrix4().makeTranslation(x, y, z);
const turn = (angle) => move(...PIVOT).multiply(new Matrix4().makeRotationZ(angle)).multiply(move(...PIVOT.clone().negate()));
// An arm that carries a telescope, whose first stage moves half as far as the second one, and a flap that moves unevenly.
function motionAt(part, { ARM = 0, REACH = 0 }) {
    const arm = turn(ARM * 2 + 0.1); // geared, and not at its rest while the mechanism is at 0
    const places = {
        arm, stage: arm.clone().multiply(move(0, REACH / 2, 0)), hand: arm.clone().multiply(move(0, REACH, 0)),
        flap: turn(Math.sin(ARM)), frame: new Matrix4(),
    };
    return (part === null ? places.frame : places[part]).clone();
}
const joint = (name, parent) => ({ name, parent });
const ROBOT = { joints: [joint("hand", "stage"), joint("stage", "arm"), joint("arm", null), joint("flap", null), joint("plate", null)] };
const DRIVERS = [{ name: "ARM", part: "arm", range: [-1, 1] }, { name: "REACH", part: "hand", range: [0, 0.8] }];

test("a part that a mechanism moves evenly becomes a body with a joint", () => {
    const motion = (part, positions) => (part === "plate" ? new Matrix4() : motionAt(part, positions));
    const { bodies, carried } = describeParts(ROBOT, DRIVERS, motion);
    const bodyOf = (name) => bodies.find((body) => body.name === name);

    const { joint: arm } = bodyOf("arm");
    assert.equal(arm.motion, "rotational");
    nearPoint(arm.pivot, [0.2, 0.3, 0]);
    near(Math.abs(arm.axis.z), 1);
    near(arm.scale * arm.axis.z, 2);
    near(arm.offset * arm.axis.z, 0.1);

    // The hand moves on the arm, because the stage between them is no body of its own.
    const { joint: hand, parent } = bodyOf("hand");
    assert.equal(parent, "arm");
    assert.equal(hand.motion, "linear");
    near(hand.scale * hand.axis.y, 1);
    assert.deepEqual(carried.toSorted((a, b) => (a.part < b.part ? -1 : 1)), [{ part: "flap", base: null }, { part: "stage", base: "arm" }]);
    assert.equal(bodyOf("plate").joint, null);
    // What carries comes before what is carried.
    assert.ok(bodies.findIndex(({ name }) => name === "arm") < bodies.findIndex(({ name }) => name === "hand"));
});

/* ---- Masses ---- */
test("the constants of a subsystem count all that it moves, so a part gets only its own share", () => {
    const box = (x, y, z) => [{ shape: "box", size: { x: 0.1, y: 0.6, z: 0.1 }, at: { x, y, z } }];
    const mechanism = (name, type, mass, others) => ({ id: name, name, type, mass, inertia: 2, reach: 0.4, ...others });
    const axis = { x: 0, y: 0, z: 1 };
    const { frame, parts } = massesOf({
        mass: 60, mechanisms: [mechanism("ARM", "arm", 10), mechanism("REACH", "elevator", 4)],
        bodies: [
            { name: "arm", parent: null, joint: { mechanism: "ARM", motion: "rotational", axis, pivot: { x: 0, y: 0, z: 0 }, scale: 1, offset: 0 }, solids: box(0, 0.3, 0) },
            { name: "cover", parent: "arm", joint: null, solids: [] },
            { name: "hand", parent: "cover", joint: { mechanism: "REACH", motion: "linear", axis: { x: 0, y: 1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, scale: 1, offset: 0 }, solids: box(0, 0.7, 0) },
        ],
    });
    near(frame, 50);
    near(parts.get("arm").mass, 6);
    near(parts.get("hand").mass, 4);
    near(6 * parts.get("arm").middle.y + 4 * 0.7, 10 * 0.4); // together, they have the center of mass that was entered
});

/* ---- Solid shapes ---- */
const meshOf = (geometry, part = null, matrix = new Matrix4()) => {
    const moved = geometry.clone().applyMatrix4(matrix);
    return { part, vertices: Float32Array.from(moved.getAttribute("position").array), indices: Uint32Array.from(moved.index.array) };
};
// The volume of solid shapes, as the engine sees them.
function volumeOf(solids) {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const sum = solids.reduce((total, { points }) => total + world.createCollider(RAPIER.ColliderDesc.convexHull(Float32Array.from(points))).volume(), 0);
    world.free();
    return sum;
}

test("a mesh becomes its hull, or several hulls if it is hollow", () => {
    const solidsOf = (geometry) => withSolids(RAPIER, DRIVER, [meshOf(geometry)]).frameSolids;
    const box = solidsOf(new BoxGeometry(0.3, 0.2, 0.1));
    assert.equal(box.length, 1);
    near(volumeOf(box), 0.006, 1e-6);

    // A wide tube with a thin wall.
    const ring = solidsOf(new LatheGeometry([[0.2, -0.1], [0.2, 0.1], [0.18, 0.1], [0.18, -0.1], [0.2, -0.1]].map(([x, y]) => new Vector2(x, y)), 32));
    assert.ok(ring.length > 3, `it has ${ring.length} hulls`);
    assert.ok(volumeOf(ring) < 0.6 * Math.PI * 0.2 ** 2 * 0.2, "its inside is closed");
    assert.equal(solidsOf(new BoxGeometry(0.3, 0.2, 0)).length, 1, "a flat sheet can be hit too");
});

test("the rollers of the intake are soft, so their meshes are left out", () => {
    const [{ position, radius, width }] = LIFTER.intake.rollers;
    const along = new Matrix4().makeRotationX(Math.PI / 2).setPosition(position.x, position.y, position.z);
    const tube = (size) => meshOf(new CylinderGeometry(size, size, width, 24), "Carriage", along);
    const solidsWith = (mesh) => withSolids(RAPIER, LIFTER, [mesh]).bodies[0].solids.length - LIFTER.bodies[0].solids.length;
    assert.equal(solidsWith(tube(radius)), 0);
    assert.equal(solidsWith(tube(radius * 2)), 1);
});

/* ---- Rollers that the user clicks ---- */
test("the axis of a round part is found, in any direction", () => {
    const cornersOf = (geometry, matrix) => geometry.clone().applyMatrix4(matrix).getAttribute("position").array;
    const axis = new Vector3(0.3, 0.8, -0.5).normalize();
    const slanted = new Matrix4().compose(new Vector3(0.1, 0.5, 0.2), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis), new Vector3(1, 1, 1));
    const found = roundPartOf(cornersOf(new CylinderGeometry(0.03, 0.03, 0.3, 32), slanted));
    near(found.radius, 0.03, 0.001);
    near(found.width, 0.3, 0.005);
    near(Math.abs(axis.dot(found.axis)), 1, 0.001);
    nearPoint(found.position, [0.1, 0.5, 0.2], 0.002);

    assert.equal(roundPartOf(cornersOf(new BoxGeometry(0.1, 0.3, 0.2), slanted)), null);
    assert.equal(roundPartOf([]), null);
});
