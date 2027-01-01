// The settings of the intake in the Simulation tab.
import { button, buttonRow, element, field, numberInput, select, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";
import { changeIntake, chooseRoller, currentIntake, intakeRoller, intakeSensor, NONE, rollers, simulatedSensors } from "./intake-choice.ts";
import { isPicking, loadedRobot, pickOnRobot, refreshPreview, stopPicking } from "./preview-view.ts";

const FRAME = ""; // instead of the name of a part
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

// What a click on the 3D robot sets.
const POINTS = {
    position: { start: "Click where it takes pieces", now: "Click the intake on the robot…", title: "Take the part and the place from the 3D view" },
    hold: { start: "Click where it holds them", now: "Click the holding point…", title: "Take the holding point from the 3D view" },
};
type Point = keyof typeof POINTS;
let picking: Point = "position"; // only matters while isPicking()

function pickButton(point: Point, render: () => void) {
    const { start, now, title } = POINTS[point];
    const isActive = isPicking() && picking === point;
    const pick = button(isActive ? now : start, title, () => {
        const isOther = isPicking() && !isActive;
        if (isOther) stopPicking();
        picking = point;
        pickOnRobot((place) => {
            if (place) changeIntake({ [point]: place.position.map(toCentimeters), ...(point === "position" && { part: place.part }) });
            render();
        });
        render();
    });
    pick.setAttribute("aria-pressed", String(isActive));
    return keyed(`intake pick ${point}`, buttonRow(pick));
}

const axisFields = (point: Point, labels: readonly string[]) => labels.map((label, axis) =>
    keyed(`intake ${label}`, field(label, numberInput(toCentimeters(currentIntake()![point][axis]), LIMITS, (value) =>
        changeIntake({ [point]: currentIntake()![point].map((old, i) => (i === axis ? value : old)) })))));

const sizeField = (size: "depth" | "width" | "height", label: string) =>
    keyed(`intake ${size}`, field(label, numberInput(toCentimeters(currentIntake()![size]), SIZES, (value) => changeIntake({ [size]: value }))));

function placeFields(render: () => void) {
    const { part } = currentIntake()!;
    const robot = loadedRobot();
    return [
        ...(robot ? [pickButton("position", render)] : [hint("With a 3D robot from the 3D Preview tab, the intake can be on a part that moves.")]),
        keyed("intake part", field("On the part", select(partOptions(part), part ?? FRAME, (name) => changeIntake({ part: name || null })))),
        ...(robot && part && !robot.parts.has(part) ? [hint(`The 3D robot has no part ${part}, so the intake is on the frame.`)] : []),
        ...axisFields("position", AXES),
        sizeField("depth", "Depth, front to back (m)"),
        sizeField("width", "Width, left to right (m)"),
        sizeField("height", "Height (m)"),
        hint("It takes a piece whose middle is in the orange box of the 3D view, and pulls it to the holding point, the orange dot."),
        ...(robot ? [pickButton("hold", render)] : []),
        ...axisFields("hold", AXES.map((label) => `Hold at ${label}`)),
        hint("All measured from the middle of the robot on the floor, with the 3D robot as it was exported."),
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
