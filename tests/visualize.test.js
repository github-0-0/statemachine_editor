// The poses that the exported Java publishes for AdvantageScope, compared with the 3D preview.
import test from "node:test";
import assert from "node:assert/strict";
import { Matrix4, Quaternion, Vector3 } from "../vendor/three/three.module.js";
import { boardOf } from "../src/core/boards.ts";
import { exportJava } from "../src/core/java/export.ts";
import { restoreGraph } from "../src/core/project.ts";
import * as store from "../src/core/store.ts";
import { readExportRobot } from "../src/preview/export-robot.ts";
import { loadRobotFolder, placePart } from "../src/preview/model-loader.ts";
import { poseOf } from "../src/preview/pose.ts";
import { javaProject } from "./java-project.js";
import { LINKS, javaRobot } from "./java-robot.js";

const METERS_PER_INCH = 0.0254;
const DEGREE = Math.PI / 180;

// The project with its subsystems linked to parts, and with changes to their settings in the 3D tab.
function load(visualizations = {}) {
    restoreGraph(javaProject);
    for (const [id, jointName] of Object.entries(LINKS)) store.update(id, { visualization: { jointName, ...visualizations[id] } });
}
function exported(robot = javaRobot()) {
    const { files, leftOut } = exportJava("Robot Example", boardOf, readExportRobot(robot));
    return { java: files[0].code, leftOut: leftOut.map(({ text }) => text) };
}

/* ---- The robot library ---- */
const numbersIn = (text) => text.split(",").map(Number);

// What the library does with the calls in the Java. Returns the list of poses that logComponents() publishes. `values` has
// what each subsystem measures, in meters or radians.
function publish(java, values) {
    const joints = {};
    for (const [, field, parent, axis, parts] of java.matchAll(/(\w+)\.visualize\(\s*(\w+),\s*new Translation3d\((.*?)\),\s*(new Joint\.Part.*?)\);/gs)) {
        assert.ok(parent === "null" || joints[parent], `${field} comes before ${parent}, which carries it`);
        joints[field] = {
            parent: joints[parent], axis: new Vector3(...numbersIn(axis)), isLinear: field === "elevator", value: values[field],
            parts: [...parts.matchAll(/Translation3d\((.*?)\), ([-\d.e]+)\)/g)].map(([, position, travel]) => ({ position: new Vector3(...numbersIn(position)), travel: Number(travel) })),
        };
    }
    const move = ({ parent, axis, isLinear, value, parts }, pose, travel) => {
        const change = new Matrix4();
        if (isLinear) change.makeTranslation(axis.clone().multiplyScalar(value * travel));
        else {
            const pivot = parts.at(-1).position;
            change.makeTranslation(pivot).multiply(new Matrix4().makeRotationAxis(axis.clone().normalize(), value)).multiply(new Matrix4().makeTranslation(pivot.clone().negate()));
        }
        pose.premultiply(change);
        return parent ? move(parent, pose, 1) : pose;
    };
    const componentsOf = (field) => joints[field].parts.map(({ position, travel }) => move(joints[field], new Matrix4().makeTranslation(position), travel));
    const [, body] = /public void logComponents\(\) \{(.*?)\n\t\}/s.exec(java);
    const fields = /TalonFxSubsystem\.logComponents\((.*?)\)/s.exec(body)?.[1];
    if (fields) return fields.split(",").flatMap((field) => componentsOf(field.trim()));
    // Either the poses of a subsystem, or one of a part that stands still.
    return [...body.matchAll(/(\w+)\.getComponents\(\)|Translation3d\((.*?)\)/g)].flatMap(([, field, position]) =>
        (field ? componentsOf(field) : [new Matrix4().makeTranslation(new Vector3(...numbersIn(position)))]));
}

/* ---- The preview ---- */
const TO_VIEW = new Matrix4().makeRotationX(-Math.PI / 2);

// Where the parts are in the preview, as the poses that AdvantageScope needs for it.
async function preview(setpoints) {
    const robot = javaRobot();
    const { joints, origins } = readExportRobot(robot);
    const { glb, folder } = robot;
    const files = { "model.glb": glb(), ...Object.fromEntries(joints.map((_, index) => [`model_${index}.glb`, glb()])) };
    const loaded = await loadRobotFolder(files, folder);
    const rest = loaded.nodes.map((node) => node.matrixWorld.clone());
    for (const [id, setpoint] of Object.entries(setpoints)) {
        const subsystem = store.get(id);
        const substate = subsystem.substates.find(({ templateId }) => templateId?.startsWith("talonfx.position"));
        const { value } = poseOf(subsystem, substate, setpoint, loaded);
        const part = loaded.parts.get(LINKS[id]);
        placePart(part.leader ?? part, value);
    }
    loaded.root.updateMatrixWorld(true);
    return loaded.nodes.map((node, index) => {
        const inView = node.matrixWorld.clone().multiply(rest[index].clone().invert());
        return TO_VIEW.clone().invert().multiply(inView).multiply(TO_VIEW).multiply(new Matrix4().makeTranslation(new Vector3(...origins[index])));
    });
}

function assertSame(published, shown, message) {
    for (const [index, pose] of published.entries()) {
        const [at, wanted] = [pose, shown[index]].map((matrix) => {
            const [position, turn] = [new Vector3(), new Quaternion()];
            matrix.decompose(position, turn, new Vector3());
            return { position, turn };
        });
        assert.ok(at.position.distanceTo(wanted.position) < 1e-5, `${message}, part ${index}: ${at.position.toArray()} is not ${wanted.position.toArray()}`);
        assert.ok(at.turn.angleTo(wanted.turn) < 1e-5, `${message}, part ${index} is turned in another way`);
    }
}

test("AdvantageScope shows the same as the preview", async () => {
    const settings = [{}, { elevator: { offset: 4 } }, { elevator: { scale: -0.5, offset: 2 }, arm: { scale: -1 } }];
    for (const visualizations of settings) {
        load(visualizations);
        const { java, leftOut } = exported();
        assert.deepEqual(leftOut, []);
        for (const [elevator, arm] of [[0, 0], [12, 0], [0, 90], [7, -35]]) {
            const published = publish(java, { elevator: elevator * METERS_PER_INCH, arm: arm * DEGREE });
            assert.equal(published.length, 5, "a part has no pose");
            assertSame(published, await preview({ elevator, arm }), `${JSON.stringify(visualizations)} at ${elevator} in and ${arm} deg`);
        }
    }
});

test("without a robot model or a linked part, nothing is published", () => {
    load();
    assert.doesNotMatch(exportJava("Robot Example", boardOf).files[0].code, /Components|Translation3d/);
    restoreGraph(javaProject);
    const { java, leftOut } = exported();
    assert.doesNotMatch(java, /Components|Translation3d/);
    assert.deepEqual(leftOut, []);
});

test("what the library cannot draw stands still, and is named", () => {
    const check = (visualizations, robot, expected) => {
        load(visualizations);
        const { java, leftOut } = exported(robot);
        assert.deepEqual(leftOut.map((text) => text.replace("Poses for AdvantageScope: ", "")), expected);
        for (const text of leftOut) assert.ok(java.includes(`// - ${text}.`), text);
        return java;
    };
    let java = check({ arm: { offset: 90 } }, undefined, ["its part turns, and has an offset, so ARM stands still there"]);
    assert.doesNotMatch(java, /arm\.visualize/);
    // Its parts still go up with the elevator, so that no pose is missing.
    assert.equal(publish(java, { elevator: 0 }).length, 5);

    check({ arm: { scale: 2 } }, undefined, ["its part turns at another speed, because of its scale, so ARM stands still there"]);
    check({ arm: { jointName: "Carriage" } }, undefined, []); // the elevator has it already
    java = check({ elevator: { jointName: "Arm" }, arm: { jointName: "" } }, undefined, ["its part turns, but its mechanism is an elevator, so ELEVATOR stands still there"]);
    assert.doesNotMatch(java, /Components/);

    // A part on the arm after the one with the joint.
    java = check({}, javaRobot({ claw: 4 }), ["Claw does not move with ARM, because it comes after Arm in the robot folder, and the library turns everything about the last part"]);
    assert.equal(publish(java, { elevator: 0, arm: 0 }).length, 4, "the claw is last, so it needs no pose");

    java = check({}, { files: { name: "robot.glb", glb: new ArrayBuffer(0), json: "{}" }, parts: {} },
        ["AdvantageScope needs a robot folder, such as FRCShaper exports, and not a single .glb, so none are published"]);
    check({}, javaRobot({ turned: true }), ["config.json turns Stage in another way than the robot, so none are published"]);
});

test("stages without a relation are not published, because they move one after the other", () => {
    load();
    const { leftOut } = exported(javaRobot({ isContinuous: true }));
    assert.match(leftOut[0], /the stages of its continuous elevator move one after the other, so ELEVATOR stands still/);
});

test("a subsystem that no state uses stands still", () => {
    load();
    for (const state of store.list("state")) {
        if (state.machineId !== "main") continue;
        const { elevator: _, ...assignments } = state.assignments;
        store.update(state.id, { assignments });
    }
    const { java, leftOut } = exported();
    assert.match(leftOut.join(), /no state uses it, so ELEVATOR stands still/);
    assert.equal(publish(java, { arm: 1 }).length, 5);
});

test("no trigger takes the name of the method that publishes the poses", () => {
    load();
    store.update("main", { name: "LOG" });
    const trigger = store.list("trigger").find(({ machineId, name }) => machineId === "main" && name === "HAS PIECE");
    store.update(trigger.id, { name: "COMPONENTS" });
    const { java } = exported();
    assert.match(java, /SmTrigger logComponents2\(\) \{/);
});
