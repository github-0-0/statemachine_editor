import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { add, boardOf, placesOf } from "../src/core/boards.ts";
import { exportJava } from "../src/core/java/export.ts";
import { camelCase, comment, createNames, number, text } from "../src/core/java/text.ts";
import { restoreGraph } from "../src/core/project.ts";
import { TALON_FX_CONFIG_SCHEMA } from "../src/core/talonfx-config.ts";
import { listZip, packZip } from "../src/preview/zip.ts";
import { TALONFX_TEMPLATES, defaultParams } from "../src/core/registry.ts";
import * as store from "../src/core/store.ts";
import { javaProject, javaProjectWithDrive } from "./java-project.js";

const load = () => restoreGraph(javaProject);
const exported = (name = "Robot Example") => exportJava(name, boardOf);
const findings = () => (exported().findings ?? []).map((finding) => finding.text);
const code = () => exported().files.map((file) => file.code).join("\n");
// Changes one item of the project, exports, and puts the project back.
function withChange(id, fields, check) {
    load();
    store.update(id, fields);
    check();
}

test("a project becomes the Java files that were compiled with the robot library", () => {
    load();
    const { files } = exported();
    const folder = new URL("java-expected/", import.meta.url);
    const expected = readdirSync(folder, { recursive: true }).map((path) => path.replaceAll("\\", "/")).filter((path) => path.endsWith(".java"));
    assert.deepEqual(files.map(({ path }) => path).sort(), expected.sort());
    // After a change on purpose: write the new code to these files, and compile them with the library again.
    for (const { path, code } of files) assert.equal(code, readFileSync(new URL(path, folder), "utf8").replaceAll("\r\n", "\n"), path);
});

test("the .zip of the files has them all", async () => {
    load();
    const { files } = exported();
    const zip = await packZip(files.map(({ path, code }) => ({ path, text: code }))).arrayBuffer();
    const unpacked = await Promise.all(listZip(zip).map(async ({ path, read }) => ({ path, code: new TextDecoder().decode(await read()) })));
    assert.deepEqual(unpacked, files);
});

test("Java names and values", () => {
    assert.deepEqual(["WANT L4", "TeleOp", "4 BAR", "ÉLÉVATEUR", "机"].map((name) => camelCase(name, "state")),
        ["wantL4", "teleOp", "state4Bar", "elevateur", "state"]);
    const next = createNames(["arm"]);
    assert.deepEqual([next("arm"), next("arm"), next("switch")], ["arm2", "arm3", "switch2"]);
    assert.deepEqual([0.1, -0, 1e-7, 3.4e38, 5e9].map(number), ["0.1", "0", "1e-7", "3.4e+38", "5000000000.0"]);
    assert.equal(text('a "b"\n\\u'), '"a \\"b\\"\\n\\\\u"');
    assert.equal(comment("a\nb \\u000a */ c"), "a b u000a * / c", "a name could end its comment");
});

test("the class has a name that Java accepts and that no import uses", () => {
    load();
    assert.deepEqual(["2027 robot", "State Machine", "", "Kalle's bot"].map((name) => exported(name).files[0].path),
        ["project2027robot/Project2027Robot.java", "statemachine2/StateMachine2.java", "project/Project.java", "kallesbot/KalleSBot.java"]);
    assert.equal(exported("switch").files[0].path, "switch2/Switch.java", "Java keeps the word switch for itself");
});

test("two subsystems never get the same file, also where capital letters make no difference", () => {
    load();
    store.update("elevator", { name: "Tele Op" });
    store.update("arm", { name: "TELEOP" });
    store.update("roller", { name: "robot example" });
    assert.deepEqual(exported().files.map(({ path }) => path.split("/").at(-1)),
        ["RobotExample.java", "TeleOp.java", "Teleop2.java", "RobotExample2.java"]);
});

test("every template and motor setting can be written", () => {
    for (const templateId of Object.keys(TALONFX_TEMPLATES)) {
        const substates = [{ id: "rStop", name: "STOP", source: "template", templateId, params: defaultParams(TALONFX_TEMPLATES[templateId]) },
            store.get("roller").substates[1]];
        withChange("roller", { substates, positionTolerance: 1 }, () => assert.deepEqual(findings(), [], templateId));
    }
    for (const [group, fields] of Object.entries(TALON_FX_CONFIG_SCHEMA)) {
        for (const [name, value] of fields) {
            withChange("armMotor", { config: { [`${group}.${name}`]: value } }, () =>
                assert.match(code(), new RegExp(`new ${group}Configs\\(\\)\\s*\\.with${name[0].toUpperCase()}${name.slice(1)}\\((\\w+Value\\.)?${value}\\)`)));
        }
    }
});

test("the export names what is missing instead of writing code that fails", () => {
    const withSubstate = (params) => ({ substates: store.get("roller").substates.map((substate) => ({ ...substate, params: { ...substate.params, ...params } })) });
    load();
    const cases = [
        ["roller", { simulation: undefined }, /ROLLER: choose its mechanism/],
        ["roller", { unitBasis: "in" }, /ROLLER only turns/],
        ["roller", withSubstate({ slot: 1 }), /INTAKE uses gain slot 1/],
        ["roller", { velocityTolerance: undefined }, /ROLLER: enter its velocity tolerance/],
        ["roller", { motorId: "" }, /ROLLER: choose its motor/],
        ["right", { canBus: "*" }, /same CAN bus name/],
        ["mDefault", { assignments: { elevator: "eHome", roller: "rStop" } }, /DEFAULT of MAIN: choose a substate for ARM/],
        ["mIntake", { assignments: { roller: "rStop" } }, /AT SPEED waits for ROLLER, but in INTAKE it has no position or velocity/],
        ["arm", { substates: [...store.get("arm").substates.slice(0, 2), { id: "aWiggle", name: "WIGGLE", source: "custom", symbol: "Arm.wiggle" }] }, /Java name for the symbol of WIGGLE/],
        ["jammed", { symbol: "is jammed" }, /JAMMED: its symbol must be a Java name/],
        ["mScore", { assignments: { elevator: "gone" } }, /a deleted substate of ELEVATOR/],
    ];
    for (const [id, fields, expected] of cases) {
        withChange(id, fields, () => {
            const { files, findings: list } = exported();
            assert.equal(files, undefined, String(expected));
            assert.ok(list.some((finding) => expected.test(finding.text) && store.get(finding.entityId)), `${expected} is not in ${list.map((f) => f.text)}`);
        });
    }
});

test("a swerve drive, vision and color are left out, and nothing moves in their place", () => {
    restoreGraph(javaProjectWithDrive);
    const { files, leftOut, findings: missing } = exported();
    assert.equal(missing, undefined, "the drive has no devices yet, but that does not matter here");
    assert.deepEqual(files.map(({ path }) => path.split("/").at(-1)), ["RobotExample.java", "Elevator.java", "Arm.java", "Roller.java"]);
    assert.deepEqual(leftOut.map((finding) => finding.text), [
        "DRIVE: a swerve drive cannot be exported yet, so the robot does not drive",
        "ALIGNED: vision cannot be exported yet, so it never leads from DEFAULT to SCORE or from SCORE to HOLD of MAIN",
        "IS RED: color sensors cannot be exported yet, so it never leads from INTAKE to HOLD of MAIN",
        "TO REEF: it waits for DRIVE, and a swerve drive cannot be exported yet, so it never leads from TO REEF to SCORE or from TO REEF to DEFAULT of AUTO",
    ]);
    const [{ code: java }] = files;
    for (const { text: line } of leftOut) assert.ok(java.includes(`// - ${line}.`), line);
    // The machine still knows these ways, because it looks for the way to its target. A NOT does not turn them on.
    for (const [from, name, to] of [["mainDefault", "ALIGNED", "mainScore"], ["mainScore", "ALIGNED", "mainHold"],
        ["autoToReef", "TO REEF", "autoScore"], ["autoToReef", "TO REEF", "autoDefault"]]) {
        assert.match(java, new RegExp(`registerTransition\\(\\s*${from},\\s*new SmTrigger\\(\\(\\) -> false, "${name}"\\),\\s*${to}\\)`), `${from} to ${to}`);
    }
    assert.match(java, /Never by IS RED: .*\n.*registerTransition\(\s*mainIntake,\s*mainIntakeWhenFinished\(\)\.and\(mainHasPiece\(\)\.and\(mainAtSpeed\(\)\)\s*\.or\(mainClawFull\(\)\)\s*\.or\(mainStalled/, "the other ways between the same states stay");
    assert.match(java, /autoToReef = auto\.createSuperstate\(Substates\.of\(\), "TO REEF"\)/);
    assert.match(java, /autoScore = auto\.createSuperstate\(Substates\.of\(mainScore\), "SCORE"\)/);
    assert.doesNotMatch(java, /TalonFxSubsystem drive|drive\.getSubstate|autoThere/);
});

test("what waits for a drive below is left out too, unless the state does not wait for it", () => {
    restoreGraph(javaProjectWithDrive);
    for (const id of ["oDefault", "oPath", "oScore"]) store.update(id, { assignments: { main: "mDefault" } }); // one machine at a time has the drive
    store.update("mHold", { assignments: { arm: "aScore", drive: "dPath" } });
    const names = () => new Set(exported().leftOut.map((finding) => finding.text.split(":")[0]));
    assert.ok(names().has("HOLD") && names().has("INTAKE"), [...names()].join());
    store.update("mHold", { notAwaited: ["drive"] });
    assert.ok(!names().has("HOLD") && !names().has("INTAKE"), [...names()].join());
});

test("machines in a circle are refused, and do not hang the export", () => {
    withChange("mHold", { assignments: { teleop: "tDefault" } }, () => assert.match(findings().join(), /contains itself/));
});

test("at setpoint works for a subsystem that the state leaves as it was", () => {
    withChange("atSpeed", { params: { subsystemId: "elevator", tolerance: 2, holdTimeSec: 0 } }, () => {
        assert.match(code(), /elevator\.motor\.positionIsNear\(UnitBasis\.IN\.toAngle\(2, Inches\.of\(1\)\)\)/);
    });
});

// Draws an arrow between the nodes of two states, without a trigger.
const nodeOf = (stateId) => placesOf(stateId)[0].id;
const connect = (from, to) => add("arrows", { startNodeId: nodeOf(from), endNodeId: nodeOf(to), waypoints: [] });

test("an arrow from state to state waits until the first one is finished", () => {
    load();
    connect("mScore", "mHold");
    const [{ code: java }] = exported().files;
    assert.match(java, /registerTransition\(mainScore, mainScoreWhenFinished\(\), mainHold\)/);
    assert.match(java, /new SmTrigger\(this::mainScoreIsFinished, "SCORE is finished"\)/);
    assert.match(java, /boolean mainScoreIsFinished\(\) \{\n\t\treturn elevator.*\n.*&& arm/, "it does not wait for the subsystems of the state");
});

test("beside an arrow from state to state, other paths between the two do not matter", () => {
    load();
    connect("mScore", "mDefault");
    assert.match(code(), /registerTransition\(mainScore, mainScoreWhenFinished\(\), mainDefault\)/);
});

test("an arrow from state to state asks for the tolerance that says when the state is finished", () => {
    load();
    connect("mIntake", "mDefault");
    store.update("roller", { velocityTolerance: undefined });
    assert.match(findings().join(), /ROLLER: enter its velocity tolerance/);
});

test("an arrow out of a state that waits for a drive is never taken", () => {
    restoreGraph(javaProjectWithDrive);
    connect("oPath", "oDefault");
    const { files: [{ code: java }], leftOut } = exported();
    assert.ok(leftOut.some(({ entityId, text: line }) => entityId === "oPath"
        && line.startsWith("TO REEF: it waits for DRIVE, and a swerve drive cannot be exported yet, so it never leads from TO REEF to")));
    assert.match(java, /Never by TO REEF: /);
    assert.doesNotMatch(java, /autoToReefWhenFinished/);
});

test("every way out waits until its state is finished, also with a trigger or decision", () => {
    load();
    assert.match(code(), /mainDefault,\s*mainDefaultWhenFinished\(\)\.and\(mainWantPiece\),\s*mainIntake/);
    assert.match(code(), /mainIntake,\s*mainIntakeWhenFinished\(\)\.and\(mainTooLong\(\)\),\s*mainDefault/);
    store.update("mIntake", { notAwaited: ["roller"] });
    assert.match(code(), /registerTransition\(mainIntake, mainTooLong\(\), mainDefault\)/, "a state that waits for nothing is left at once");
});

test("DEFAULT does not wait for a machine below that has no target", () => {
    load();
    assert.match(code(), /teleopDefaultIsFinished\(\) \{\s*return \(main\.getTarget\(\) == null \|\| \(main\.getState\(\) == mainDefault && mainDefaultIsFinished\(\)\)\);/);
    assert.match(code(), /teleopScoreIsFinished\(\) \{\s*return main\.getState\(\) == mainScore\s*&& mainScoreIsFinished\(\);/);
});
