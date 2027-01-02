// The settings of the intake in the Simulation tab.
import type { IntakeRoller, Vector } from "../core/types.ts";
import { fromView } from "../preview/robot-folder.ts";
import type { PickedRoller } from "../preview/scene.ts";
import { showBanner } from "../ui/banner.ts";
import { button, buttonRow, checkbox, element, field, numberInput, select, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";
import { changeIntake, chooseRoller, currentIntake, hasOwnRollers, intakeRoller, intakeSensor, NONE, rollers, simulatedSensors } from "./intake-choice.ts";
import { isPicking, loadedRobot, pickRoller, refreshPreview, stopPicking } from "./preview-view.ts";

const FRAME = ""; // instead of the name of a part
const INWARD: readonly SelectOption[] = [["1", "Positive"], ["-1", "Negative"]];
const PLACES = ["X, forward (m)", "Y, to the left (m)", "Z, up (m)"];
const AXES: readonly (readonly [name: string, label: string, axis: Vector])[] =
    [["x", "Front to back", [1, 0, 0]], ["y", "Left to right", [0, 1, 0]], ["z", "Up and down", [0, 0, 1]]];
const SLANTED = "slanted";
const STRAIGHT = 0.9999; // the cosine between an axis and one of AXES that counts as the same
const LIMITS = { min: -3, max: 3 }; // meters
const SIZES = { min: 0.01, max: 2 }; // meters
const NEAR = 0.01; // meters. Two rollers this close are the same one

const hint = (text: string) => keyed(text, element("p", text, "inspector-hint"));
const rounded = (value: number, digits = 3) => Number(value.toFixed(digits));

type Named = { readonly id: string; readonly name: string };
const optionsOf = (all: readonly Named[], none: string): SelectOption[] => [...all.map(({ id, name }): SelectOption => [id, name]), [none, "None"]];

/* ---- Changing rollers ---- */
const listed = () => currentIntake()!.rollers;
const changeRollerAt = (index: number, changes: Partial<IntakeRoller>) => changeIntake({ rollers: listed().map((roller, i) => (i === index ? { ...roller, ...changes } : roller)) });

const rollerOf = ({ part, position, axis, radius, width }: PickedRoller): IntakeRoller => {
    const inRobot = ({ x, y, z }: PickedRoller["axis"]) => fromView([x, y, z]).map((value) => rounded(value, 4)) as unknown as Vector;
    return { part, position: inRobot(position), axis: inRobot(axis), radius: rounded(radius, 4), width: rounded(width, 4) };
};
const isSame = (a: IntakeRoller, b: IntakeRoller) => a.part === b.part && Math.hypot(...a.position.map((value, i) => value - b.position[i])) < NEAR;

function addRollers(picked: readonly PickedRoller[]) {
    if (!picked.length) return showBanner("This part is not round. Click a roller or a wheel.");
    const old = hasOwnRollers() ? listed() : [];
    changeIntake({ rollers: [...old, ...picked.map(rollerOf).filter((roller) => !old.some((other) => isSame(roller, other)))] });
}

/* ---- Fields ---- */
// The parts of the robot model. One that the model does not have any more is kept, so that one can see what is wrong.
function partOptions(chosen: string | null): SelectOption[] {
    const names = loadedRobot()?.joints.map(({ name }) => name) ?? [];
    if (chosen && !names.includes(chosen)) names.push(chosen);
    return [[FRAME, "Frame, does not move"], ...names.map((name): SelectOption => [name, name])];
}

function axisSelect({ axis }: IntakeRoller, change: (axis: Vector) => void) {
    const size = Math.hypot(...axis);
    const current = AXES.find(([, , other]) => Math.abs(other.reduce((sum, value, i) => sum + value * axis[i], 0)) > STRAIGHT * size)?.[0] ?? SLANTED;
    const options = [...AXES.map(([name, label]): SelectOption => [name, label]), ...(current === SLANTED ? [[SLANTED, "As on the robot"] as const] : [])];
    return select(options, current, (name) => {
        const chosen = AXES.find(([other]) => other === name);
        if (chosen) change(chosen[2]);
    });
}

function rollerFields(roller: IntakeRoller, index: number, render: () => void) {
    const { part = null, position, radius, width, isReversed = false } = roller;
    const robot = loadedRobot();
    const change = (changes: Partial<IntakeRoller>) => changeRollerAt(index, changes);
    const box = keyed(`roller ${index}`, element("details", "", "simulation-roller"));
    const remove = button("Remove", `Remove roller ${index + 1}`, () => {
        changeIntake({ rollers: listed().filter((_, i) => i !== index) });
        render();
    });
    box.append(
        element("summary", `Roller ${index + 1}: ${Math.round(radius * 2000)} mm thick, ${Math.round(width * 1000)} mm wide${part ? `, on ${part}` : ""}`),
        keyed("reversed", field("Turns the other way", checkbox(isReversed, (next) => change({ isReversed: next || undefined })))),
        keyed("part", field("On the part", select(partOptions(part), part ?? FRAME, (name) => change({ part: name || null })))),
        ...(robot && part && !robot.parts.has(part) ? [hint(`The 3D robot has no part ${part}, so the roller is on the frame.`)] : []),
        ...PLACES.map((label, axis) => keyed(label, field(label, numberInput(rounded(position[axis]), LIMITS, (value) =>
            change({ position: position.map((old, i) => (i === axis ? value : old)) as unknown as Vector }))))),
        keyed("axis", field("Direction", axisSelect(roller, (axis) => change({ axis })))),
        keyed("diameter", field("Diameter (m)", numberInput(rounded(radius * 2), SIZES, (value) => change({ radius: value / 2 })))),
        keyed("width", field("Width (m)", numberInput(rounded(width), SIZES, (value) => change({ width: value })))),
        buttonRow(remove),
    );
    return box;
}

function pickButton(render: () => void) {
    const isActive = isPicking();
    const pick = button(isActive ? "Click a roller on the robot…" : "Add rollers from the 3D view", "Then click a roller or a wheel of the intake. Those with the same shape on the same part come along.", () => {
        if (isActive) stopPicking();
        else pickRoller((picked) => {
            if (picked) addRollers(picked);
            render();
        });
        render();
    });
    pick.setAttribute("aria-pressed", String(isActive));
    return keyed("pick", pick);
}

function rollerList(render: () => void) {
    const isOwn = hasOwnRollers();
    const own = button(isOwn ? "Add a roller" : "Change these rollers", "Type where a roller is", () => {
        const all = listed();
        changeIntake({ rollers: isOwn ? [...all, all[all.length - 1]] : all });
        render();
    });
    return [
        ...(isOwn ? listed().map((roller, i) => rollerFields(roller, i, render)) : [hint("No rollers are chosen yet, so it has two upright ones in front of the bumpers, the orange ones in the 3D view.")]),
        keyed("roller buttons", buttonRow(...(loadedRobot() ? [pickButton(render)] : []), keyed("own", own))),
        hint("Rollers grip what they touch by friction. The arrows show which way they turn to pull a piece in. Places are measured from the middle of the robot on the floor, with the 3D robot as it was exported."),
    ];
}

export function intakeFields(render: () => void) {
    if (!rollers().length) return [hint("An intake needs a subsystem whose simulation card says Roller.")];
    const roller = keyed("intake", field("Turned by", select(optionsOf(rollers(), NONE), intakeRoller()?.id ?? NONE, (id) => {
        chooseRoller(id);
        render();
        refreshPreview();
    })));
    const intake = currentIntake();
    if (!intake) return [roller];
    return [
        roller, ...rollerList(render),
        keyed("intake inward", field("Voltage that pulls in", select(INWARD, String(intake.inward), (sign) => changeIntake({ inward: sign === "1" ? 1 : -1 })))),
        keyed("intake sensor", field("Sensor that sees the piece", select(optionsOf(simulatedSensors(), ""), intakeSensor()?.id ?? "", (sensorId) => changeIntake({ sensorId })))),
    ];
}
