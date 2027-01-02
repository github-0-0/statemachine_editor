import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { add, allBoards, boardOf, placesOf, remove } from "../src/core/boards.ts";
import { exportJava } from "../src/core/java/export.ts";
import { camelCase, comment, createNames, number, text } from "../src/core/java/text.ts";
import { restoreGraph } from "../src/core/project.ts";
import { TALON_FX_CONFIG_SCHEMA } from "../src/core/talonfx-config.ts";
import { listZip, packZip } from "../src/preview/zip.ts";
import { TALONFX_TEMPLATES, defaultParams } from "../src/core/registry.ts";
import * as store from "../src/core/store.ts";
import { parseTunerConstants } from "../src/core/tuner-constants.ts";
import { readExportRobot } from "../src/preview/export-robot.ts";
import { javaProject, javaProjectWithDrive } from "./java-project.js";
import { LINKS, javaRobot } from "./java-robot.js";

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

// After a change on purpose, write the new code to these files, and compile them with the library again.
function assertExpected(name) {
    for (const [id, jointName] of Object.entries(LINKS)) store.update(id, { visualization: { jointName } });
    const { files } = exportJava(name, boardOf, readExportRobot(javaRobot()));
    const folder = new URL("java-expected/", import.meta.url);
    const [project] = files[0].path.split("/");
    const expected = readdirSync(new URL(project, folder), { recursive: true }).map((path) => `${project}/${path.replaceAll("\\", "/")}`).filter((path) => path.endsWith(".java"));
    assert.deepEqual(files.map(({ path }) => path).sort(), expected.sort());
    for (const { path, code } of files) assert.equal(code, readFileSync(new URL(path, folder), "utf8").replaceAll("\r\n", "\n"), path);
}

test("a project becomes the Java files that were compiled with the robot library", () => {
    load();
    assertExpected("Robot Example");
});

test("only triggers that sense something the simulation does not have get a switch, before their debounce", () => {
    load();
    const java = code();
    assert.deepEqual([...java.matchAll(/\.tunableInSim\("(.*)"\)/g)].map(([, key]) => key).sort(),
        ["MAIN/CLAW FULL", "MAIN/HAS PIECE", "MAIN/STALLED"]);
    assert.match(java, /"STALLED"\)\s*\.tunableInSim\("MAIN\/STALLED"\)\s*\.debounce\(/);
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

test("a trigger that is not connected yet does not stop the export, and is listed", () => {
    const arrowsAt = (side, triggerId) => allBoards().arrows.filter((arrow) => placesOf(triggerId).some(({ id }) => id === arrow[side])).map(({ id }) => id);
    const cases = [
        [["startNodeId"], "TOO LONG leads nowhere yet (MAIN), so the robot ignores it there"],
        [["endNodeId"], "TOO LONG has no way in yet (MAIN), so the robot ignores it there"],
        [["startNodeId", "endNodeId"], "TOO LONG is not connected yet (MAIN), so the robot ignores it there"],
    ];
    for (const [sides, expected] of cases) {
        load();
        remove(...sides.flatMap((side) => arrowsAt(side, "tooLong")));
        store.update("tooLong", { source: "custom", symbol: "" }); // what it still misses does not matter either
        const { files, leftOut, findings: list } = exported();
        assert.ok(files, `${expected}: ${list?.map(({ text }) => text)}`);
        assert.deepEqual(leftOut.map(({ text }) => text), [expected]);
        assert.ok(files[0].code.includes(`// - ${expected}.`));
    }
    withChange("tooLong", { source: "custom", symbol: "" }, () => assert.deepEqual(findings(), ["TOO LONG: enter its symbol (MAIN)"], "one that is connected needs it"));
});

test("a swerve drive is exported with its substates, and Finished waits for a path", () => {
    restoreGraph(javaProjectWithDrive);
    assertExpected("Robot With Drive");
    const [{ code: java }] = exported().files;
    assert.match(java, /autoToReefIsFinished\(\) \{\s*return drive\.isFinished\("TO REEF"\);/);
    assert.match(java, /autoScoreIsFinished\(\) \{\s*return main\.getState\(\) == mainScore\s*&& mainScoreIsFinished\(\);/, "idle has no end to wait for");
    store.update("oPath", { notAwaited: ["drive"] });
    assert.doesNotMatch(exported().files[0].code, /drive\.isFinished/);
});

test("the exported drive knows the field of the project, and how its red side follows from the blue one", () => {
    const driveCode = (field) => {
        restoreGraph(javaProjectWithDrive);
        store.edit("drive", ({ swerve }) => ({ swerve: { ...swerve, field } }));
        return exported("Robot With Drive").files.find(({ path }) => path.endsWith("/SwerveDrive.java")).code;
    };
    const turned = driveCode({ season: 2025 });
    assert.match(turned, /FIELD_LENGTH = 17\.55; .*Reefscape \(2025\)\n.*FIELD_WIDTH = 8\.05;/);
    assert.match(turned, /mirrorForRed \? fromBlue : fromRed/);
    assert.doesNotMatch(turned, /mirror\(/);
    const mirrored = driveCode({ season: 2024 });
    assert.match(mirrored, /FIELD_WIDTH = 8\.21;/);
    assert.match(mirrored, /mirrorForRed \? turnAround\(mirror\(fromBlue\)\) : fromRed/);
    assert.match(mirrored, /FIELD_LENGTH - pose\.getX\(\), pose\.getY\(\), Rotation2d\.PI\.minus\(pose\.getRotation\(\)\)/);
    assert.match(driveCode({ id: "f", name: "Shop \n*/", length: 9, width: 4 }), /FIELD_LENGTH = 9\.00; \/\/ in meters, of Shop \* \/\n/);
});

test("a drive below that has not arrived keeps its machine from arriving", () => {
    restoreGraph(javaProjectWithDrive);
    for (const id of ["oDefault", "oPath", "oScore"]) store.update(id, { assignments: { main: "mDefault" } }); // one machine at a time has the drive
    store.update("mDefault", { assignments: { ...store.get("mDefault").assignments, drive: "dIdle" } });
    store.update("mHold", { assignments: { arm: "aScore", drive: "dPoint" } });
    assert.match(exported().files[0].code, /mainHoldIsFinished\(\) \{\s*return [^;]*drive\.isFinished\("TO FEEDER"\)/);
});

test("the export names what a swerve drive misses", () => {
    const withParams = (id, params) => ({ substates: store.get("drive").substates.map((substate) => (substate.id === id ? { ...substate, params: { ...substate.params, ...params } } : substate)) });
    restoreGraph(javaProjectWithDrive);
    const { swerve } = store.get("drive");
    const cases = [
        ["drive", { swerve: { ...swerve, gyroId: "" } }, /DRIVE: choose its gyro/],
        ["drive", { swerve: { ...swerve, params: { ...swerve.params, speedAt12Volts: 0 } } }, /DRIVE: enter speed at 12 V/i],
        ["drive", withParams("dPath", { pathName: "" }), /DRIVE: enter the path name of TO REEF/],
        ["drive", { swerve: { ...swerve, tunerFile: undefined } }, /DRIVE: press Load CTRE file/],
        ["drive", { swerve: { ...swerve, tunerFile: swerve.tunerFile.replaceAll("Pigeon3", "Pigeon2") } }, /DRIVE: press Load CTRE file/],
        ["pigeon", { deviceType: "PIGEON2" }, /DRIVE: choose a Pigeon 3 as its gyro/],
        ["drive", { substates: store.get("drive").substates.map((substate) => ({ ...substate, name: "SAME" })) }, /DRIVE has two substates called SAME/],
        ["frontLeftSteer", { config: undefined }, /FL STEER: enter its kP/],
        ["stalled", { params: { ...store.get("stalled").params, subsystemId: "drive" } }, /STALLED of MAIN uses DRIVE, which is a swerve drive/],
    ];
    for (const [id, fields, expected] of cases) {
        restoreGraph(javaProjectWithDrive);
        store.update(id, fields);
        assert.ok(findings().some((text) => expected.test(text)), `${expected} is not in ${findings()}`);
    }
});

test("color and paths are left out, and nothing moves in their place", () => {
    restoreGraph(javaProjectWithDrive);
    const { leftOut, files: [{ code: java }] } = exported();
    assert.deepEqual(leftOut.map((finding) => finding.text), [
        "IS RED: color sensors cannot be exported yet, so it never leads from INTAKE to HOLD of MAIN",
        "TO REEF of DRIVE: PathPlannerLib is not out for WPILib 2027 beta yet, so the robot stands still in it, and a state that waits for it is never left",
    ]);
    for (const { text: line } of leftOut) assert.ok(java.includes(`// - ${line}.`), line);
    // The machine still knows these ways, because it looks for the way to its target. A NOT does not turn them on.
    store.update("aligned", { templateId: "color_seen", params: { ...store.get("isRed").params } });
    const [{ code: blocked }] = exported().files;
    for (const [from, to] of [["mainDefault", "mainScore"], ["mainScore", "mainHold"]]) {
        assert.match(blocked, new RegExp(`registerTransition\\(\\s*${from},\\s*new SmTrigger\\(\\(\\) -> false, "ALIGNED"\\),\\s*${to}\\)`), `${from} to ${to}`);
    }
    assert.match(java, /Never by IS RED: .*\n.*registerTransition\(\s*mainIntake,\s*mainIntakeWhenFinished\(\)\.and\(mainHasPiece\(\)\.and\(mainAtSpeed\(\)\)\s*\.or\(mainClawFull\(\)\)\s*\.or\(mainStalled/, "the other ways between the same states stay");
});

test("a camera is exported with its place, corrects the drive if it should, and has a switch in simulation", () => {
    restoreGraph(javaProjectWithDrive);
    const codeWith = (camera) => {
        store.update("camera", { camera });
        return exported().files[0].code;
    };
    const { camera } = store.get("camera");
    const java = codeWith(camera);
    assert.match(java, /new Rotation3d\(Degrees\.of\(0\), Degrees\.of\(-25\), Degrees\.of\(10\)\)/, "the library looks up with a negative pitch");
    assert.match(java, /new LimelightCamera\("BACK CAMERA", "limelightsc0", null\)/, "a place of all zeros is that on the camera's web page");
    assert.match(java, /drive\.addCamera\(camera\);/);
    assert.doesNotMatch(java, /addCamera\(backCamera\)/);
    assert.ok(java.includes('.tunableInSim("MAIN/SEES TAG")'));
    assert.doesNotMatch(codeWith({ ...camera, correctsPose: false }), /addCamera/);

    const old = codeWith(undefined);
    assert.match(old, /new LimelightCamera\("CAMERA", "limelight", null\)/, "a camera from before the settings has the usual ones");
    store.update("camera", { camera: { ...camera, cameraName: " " } });
    assert.match(findings().join(), /CAMERA: enter its camera name/);
    store.update("camera", { camera: { ...camera, cameraName: "limelightsc0" } });
    assert.match(findings().join(), /Duplicate camera name limelightsc0: CAMERA, BACK CAMERA/);
});

test("a camera of PhotonVision is exported with its own class, and always with a place", () => {
    restoreGraph(javaProjectWithDrive);
    const { camera } = store.get("camera");
    // The other software may use the same name.
    store.update("camera", { camera: { ...camera, software: "PhotonVision", cameraName: "limelightsc0" } });
    const java = exported().files[0].code;
    assert.match(java, /new PhotonVisionCamera\(\s*"CAMERA",\s*"limelightsc0",\s*new Pose3d\(/);
    assert.match(java, /drive\.addCamera\(camera\);/);
    assert.match(java, /import org\.redtierobotics\.lib\.vision\.PhotonVisionCamera;/);
    store.update("camera", { camera: { ...store.get("camera").camera, forward: 0, left: 0, up: 0, roll: 0, tilt: 0, turn: 0 } });
    assert.doesNotMatch(exported().files[0].code, /PhotonVisionCamera\([^;]*null/);
});

test("the trigger Drive aligned waits for a point of the drive, which has to be chosen", () => {
    restoreGraph(javaProjectWithDrive);
    assert.match(exported().files[0].code, /drive\.isAligned\("TO FEEDER", Meters\.of\(0\.1\), Degrees\.of\(2\)\)/);
    const { params } = store.get("aligned");
    store.update("aligned", { params: { ...params, pointId: "" } });
    assert.match(findings().join(), /ALIGNED: choose a point/);
    store.update("aligned", { params: { ...params, pointId: "dIdle" } });
    assert.match(findings().join(), /ALIGNED.* uses a deleted point/);
});

test("the file of Tuner X is copied, and only later changes are written besides", () => {
    restoreGraph(javaProjectWithDrive);
    const fileOf = (name) => exported().files.find(({ path }) => path.endsWith(`/${name}.java`)).code;
    const { swerve } = store.get("drive");
    const inFile = parseTunerConstants(swerve.tunerFile);
    assert.doesNotMatch(fileOf("TunerConstants"), /CommandSwerveDrivetrain/, "the robot project does not have this class");
    assert.match(fileOf("TunerConstants"), /kBackRightDriveMotorId = 5;/, "the file itself stays as it is");

    store.update("backRightDrive", { port: inFile.modules.backRight.driveMotorPort });
    store.update("backRightSteer", { config: inFile.modules.backRight.steerConfig });
    const modules = { ...swerve.modules, frontLeft: { ...swerve.modules.frontLeft, params: inFile.modules.frontLeft.params } };
    store.update("drive", { swerve: { ...swerve, modules } });
    assert.match(fileOf("Drive"), /TunerSwerveDrivetrain\(\s*TunerConstants\.DrivetrainConstants,\s*TunerConstants\.FrontLeft,\s*TunerConstants\.FrontRight,\s*TunerConstants\.BackLeft,\s*TunerConstants\.BackRight\);/);

    store.update("pigeon", { port: 9 });
    store.update("drive", { name: "Tuner constants", swerve: { ...swerve, modules, params: { ...swerve.params, slipCurrent: 80 } } });
    const java = fileOf("TunerConstants");
    assert.match(java, /TunerConstants2\.DrivetrainConstants\s*\.withPigeonId\(9\)/);
    assert.equal(java.match(/\.withSlipCurrent\(Amps\.of\(80\)\)/g).length, 4);
    assert.match(fileOf("TunerConstants2"), /public class TunerConstants2 \{/);
});

test("a drive that would move in another way than chosen stands still instead", () => {
    restoreGraph(javaProjectWithDrive);
    store.update("oScore", { assignments: { main: "mScore", drive: "dSlow" } });
    const { leftOut, files } = exported();
    assert.ok(leftOut.some(({ text }) => /^SLOW of DRIVE: the robot library only drives field-centric yet/.test(text)));
    const java = files.find(({ path }) => path.endsWith("/Drive.java")).code;
    assert.match(java, /drive\.addSubstate\(drive\.lockWheels\("SLOW"\)\)/);
    assert.doesNotMatch(java, /PATH MIDDLE/, "a path that no state uses is not written");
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

test("an arrow out of a state with a drive waits until the drive is finished", () => {
    restoreGraph(javaProjectWithDrive);
    connect("oPath", "oDefault");
    assert.match(exported().files[0].code, /registerTransition\(autoToReef, autoToReefWhenFinished\(\), autoDefault\)/);
    assert.match(exported().files[0].code, /autoToReefIsFinished\(\) \{\s*return drive\.isFinished\("TO REEF"\);/);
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
