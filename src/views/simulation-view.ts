// The card on the Subsystems tab with the constants to simulate a subsystem.
import { MOTOR_MODELS } from "../core/motors.ts";
import { MECHANISMS, editConstants, isMechanism, simulatedMotors, simulationOf } from "../core/simulation.ts";
import * as store from "../core/store.ts";
import type { Subsystem } from "../core/types.ts";
import { modelId } from "../preview/project-model.ts";
import type { Measurement } from "../preview/part-masses.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { button, buttonRow, element, field, ignoreHeldKeys, select, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";
import { openRobot } from "./open-robot.ts";
import { paramControl } from "./param-fields.ts";

const OPTIONS: readonly SelectOption[] = [["", "No simulation"], ...Object.entries(MECHANISMS).map(([type, { label }]) => [type, label] as const)];

const hint = (text: string) => element("p", text, "inspector-hint");

function motorsHint(subsystem: Subsystem) {
    const motors = simulatedMotors(subsystem);
    if (!motors) return hint("Choose a leader too. Its model and gear ratio are used.");
    const { leader, count, gearRatio, hasOtherModels } = motors;
    const model = MOTOR_MODELS[leader.model];
    return hint(`Also used, from the motors: ${count} × ${model}, gear ratio ${gearRatio}.${hasOtherModels ? ` All motors count as a ${model}.` : ""}`);
}

function constantFields({ id, simulation }: Subsystem) {
    if (!simulation) return [];
    const { mechanism, params } = simulation;
    return MECHANISMS[mechanism].params.map((param) => {
        const [key, label] = param;
        return keyed(key, field(label, paramControl(param, params, (value) => editConstants(id, mechanism, { [key]: value }))));
    });
}

// The code for the robot is loaded only now, because it needs Three.js, which is large.
async function measure(subsystem: Subsystem): Promise<Measurement> {
    const robot = await openRobot();
    if (!robot?.files.files) return { problem: "Load the .zip of your robot in the 3D Preview tab first." };
    const [{ readExportRobot }, { measureConstants }] = await Promise.all([import("../preview/export-robot.ts"), import("../preview/part-masses.ts")]);
    const model = readExportRobot(robot);
    return "problem" in model ? { problem: `The masses are missing, because ${model.problem}.` } : measureConstants(subsystem, model.joints);
}

async function fillIn(subsystem: Subsystem) {
    const measured = await measure(subsystem).catch((error): Measurement => {
        console.warn("Masses of the 3D robot:", error);
        return { problem: "The masses of the 3D robot could not be read." };
    });
    if ("problem" in measured) return showBanner(measured.problem);
    editConstants(subsystem.id, subsystem.simulation!.mechanism, measured.params);
    const { unweighed } = measured;
    if (!unweighed.length) return clearError();
    const others = unweighed.length > 3 ? ` and ${unweighed.length - 3} more` : "";
    showBanner(`Filled in, but these parts have no mass in the CAD: ${unweighed.slice(0, 3).join(", ")}${others}. The real values are larger.`);
}

function fillInButton(subsystem: Subsystem) {
    const el = button("Fill in from 3D robot", "Take the mass and inertia from the CAD, for the robot as it was exported", () => fillIn(subsystem));
    return keyed("fillIn", buttonRow(ignoreHeldKeys(el)));
}

export function simulationCard(subsystem: Subsystem) {
    const { id, name, simulation } = subsystem;
    const card = keyed("simulation", element("div", "", "subsystem glass no-active"));
    const choose = (type: string) => store.edit(id, ({ simulation: current }: Subsystem): Partial<Subsystem> =>
        ({ simulation: isMechanism(type) ? simulationOf(type, current) : undefined }));
    card.append(
        element("h3", `${name} simulation`),
        keyed("mechanism", field("Mechanism", select(OPTIONS, simulation?.mechanism, choose))),
        ...constantFields(subsystem),
    );
    if (!simulation) return card;
    if (modelId() !== null) card.append(fillInButton(subsystem));
    const note = MECHANISMS[simulation.mechanism].hint;
    card.append(...(note ? [hint(note)] : []), motorsHint(subsystem));
    return card;
}
