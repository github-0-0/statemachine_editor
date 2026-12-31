// A project that uses everything the Java export can write. tests/java-expected/ is what it becomes.
import { readFileSync } from "node:fs";
import { parseTunerConstants } from "../src/core/tuner-constants.ts";
import { CORNERS, newSwerve } from "../src/core/swerve.ts";
import { defaultParams, SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES } from "../src/core/registry.ts";

const motor = (id, name, port, others) => ({ id, kind: "motor", name, model: "X60", color: "blue", port, canBus: "CV", ...others });
const substate = (id, name, template, params = {}) => ({
    id, name, source: "template", templateId: `talonfx.${template}`, params: { ...defaultParams(SUBSTATE_TEMPLATES[`talonfx.${template}`]), ...params },
});
const state = (id, machineId, name, assignments, others) => ({ id, kind: "state", machineId, name, assignments, ...others });
const trigger = (id, machineId, name, templateId, params = {}) => ({
    id, kind: "trigger", machineId, name, source: "template", templateId, params: { ...defaultParams(TRIGGER_TEMPLATES[templateId]), ...params },
});

const items = [
    { id: "main", kind: "machine", name: "MAIN" },
    { id: "teleop", kind: "machine", name: "TELEOP" },

    motor("left", "ELEVATOR LEFT", 21, { config: {
        "Feedback.SensorToMechanismRatio": 5, "MotorOutput.Inverted": "Clockwise_Positive", "MotorOutput.NeutralMode": "Brake",
        "MotionMagic.MotionMagicCruiseVelocity": 2, "MotionMagic.MotionMagicAcceleration": 5, "MotionMagic.MotionMagicExpo_kV": 0.2,
        "Slot0.kP": 10, "Slot0.kD": 0.1, "Slot0.kG": 0.3, "Slot0.StaticFeedforwardSign": "UseClosedLoopSign", "Slot0.GainSchedBehavior": "ZeroOutput",
        "CurrentLimits.StatorCurrentLimit": 40, "CurrentLimits.SupplyCurrentLimitEnable": false,
    } }),
    motor("right", "ELEVATOR RIGHT", 22, { config: { "Slot0.kP": 99 } }), // its own settings are not used
    motor("armMotor", "ARM", 20, { config: { "Feedback.SensorToMechanismRatio": 50, "Slot0.GravityType": "Arm_Cosine", "Slot0.GravityArmPositionOffset": 0.25 } }),
    motor("rollerMotor", "INTAKE", 1, { model: "X44", canBus: undefined }),
    { id: "beam", kind: "sensor", name: "INDEXER BEAM", deviceType: "DIO_DIGITAL_INPUT", port: 3, inverted: true },
    { id: "range", kind: "sensor", name: "CLAW RANGE", deviceType: "CANRANGE", port: 24, canBus: "CV" },
    { id: "unused", kind: "sensor", name: "UNUSED", deviceType: "DIO_DIGITAL_INPUT", port: 4 },

    { id: "elevator", kind: "subsystem", name: "ELEVATOR", motorId: "left", unitBasis: "in", positionTolerance: 0.5,
        followers: [{ id: "follower", motorId: "right", motorAlignment: "Opposed" }],
        simulation: { mechanism: "elevator", params: { sprocketRadius: 1, minHeight: 0, maxHeight: 60, carriageMass: 10 } },
        substates: [substate("eOff", "OFF", "neutral"), substate("eHome", "HOME", "position_motion_magic"),
            substate("eScore", "SCORE", "position_motion_magic", { setpoint: 55.5, enableFOC: false, feedforward: -0.25 })] },
    { id: "arm", kind: "subsystem", name: "ARM", motorId: "armMotor", unitBasis: "deg", positionTolerance: 3,
        simulation: { mechanism: "arm", params: { minAngle: -180, maxAngle: 180, cogDistance: 12, momentOfInertia: 100 } },
        substates: [substate("aHome", "HOME", "position_torque_current_foc"), substate("aScore", "SCORE", "position_voltage", { setpoint: 60 }),
            { id: "aWiggle", name: "WIGGLE", source: "custom", symbol: "wiggle" }] },
    { id: "roller", kind: "subsystem", name: "ROLLER", motorId: "rollerMotor", unitBasis: "rot_rpm", velocityTolerance: 30,
        simulation: { mechanism: "roller", params: { momentOfInertia: 0.5 } },
        substates: [substate("rStop", "STOP", "voltage"), substate("rIn", "INTAKE", "velocity_voltage", { setpoint: 1200 })] },

    state("mDefault", "main", "DEFAULT", { elevator: "eHome", arm: "aHome", roller: "rStop" }),
    state("mIntake", "main", "INTAKE", { roller: "rIn" }),
    state("mHold", "main", "HOLD", { arm: "aWiggle", roller: "rStop" }),
    state("mScore", "main", "SCORE", { elevator: "eScore", arm: "aScore", roller: "rIn" }, { notAwaited: ["roller"] }),
    trigger("wantPiece", "main", "WANT PIECE", "decision"),
    trigger("wantScore", "main", "WANT SCORE", "decision"),
    trigger("hasPiece", "main", "HAS PIECE", "beam_break"),
    trigger("clawFull", "main", "CLAW FULL", "object_near", { sensorId: "range", maxDistM: 0.05, debounceSec: 0.1 }),
    trigger("stalled", "main", "STALLED", "current_spike", { subsystemId: "roller", thresholdAmps: 35, debounceSec: 0.2 }),
    trigger("atSpeed", "main", "AT SPEED", "at_setpoint", { subsystemId: "roller", holdTimeSec: 0.05 }),
    trigger("done", "main", "DONE", "finished"),
    trigger("tooLong", "main", "TOO LONG", "timer_elapsed", { durationSec: 1.5 }),
    { id: "jammed", kind: "trigger", machineId: "main", name: "JAMMED", source: "custom", symbol: "isJammed" },

    state("tDefault", "teleop", "DEFAULT", { main: "mDefault" }),
    state("tIntake", "teleop", "INTAKE", { main: "mHold" }),
    state("tScore", "teleop", "SCORE", { main: "mScore" }),
    trigger("aButton", "teleop", "INTAKE BUTTON", "button"),
    trigger("rightTrigger", "teleop", "SCORE BUTTON", "button", { buttonName: "rightTrigger", controllerPort: 1, debounceSec: 0.05 }),
    trigger("startButton", "teleop", "CANCEL", "button", { buttonName: "start" }),
    trigger("arrived", "teleop", "ARRIVED", "arrived", { machineId: "main" }),
    trigger("scored", "teleop", "SCORED", "finished"),
].map((item) => (item.id === "hasPiece" ? { ...item, params: { ...item.params, sensorId: "beam" } } : item));

const nodes = [];
const arrows = [];
const placed = new Set();
function place(key, notSide = null) {
    if (placed.has(key)) return;
    placed.add(key);
    nodes.push({ id: `n-${key}`, itemId: key.replace(/#.*/, ""), position: [0, nodes.length * 40], notSide });
}
// Each line is a way from state to state. A "#2" marks a copy of a trigger, and "!" a NOT.
function way(...keys) {
    const names = keys.map((key) => key.replace("!", ""));
    keys.forEach((key, i) => place(names[i], key.startsWith("!") ? "left" : null));
    names.slice(1).forEach((name, i) => {
        const [startNodeId, endNodeId] = [`n-${names[i]}`, `n-${name}`];
        if (arrows.some((arrow) => arrow.startNodeId === startNodeId && arrow.endNodeId === endNodeId)) return;
        arrows.push({ id: `a-${arrows.length}`, startNodeId, endNodeId, waypoints: [] });
    });
}
way("mDefault", "wantPiece", "mIntake");
way("mIntake", "tooLong", "mDefault");
way("mIntake", "hasPiece", "atSpeed", "mHold");
way("mIntake", "clawFull", "mHold");
way("mIntake", "stalled", "!jammed", "mHold");
way("mHold", "done#2", "mDefault");
way("mHold", "wantScore", "mScore"); // drawn last, but a decision goes first
way("mScore", "done", "!hasPiece#2", "mDefault");
way("tDefault", "aButton", "tIntake");
way("tDefault", "rightTrigger", "tScore");
way("tIntake", "arrived", "tDefault");
way("tIntake", "startButton", "tDefault");
way("tScore", "scored", "tDefault");

export const javaProject = JSON.stringify({ format: "monophonic-project", version: 6, items, nodes, arrows, notBlocks: [] });

// A swerve drive with everything it can do. It is as its file says, except for a few later changes.
const tunerFile = readFileSync(new URL("TunerConstants.java", import.meta.url), "utf8");
const tuner = parseTunerConstants(tunerFile);
const swerve = newSwerve();
const wheelDevices = CORNERS.flatMap(({ corner, prefix }) => {
    const { driveMotorPort, steerMotorPort, encoderPort, driveConfig, steerConfig } = tuner.modules[corner];
    const steer = corner === "backRight" ? { ...steerConfig, "Slot0.kP": 90 } : steerConfig;
    return [
        motor(`${corner}Drive`, `${prefix} DRIVE`, corner === "backRight" ? 15 : driveMotorPort, { config: driveConfig, canBus: "canivore" }),
        motor(`${corner}Steer`, `${prefix} STEER`, steerMotorPort, { config: steer, canBus: "canivore", model: "X44" }),
        { id: `${corner}Encoder`, kind: "sensor", name: `${prefix} ENCODER`, deviceType: "CANCODER", port: encoderPort, canBus: "canivore" },
    ];
});
const driveSubstate = (id, name, template, params) => ({
    id, name, source: "template", templateId: `swerve.${template}`, params: { ...defaultParams(SUBSTATE_TEMPLATES[`swerve.${template}`]), ...params },
});
const drive = {
    id: "drive", kind: "subsystem", name: "DRIVE", classId: "SwerveDrive",
    swerve: {
        tunerFile, gyroId: "pigeon", params: { ...swerve.params, ...tuner.params },
        modules: Object.fromEntries(CORNERS.map(({ corner }) => [corner, {
            driveMotorId: `${corner}Drive`, steerMotorId: `${corner}Steer`, encoderId: `${corner}Encoder`,
            params: { ...tuner.modules[corner].params, ...(corner === "frontLeft" && { encoderOffset: 0.125 }) },
        }])),
    },
    substates: [
        driveSubstate("dPath", "TO REEF", "follow_path", { pathName: "Left to reef", startsHere: true }),
        driveSubstate("dUnused", "PATH MIDDLE", "follow_path", { pathName: "Middle" }), // no state uses it, so it is not written
        driveSubstate("dIdle", "IDLE", "idle"),
        driveSubstate("dDrive", "DRIVE", "drive"),
        driveSubstate("dSlow", "SLOW", "drive", { fieldCentric: false, speed: 0.3, controllerPort: 1 }),
        driveSubstate("dPoint", "TO FEEDER", "go_to_point", { x: 1.2, y: 7.05, heading: -54 }),
        driveSubstate("dLock", "LOCK", "lock_wheels"),
        { id: "dSpin", name: "SPIN", source: "custom", symbol: "wiggle" }, // also a symbol of the arm
    ],
};

// The same project with an auto routine that drives, and with cameras, and with what the export cannot write yet: a color sensor.
items.push(
    { id: "auto", kind: "machine", name: "AUTO" },
    { id: "camera", kind: "sensor", name: "CAMERA", deviceType: "VISION", port: 1,
        camera: { software: "Limelight", cameraName: "limelight-front", forward: 11.5, left: -4, up: 20, roll: 0, tilt: 25, turn: 10, correctsPose: true } },
    { id: "backCamera", kind: "sensor", name: "BACK CAMERA", deviceType: "VISION", port: 1,
        camera: { software: "Limelight", cameraName: "limelightsc0", forward: 0, left: 0, up: 0, roll: 0, tilt: 0, turn: 0, correctsPose: false } },
    { id: "color", kind: "sensor", name: "COLOR", deviceType: "CANANDCOLOR", port: 30 },
    ...wheelDevices,
    { id: "pigeon", kind: "sensor", name: "PIGEON", deviceType: "PIGEON3", port: 1, canBus: "canivore" },
    drive,
    state("oDefault", "auto", "DEFAULT", { main: "mDefault", drive: "dIdle" }),
    state("oPath", "auto", "TO REEF", { drive: "dPath" }),
    state("oScore", "auto", "SCORE", { main: "mScore", drive: "dIdle" }),
    trigger("soon", "auto", "SOON", "timer_elapsed", { durationSec: 0.5 }),
    trigger("there", "auto", "THERE", "finished"),
    trigger("scoredAuto", "auto", "SCORED", "finished"),
    trigger("aligned", "main", "ALIGNED", "drive_aligned", { pointId: "dPoint", maxDistM: 0.1 }),
    trigger("seesTag", "main", "SEES TAG", "target_seen", { sensorId: "backCamera", debounceSec: 0.1 }),
    trigger("isRed", "main", "IS RED", "color_seen", { sensorId: "color" }),
);
way("oDefault", "soon", "oPath");
way("oPath", "there", "oScore");
way("oPath", "!there#2", "oDefault");
way("oScore", "scoredAuto", "oDefault");
way("mIntake", "!isRed", "mHold"); // besides other ways between the same two states
way("mDefault", "!aligned", "mScore");
way("mScore", "aligned#2", "mHold");
way("mHold", "seesTag", "mDefault");

export const javaProjectWithDrive = JSON.stringify({ format: "monophonic-project", version: 6, items, nodes, arrows, notBlocks: [] });
