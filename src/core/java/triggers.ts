// Triggers as Java code. Each use of a trigger is a new SmTrigger, because a debounce or a timer remembers what it has seen.
import { whyCameraWaits } from "../cameras.ts";
import { pointWithId } from "../path-substates.ts";
import * as store from "../store.ts";
import { isDefaultState } from "../default-state.ts";
import { statesOf } from "../machines.ts";
import type { Machine, Params, Sensor, State, Subsystem, Trigger } from "../types.ts";
import type { Step } from "./paths.ts";
import type { JavaContext } from "./java-file.ts";
import { isNear, measuredBy } from "./subsystems.ts";
import { isMethodName, number, pascalCase, text } from "./text.ts";

// The methods of WPILib's XboxController. Back and Start are called View and Menu there since 2027.
const BUTTONS: Readonly<Record<string, string>> = {
    a: "getAButton", b: "getBButton", x: "getXButton", y: "getYButton",
    leftBumper: "getLeftBumperButton", rightBumper: "getRightBumperButton",
    leftStick: "getLeftStickButton", rightStick: "getRightStickButton", back: "getViewButton", start: "getMenuButton",
    povUp: "getDpadUpButton", povDown: "getDpadDownButton", povLeft: "getDpadLeftButton", povRight: "getDpadRightButton",
};
const ANALOG_BUTTONS: Readonly<Record<string, string>> = { leftTrigger: "getLeftTrigger", rightTrigger: "getRightTrigger" };
const PRESSED = 0.5; // how far an analog trigger must be pulled

// What the export cannot write yet.
const NOT_YET: Readonly<Record<string, string>> = {
    color_seen: "color sensors cannot be exported yet",
};
// The substates of a swerve drive that come to an end. The others count as finished at once.
const ENDING_DRIVES = ["swerve.follow_path", "swerve.go_to_point"];

// Triggers that wait for something the simulation does not have, such as a game piece. There, a switch on the dashboard
// replaces them.
const SWITCHED_IN_SIM = ["beam_break", "object_near", "current_spike", "target_seen"];

export interface TriggerContext extends JavaContext {
    fieldOf(entityId: string): string; // of a subsystem, sensor, machine, state or decision
    controller(port: number): string;
    // Adds a method to the class if there is none with this body yet, and gives its name.
    method(name: string, type: string, body: string): string;
}

// Something that a state chooses, and that must be finished before the state is.
function* awaitedBy({ assignments = {}, notAwaited = [] }: State) {
    for (const [id, chosenId] of Object.entries(assignments)) if (!notAwaited.includes(id)) yield [id, chosenId] as const;
}

// Why a trigger cannot be written yet, if that is so. It must not become true or false instead: the robot would move at the
// wrong time.
export function whyNotYet(trigger: Trigger): string | undefined {
    if (trigger.source === "custom") return undefined;
    const sensor = store.getAs("sensor", trigger.params.sensorId as string);
    return NOT_YET[trigger.templateId] ?? (sensor && whyCameraWaits(sensor));
}

function toleranceOf({ id, name, positionTolerance, velocityTolerance }: Subsystem, measured: "position" | "velocity", { report }: JavaContext) {
    const tolerance = (measured === "position" ? positionTolerance : velocityTolerance) ?? 0;
    if (!tolerance) report(id, [`${measured}Tolerance`], `${name}: enter its ${measured} tolerance, which says when it has reached its setpoint`);
    return tolerance;
}

// What must be true when a state has done what it asks for. Nothing if it is finished at once.
function finishedChecks(state: State, context: TriggerContext): string[] {
    return [...awaitedBy(state)].flatMap(([id, chosenId]) => {
        const lower = store.getAs("state", chosenId);
        if (lower) {
            const machine = context.fieldOf(id);
            const checks = [`${machine}.getState() == ${context.fieldOf(chosenId)}`, `${finishedMethod(lower, context)}()`];
            // When the mode changes, the machine below has no target if it cannot reach this state from where it is.
            // Waiting for it would then never end, because it waits for the next state of the machine on top.
            return isDefaultState(state) ? [`(${machine}.getTarget() == null || (${checks.join(" && ")}))`] : checks;
        }
        const subsystem = store.getAs("subsystem", id);
        const substate = subsystem?.substates?.find((other) => other.id === chosenId);
        if (ENDING_DRIVES.includes(substate?.templateId ?? "")) return [`${context.fieldOf(id)}.isFinished(${text(substate!.name)})`];
        const measured = substate && measuredBy(substate);
        return measured ? [isNear(subsystem!, context.fieldOf(id), measured, toleranceOf(subsystem!, measured, context), context)] : [];
    });
}

// The method that tells whether a state has done what it asks for.
function finishedMethod(state: State, context: TriggerContext): string {
    const checks = finishedChecks(state, context);
    const name = `${context.fieldOf(state.id)}IsFinished`;
    return context.method(name, "boolean", `return ${checks.length ? checks.join("\n\t\t&& ") : "true"};`);
}

// The method that tells whether a machine has reached its target, and has finished what it does there.
function arrivedMethod(machine: Machine, context: TriggerContext) {
    const field = context.fieldOf(machine.id);
    const checks = statesOf(machine.id).map((state) => `(state == ${context.fieldOf(state.id)} && ${finishedMethod(state, context)}())`);
    return context.method(`${field}HasArrived`, "boolean", [
        `${context.imports.use("Superstate")} state = ${field}.getState();`,
        "return state != null",
        "\t\t&& state == " + `${field}.getTarget()`,
        `\t\t&& (${checks.join("\n\t\t\t\t|| ")});`,
    ].join("\n"));
}

// Whether "At setpoint" compares a position or a velocity. That depends on what the subsystem does at the time.
function measuredIn(state: State, subsystem: Subsystem, trigger: Trigger, { report }: JavaContext) {
    const { name, substates = [] } = subsystem;
    const chosen = substates.find(({ id }) => id === state.assignments?.[subsystem.id]);
    const kinds = new Set((chosen ? [chosen] : substates).map(measuredBy).filter((kind) => kind !== undefined));
    if (kinds.size === 1) return [...kinds][0];
    report(state.id, [subsystem.id], kinds.size
        ? `${trigger.name} waits for ${name}: choose its substate in ${state.name}, to say whether that is a position or a velocity`
        : `${trigger.name} waits for ${name}, but in ${state.name} it has no position or velocity to reach`);
    return undefined;
}

function sensorIsTriggered({ id, deviceType, inverted = false }: Sensor, params: Params, context: TriggerContext) {
    const field = context.fieldOf(id);
    const signal = deviceType === "CANRANGE" ? `${field}.getIsDetected().getValue()` : `${field}.get()`;
    return inverted !== params.inverted ? `!${signal}` : signal;
}

// The condition of a template: a lambda or method reference. Null if something is missing, which was reported.
function conditionOf(trigger: Trigger, params: Params, from: State, context: TriggerContext) {
    const { imports } = context;
    const subsystem = store.getAs("subsystem", params.subsystemId as string);
    const sensor = store.getAs("sensor", params.sensorId as string);
    switch (trigger.templateId) {
        case "button": {
            const controller = context.controller(Number(params.controllerPort));
            const button = params.buttonName as string;
            return Object.hasOwn(ANALOG_BUTTONS, button) ? `() -> ${controller}.${ANALOG_BUTTONS[button]}() > ${PRESSED}` : `${controller}::${BUTTONS[button]}`;
        }
        case "beam_break":
            return sensor ? `() -> ${sensorIsTriggered(sensor, params, context)}` : null;
        case "object_near":
            return sensor ? `() -> ${context.fieldOf(sensor.id)}.getDistance().getValue().in(${imports.unit("Meters")}) < ${number(Number(params.maxDistM))}` : null;
        case "target_seen":
            return sensor ? `${context.fieldOf(sensor.id)}::hasTarget` : null;
        case "drive_aligned": {
            const point = pointWithId(params.pointId as string);
            const tolerances = `${imports.amount("Meters", number(Number(params.maxDistM)))}, ${imports.amount("Degrees", number(Number(params.headingTolDeg)))}`;
            return point ? `() -> ${context.fieldOf(point.drive.id)}.isAligned(${text(point.substate.name)}, ${tolerances})` : null;
        }
        case "at_setpoint": {
            const measured = subsystem && measuredIn(from, subsystem, trigger, context);
            if (!measured) return null;
            const tolerance = Number(params.tolerance) || toleranceOf(subsystem, measured, context);
            return `() -> ${isNear(subsystem, context.fieldOf(subsystem.id), measured, tolerance, context)}`;
        }
        case "current_spike":
            return subsystem
                ? `() -> Math.abs(${context.fieldOf(subsystem.id)}.motor.getCurrent().in(${imports.unit("Amps")})) > ${number(Number(params.thresholdAmps))}` : null;
        case "finished":
            return `this::${finishedMethod(from, context)}`;
        case "arrived": {
            const machine = store.getAs("machine", params.machineId as string);
            return machine ? `this::${arrivedMethod(machine, context)}` : null;
        }
        default:
            context.report(trigger.id, [], `${trigger.name} cannot be exported: its preset is unknown`);
            return null;
    }
}

const newTrigger = (condition: string, name: string, { imports }: JavaContext) => `new ${imports.use("SmTrigger")}(${condition}, ${text(name)})`;

function triggerCode(trigger: Trigger, from: State, context: TriggerContext) {
    const { id, name } = trigger;
    const { imports } = context;
    if (trigger.source === "custom") {
        const symbol = (trigger.symbol ?? "").trim();
        if (!symbol) return null; // named as unfinished
        if (!isMethodName(symbol)) context.report(id, ["symbol"], `${name}: its symbol must be a Java name, such as atSpeed`);
        return newTrigger(`robotCode::${symbol}`, name, context);
    }
    const { params } = trigger;
    if (trigger.templateId === "timer_elapsed") {
        return `${imports.use("SmTrigger")}.timer(${imports.amount("Seconds", number(Number(params.durationSec)))}, ${text(name)})`;
    }
    const condition = conditionOf(trigger, params, from, context);
    if (condition === null) return null;
    const hold = Number(params.debounceSec ?? params.holdTimeSec ?? 0);
    const debounce = hold ? `\n\t\t.debounce(${imports.amount("Seconds", number(hold))}, ${text(name)})` : "";
    // The debounce comes after the switch, so that it applies to the switch too
    const simSwitch = SWITCHED_IN_SIM.includes(trigger.templateId ?? "")
        ? `\n\t\t.tunableInSim(${text(`${store.getAs("machine", trigger.machineId)!.name}/${name}`)})` : "";
    return newTrigger(condition, name, context) + simSwitch + debounce;
}

export const isDecision = (trigger: Trigger | undefined) => trigger?.templateId === "decision";

// The code for one trigger on a path, or null if it cannot be written.
export function stepCode({ triggerId, isInverted }: Step, from: State, machineField: string, context: TriggerContext) {
    const trigger = store.getAs("trigger", triggerId)!;
    const not = isInverted ? ".not()" : "";
    if (isDecision(trigger)) return context.fieldOf(triggerId) + not;
    const code = triggerCode(trigger, from, context);
    if (code === null) return null;
    return `${context.method(machineField + pascalCase(trigger.name, "Trigger"), "SmTrigger", `return ${code};`)}()${not}`;
}

// The condition of a way out of a state. It always waits until the state is finished. `condition` is what else it waits
// for, or null.
export function whenFinished(from: State, condition: string | null, context: TriggerContext) {
    if (condition && !finishedChecks(from, context).length) return condition;
    const trigger = newTrigger(`this::${finishedMethod(from, context)}`, `${from.name} is finished`, context);
    const finished = `${context.method(`${context.fieldOf(from.id)}WhenFinished`, "SmTrigger", `return ${trigger};`)}()`;
    return condition ? `${finished}.and(${condition})` : finished;
}
