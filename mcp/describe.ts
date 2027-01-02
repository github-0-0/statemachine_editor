// The open project as an assistant reads it: with names instead of IDs, and paths instead of nodes and arrows.
import * as boards from "../src/core/boards.ts";
import { CAMERA_SETTINGS, cameraSettings, cameraWarnings } from "../src/core/cameras.ts";
import { usersOf } from "../src/core/machines.ts";
import { pathWarnings } from "../src/core/path-substates.ts";
import { findProblems } from "../src/core/problems.ts";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, type Template } from "../src/core/registry.ts";
import { MECHANISMS } from "../src/core/simulation.ts";
import * as store from "../src/core/store.ts";
import { MODULE_SETTINGS, SWERVE_SETTINGS, slotsOf } from "../src/core/swerve.ts";
import type { CustomCode, Finding, FromTemplate, Intake, Machine, Motor, Sensor, State, Subsystem, Swerve } from "../src/core/types.ts";
import { findUnfinished } from "../src/core/unfinished.ts";
import { findWarnings } from "../src/views/motor-warnings.ts";
import { describePaths } from "./board.ts";
import { showParams } from "./settings.ts";

const nameOf = (id: string | undefined) => (id ? store.get(id)?.name ?? "(deleted)" : "(not chosen yet)");

function describeSource(item: { readonly name: string } & (FromTemplate | CustomCode), templates: Readonly<Record<string, Template>>) {
    const notes = item.description ? { notes: item.description } : {};
    if (item.source === "custom") return { name: item.name, code: item.symbol ?? "", ...notes };
    return { name: item.name, preset: item.templateId, settings: showParams(templates[item.templateId], item.params), ...notes };
}

const describeMotor = ({ name, model, canBus = "rio", port, config = {} }: Motor) => ({ name, model, canBus, port, settings: config });

function describeSensor(sensor: Sensor) {
    const { name, deviceType, canBus, port, inverted } = sensor;
    if (deviceType === "VISION") return { name, deviceType, camera: showParams({ label: "", params: CAMERA_SETTINGS }, cameraSettings(sensor)) };
    return { name, deviceType, canBus, port, inverted };
}

const describeSwerve = (swerve: Swerve) => ({
    devices: Object.fromEntries(slotsOf(swerve).map(({ role, id }) => [role, nameOf(id)])),
    settings: showParams({ label: "", params: SWERVE_SETTINGS }, swerve.params),
    modules: Object.fromEntries(Object.entries(swerve.modules).map(([corner, { params }]) => [corner, showParams({ label: "", params: MODULE_SETTINGS }, params)])),
});

// Only shown: where it is depends on the 3D robot, so the user places it in the editor.
const describeIntake = ({ sensorId, ...others }: Intake) => ({ ...others, ...(sensorId && { sensor: nameOf(sensorId) }) });

function describeSubsystem({ name, motorId, followers = [], unitBasis = "rot", positionTolerance, velocityTolerance, simulation, intake, swerve, substates = [] }: Subsystem) {
    return {
        name,
        ...(swerve ? { swerveDrive: describeSwerve(swerve) } : {
            motor: nameOf(motorId),
            followers: followers.map((follower) => ({ motor: nameOf(follower.motorId), alignment: follower.motorAlignment })),
            unitBasis, positionTolerance, velocityTolerance,
            simulation: simulation && { mechanism: simulation.mechanism, settings: showParams(MECHANISMS[simulation.mechanism], simulation.params) },
        }),
        ...(intake && { intake: describeIntake(intake) }),
        substates: substates.map((substate) => describeSource(substate, SUBSTATE_TEMPLATES)),
    };
}

// What a state chooses for each subsystem, and for each state machine below.
function describeState({ name, assignments = {}, notAwaited = [] }: State) {
    const chosen = Object.entries(assignments).map(([id, chosenId]) => ({ entity: store.get(id), chosenId }));
    const substates = chosen.flatMap(({ entity, chosenId }) => (entity?.kind === "subsystem"
        ? [[entity.name, entity.substates?.find((substate) => substate.id === chosenId)?.name ?? "(deleted)"]] : []));
    const machineStates = chosen.flatMap(({ entity, chosenId }) => (entity?.kind === "machine" ? [[entity.name, nameOf(chosenId)]] : []));
    return {
        name, substates: Object.fromEntries(substates),
        ...(machineStates.length && { machineStates: Object.fromEntries(machineStates) }),
        ...(notAwaited.length && { notAwaited: notAwaited.map(nameOf) }),
    };
}

function describeMachine({ id, name }: Machine) {
    const inMachine = <T extends State | { machineId: string }>(items: readonly T[]) => items.filter(({ machineId }) => machineId === id);
    return {
        name, runBy: usersOf(id).map((user) => user.name),
        states: inMachine(store.list("state")).map(describeState),
        triggers: inMachine(store.list("trigger")).map((trigger) => describeSource(trigger, TRIGGER_TEMPLATES)),
        paths: describePaths(id),
    };
}

export const describeProject = () => ({
    motors: store.list("motor").map(describeMotor),
    sensors: store.list("sensor").map(describeSensor),
    subsystems: store.list("subsystem").map(describeSubsystem),
    machines: store.list("machine").map(describeMachine),
});

const textsOf = (findings: readonly Finding[]) => findings.map(({ text }) => text);

// The three lists of the Problems tab.
export const checkProject = () => ({
    problems: textsOf(findProblems()), unfinished: textsOf(findUnfinished(boards.boardOf)), 
    warnings: textsOf([...findWarnings(), ...pathWarnings(), ...cameraWarnings()]),
});
