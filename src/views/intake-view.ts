// The settings of the intake in the Simulation tab.
import { FACINGS } from "../core/intake.ts";
import type { Facing, Vector } from "../core/types.ts";
import { button, buttonRow, element, field, numberInput, select, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";
import { changeIntake, chooseRoller, currentIntake, intakeRoller, intakeSensor, NONE, rollers, simulatedSensors } from "./intake-choice.ts";
import { isPicking, loadedRobot, pickOnRobot, refreshPreview } from "./preview-view.ts";

const FRAME = ""; // instead of the name of a part
const FACING_OPTIONS = Object.entries(FACINGS).map(([facing, { label }]): SelectOption => [facing, label]);
const INWARD: readonly SelectOption[] = [["1", "Positive"], ["-1", "Negative"]];
const AXES = ["X, forward (m)", "Y, to the left (m)", "Z, up (m)"];
const LIMITS = { min: -3, max: 3 }; // meters
const SIZES = { min: 0.05, max: 2 }; // meters

const hint = (text: string) => keyed(text, element("p", text, "inspector-hint"));
const toCentimeters = (meters: number) => Math.round(meters * 100) / 100;

type Named = { readonly id: string; readonly name: string };
const optionsOf = (all: readonly Named[], none: string): SelectOption[] => [...all.map(({ id, name }): SelectOption => [id, name]), [none, "None"]];

// The parts of the robot model. One that the model does not have any more is kept, so that one can see what is wrong.
function partOptions(chosen: string | null): SelectOption[] {
    const names = loadedRobot()?.joints.map(({ name }) => name) ?? [];
    if (chosen && !names.includes(chosen)) names.push(chosen);
    return [[FRAME, "Frame, does not move"], ...names.map((name): SelectOption => [name, name])];
}

function placeFields(render: () => void) {
    const { part, position, width, height, depth, facing } = currentIntake()!;
    const robot = loadedRobot();
    const isLying = facing === "up" || facing === "down"; // the box then lies on its side
    const pick = button(isPicking() ? "Click the intake on the robot…" : "Click its place on the robot", "Take the part and the place from the 3D view", () => {
        pickOnRobot((place) => {
            if (place) changeIntake({ part: place.part, position: place.position.map(toCentimeters) as unknown as Vector });
            render();
        });
        render();
    });
    pick.setAttribute("aria-pressed", String(isPicking()));
    const axisField = (label: string, axis: number) => keyed(`intake ${label}`, field(label, numberInput(toCentimeters(position[axis]), LIMITS, (value) =>
        changeIntake({ position: currentIntake()!.position.map((old, i) => (i === axis ? value : old)) as unknown as Vector }))));
    return [
        ...(robot ? [keyed("intake pick", buttonRow(pick))] : [hint("With a 3D robot from the 3D Preview tab, the intake can be on a part that moves.")]),
        keyed("intake part", field("On the part", select(partOptions(part), part ?? FRAME, (name) => changeIntake({ part: name || null })))),
        ...(robot && part && !robot.parts.has(part) ? [hint(`The 3D robot has no part ${part}, so the intake is on the frame.`)] : []),
        ...AXES.map(axisField),
        keyed("intake facing", field("Takes pieces from", select(FACING_OPTIONS, facing, (next) => changeIntake({ facing: next as Facing })))),
        keyed("intake width", field("Width (m)", numberInput(toCentimeters(width), SIZES, (next) => changeIntake({ width: next })))),
        keyed("intake height", field(isLying ? "Length, forward (m)" : "Height (m)", numberInput(toCentimeters(height), SIZES, (next) => changeIntake({ height: next })))),
        keyed("intake depth", field("Depth (m)", numberInput(toCentimeters(depth), SIZES, (next) => changeIntake({ depth: next })))),
        hint("Measured from the middle of the robot on the floor, with the 3D robot as it was exported. The orange box in the 3D view shows where it takes pieces."),
    ];
}

export function intakeFields(render: () => void) {
    if (!rollers().length) return [hint("An intake needs a subsystem whose simulation card says Roller.")];
    const roller = keyed("intake", field("Roller", select(optionsOf(rollers(), NONE), intakeRoller()?.id ?? NONE, (id) => {
        chooseRoller(id);
        render();
        refreshPreview();
    })));
    const intake = currentIntake();
    if (!intake) return [roller];
    return [
        roller, ...placeFields(render),
        keyed("intake inward", field("Voltage that pulls in", select(INWARD, String(intake.inward), (sign) => changeIntake({ inward: sign === "1" ? 1 : -1 })))),
        keyed("intake sensor", field("Sensor that sees the piece", select(optionsOf(simulatedSensors(), ""), intakeSensor()?.id ?? "", (sensorId) => changeIntake({ sensorId })))),
    ];
}
