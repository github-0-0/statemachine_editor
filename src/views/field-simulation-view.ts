// The Simulation tab: the robot of the project on the 2023 field, moved by its own code or by a gamepad.
import * as store from "../core/store.ts";
import type { IntakeSide } from "../simulation/intake.ts";
import { isDriveKey, KEY_HELP } from "../simulation/gamepad.ts";
import { describeRobot } from "../simulation/robot-description.ts";
import type { TrippedSensor } from "../simulation/robot-link.ts";
import {
    connectedGamepad, currentSession, driverStation, onSession, placeRobot, pressKey, releaseKeys, setDriverStation, startSession, stopSession,
} from "../simulation/session.ts";
import type { LinkState } from "../simulation/worker.ts";
import { FIELD_2023 } from "../simulation/world.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { button, buttonRow, checkbox, element, field, numberInput, select, textInput, type SelectOption } from "../ui/controls.ts";
import { isModalOpen } from "../ui/modal.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import {
    changeSettings, chosenIntake, intakeRoller, intakeSensor, NONE, rollers, simulatedSensors, simulationSettings, startPose,
    type SimulatedSensor, type SimulationSettings,
} from "./field-simulation-settings.ts";
import { previewPanel, refreshPreview } from "./preview-view.ts";

const READINGS = 100; // milliseconds between two updates of the numbers
const CAMERAS: readonly SelectOption[] = [["field", "Whole field"], ["robot", "Robot on the field"]];
const MODES: readonly SelectOption[] = [["teleop", "Teleop"], ["autonomous", "Autonomous"]];
const ALLIANCES: readonly SelectOption[] = [["blue", "Blue"], ["red", "Red"]];
const SIDES: readonly SelectOption[] = [["front", "Front"], ["back", "Back"], ["left", "Left"], ["right", "Right"]];
const INWARD: readonly SelectOption[] = [["1", "Positive"], ["-1", "Negative"]];
const LINKS: Readonly<Record<LinkState, string>> = {
    waiting: "No robot code found, so the gamepad drives the robot directly",
    connected: "Connected to the robot code",
    "old library": "The robot code runs, but its library does not know this simulation. Update the library",
};
const SENSOR_TYPES = { DIO_DIGITAL_INPUT: "DIO", CANRANGE: "CANRANGE" } as const;

const isActive = () => byId("simulationView").classList.contains("active");
const hint = (text: string) => element("p", text, "inspector-hint");
const heading = (text: string) => keyed(text, element("h2", text, "hw-section-title"));

/* ---- Sensors ---- */
const trippedIds = new Set<string>();

// The sensor at the intake follows the simulated piece. An inverted digital input is on while it sees nothing.
function sensorState({ id, deviceType, port, canBus = "", inverted = false }: SimulatedSensor): TrippedSensor {
    const isAtIntake = id === intakeSensor()?.id;
    const isTripped = isAtIntake ? inverted && deviceType === "DIO_DIGITAL_INPUT" : trippedIds.has(id);
    return { type: SENSOR_TYPES[deviceType], port, bus: canBus, isTripped, isAtIntake };
}
const sensorStates = () => simulatedSensors().map(sensorState);

function sensorField({ id, name, deviceType, port }: SimulatedSensor) {
    if (id === intakeSensor()?.id) return keyed(`intake sensor ${id}`, hint(`${name} sees the piece that the intake holds.`));
    const label = deviceType === "CANRANGE" ? `${name} sees an object` : `${name} (DIO ${port}) is on`;
    return keyed(`sensor ${id}`, field(label, checkbox(trippedIds.has(id), (isTripped) => {
        if (isTripped) trippedIds.add(id);
        else trippedIds.delete(id);
        setDriverStation({ sensors: sensorStates() });
    })));
}

/* ---- Starting ---- */
function toggleSimulation() {
    if (currentSession()) return stopSession();
    clearError();
    const { address, mass } = simulationSettings();
    if (!/^wss?:\/\/./.test(address)) return showBanner("The address of the robot code has to start with ws://, such as ws://localhost:3300/wpilibws.");
    setDriverStation({ sensors: sensorStates() });
    startSession({ address, robot: describeRobot(mass, chosenIntake()).robot, pose: startPose() });
}

function setNumber(key: "mass" | "x" | "y" | "heading") {
    return (value: number) => {
        changeSettings({ [key]: value } satisfies Partial<SimulationSettings>);
        refreshPreview();
    };
}

/* ---- The side panel ---- */
function runCard() {
    const isRunning = currentSession() !== null;
    const { isEnabled, mode, alliance } = driverStation();
    const start = keyed("start", button(isRunning ? "Stop" : "Start", isRunning ? "End the simulation" : "Simulate this project's robot", toggleSimulation));
    if (!isRunning) return [buttonRow(start)];
    const enable = keyed("enable", button(isEnabled ? "Disable" : "Enable", "Like the driver station", () => {
        setDriverStation({ isEnabled: !driverStation().isEnabled });
        renderSimulation();
    }));
    enable.setAttribute("aria-pressed", String(isEnabled));
    const reset = keyed("reset", button("Put back", "Put the robot, cones and cubes back where they started", () => placeRobot(startPose())));
    return [
        buttonRow(start, enable, reset),
        keyed("mode", field("Mode", select(MODES, mode, (next) => setDriverStation({ mode: next as typeof mode })))),
        keyed("alliance", field("Alliance", select(ALLIANCES, alliance, (next) => {
            setDriverStation({ alliance: next as typeof alliance });
            placeRobot(startPose());
        }))),
    ];
}

function setupFields() {
    const { address, mass, x, y, heading: turned } = simulationSettings();
    return [
        keyed("address", field("Robot code", textInput(address, (next) => changeSettings({ address: next })))),
        keyed("mass", field("Robot mass (kg)", numberInput(mass, { min: 5, max: 100 }, setNumber("mass")))),
        keyed("x", field("Start X (m)", numberInput(x, { min: 0, max: FIELD_2023.length }, setNumber("x")))),
        keyed("y", field("Start Y (m)", numberInput(y, { min: 0, max: FIELD_2023.width }, setNumber("y")))),
        keyed("heading", field("Start heading (°)", numberInput(turned, { min: -360, max: 360 }, setNumber("heading")))),
    ];
}

type Named = { readonly id: string; readonly name: string };
const namedOptions = (all: readonly Named[]): SelectOption[] => [...all.map(({ id, name }): SelectOption => [id, name]), [NONE, "None"]];

function intakeFields() {
    if (!rollers().length) return [keyed("no roller", hint("An intake needs a subsystem whose simulation card says Roller."))];
    const { intakeSide, intakeInward } = simulationSettings();
    const change = (changes: Partial<SimulationSettings>) => {
        changeSettings(changes);
        renderSimulation();
    };
    const roller = keyed("intake", field("Roller", select(namedOptions(rollers()), intakeRoller()?.id ?? NONE, (intakeId) => change({ intakeId }))));
    if (!intakeRoller()) return [roller];
    return [
        roller,
        keyed("intake side", field("Side of the robot", select(SIDES, intakeSide, (side) => change({ intakeSide: side as IntakeSide })))),
        keyed("intake inward", field("Voltage that pulls in", select(INWARD, String(intakeInward), (sign) => change({ intakeInward: sign === "1" ? 1 : -1 })))),
        keyed("intake sensor", field("Sensor that sees the piece",
            select(namedOptions(simulatedSensors()), intakeSensor()?.id ?? NONE, (intakeSensorId) => change({ intakeSensorId })))),
    ];
}

function helpText() {
    const help = keyed("help", element("details", "", "simulation-help"));
    const steps = element("ol");
    steps.append(...[
        "Add this line to build.gradle, below wpi.sim.addDriverstation(): wpi.sim.addWebsocketsServer().defaultEnabled = true",
        "Update the robot library to a version that has OutsideWorld.",
        "Run “Simulate Robot Code” in VS Code, or gradlew run.",
        "If the Sim GUI opens, choose DS > Turn off DS there, or it overwrites the gamepad.",
        "Press Start here. The editor finds the robot code by itself, also if it starts later.",
    ].map((text) => element("li", text)));
    help.append(element("summary", "How to connect the robot code"), steps);
    return help;
}

// Called when the project or the simulation changes, not for each step.
export function renderSimulation() {
    if (!isActive()) return;
    const { camera, mass } = simulationSettings();
    const isRunning = currentSession() !== null;
    const { problems } = describeRobot(mass, chosenIntake());
    const sensors = simulatedSensors();
    redraw(byId("simulationSide"), "", () => [
        heading("Field simulation"), ...runCard(),
        keyed("camera", field("Show", select(CAMERAS, camera, (next) => {
            changeSettings({ camera: next as typeof camera });
            refreshPreview();
        }))),
        ...(isRunning ? [] : [...setupFields(), heading("Intake"), ...intakeFields()]),
        ...(sensors.length ? [heading("Sensors"), ...sensors.map(sensorField)] : []),
        ...(problems.length ? [heading("Not simulated"), ...problems.map((problem) => keyed(problem, hint(`${problem}.`)))] : []),
        heading("Driving"), keyed("keys", hint(KEY_HELP)), helpText(),
    ]);
    showReadings();
}

/* ---- The numbers under the view ---- */
const rounded = (value: number, digits = 1) => (Math.abs(value) < 0.5 / 10 ** digits ? 0 : value).toFixed(digits);

function mechanismLine({ id, angle, travel, current }: { readonly id: string; readonly angle: number; readonly travel: number | null; readonly current: number }) {
    const place = travel !== null ? `${rounded(travel, 2)} m` : `${rounded((angle * 180) / Math.PI, 0)}°`;
    return `${store.getAs("subsystem", id)?.name ?? "Deleted subsystem"}: ${place}, ${rounded(current, 0)} A`;
}

function readings() {
    const session = currentSession();
    if (!session) return ["Press Start to simulate the robot on the field of 2023 (Charged Up)."];
    if (!session.state) return ["Loading the field…"];
    const { pose, speed, battery, mechanisms, intake, seconds } = session.state;
    return [
        `${LINKS[session.link]}. ${connectedGamepad() ? "Gamepad connected" : "No gamepad, so use the keyboard"}.`,
        `${rounded(seconds)} s, robot at X ${rounded(pose.x, 2)} m, Y ${rounded(pose.y, 2)} m, ${rounded(speed, 2)} m/s`,
        `Battery ${rounded(battery.voltage)} V, ${rounded(battery.current, 0)} A, lowest ${rounded(battery.lowest)} V`,
        ...mechanisms.map(mechanismLine),
        ...(intake ? [`The intake ${intake.isHeld ? "holds" : "moves"} a ${intake.type}`] : []),
    ];
}

function showReadings() {
    const list = byId("simulationView").querySelector<HTMLElement>(".simulation-readings");
    if (list) redraw(list, "", () => readings().map((text) => element("li", text)));
}

/* ---- Setup ---- */
const isTyping = (target: HTMLElement) => target.matches("select, textarea, input:not([type=checkbox])");

export function setupSimulation() {
    const panel = previewPanel();
    panel.append(element("ul", "", "simulation-readings"));
    byId("simulationMain").append(panel);

    let wasRunning = false;
    onSession((failure) => {
        const isRunning = currentSession() !== null;
        if (isRunning !== wasRunning) {
            wasRunning = isRunning;
            renderSimulation();
        }
        if (failure) showBanner(`The field simulation ended. ${failure}`);
    });
    setInterval(() => { if (currentSession() && isActive()) showReadings(); }, READINGS);

    window.addEventListener("keydown", (event) => {
        if (!currentSession() || !isActive() || isModalOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
        if (isDriveKey(event.code) && !isTyping(event.target as HTMLElement)) pressKey(event.code, true);
    });
    window.addEventListener("keyup", ({ code }) => pressKey(code, false));
    window.addEventListener("blur", releaseKeys);
}
