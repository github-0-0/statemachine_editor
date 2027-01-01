// The Simulation tab: the robot of the project on the field of a game, moved by its own code or by a gamepad.
import * as store from "../core/store.ts";
import { GAMES } from "../games/registry.ts";
import { keyHelp } from "../simulation/gamepad.ts";
import { describeRobot } from "../simulation/robot-description.ts";
import type { TrippedSensor } from "../simulation/robot-link.ts";
import {
    connectedGamepad, currentSession, driverStation, onSession, placeRobot, refillShelves, setDriverStation, showEdges, startSession, stopSession,
} from "../simulation/session.ts";
import type { LinkState } from "../simulation/worker.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { button, buttonRow, checkbox, element, field, numberInput, select, textInput, type SelectOption } from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { driveKeys, keyList, setupDriveKeys } from "./drive-keys-view.ts";
import { changeSettings, refillKind, simulatedGame, simulationSettings, startPose, type SimulationSettings } from "./field-simulation-settings.ts";
import { describeIntake, intakeSensor, simulatedSensors, type SimulatedSensor } from "./intake-choice.ts";
import { intakeFields } from "./intake-view.ts";
import { givePieceByKey, humanPlayerFields, matchButtons, scoreboard, updateStations } from "./match-view.ts";
import { loadedRobot, onRobotChange, physicalRobot, previewPanel, refreshPreview, stopPicking } from "./preview-view.ts";

const READINGS = 100; // milliseconds between two updates of the numbers
const CAMERAS: readonly SelectOption[] = [["field", "Whole field"], ["driver", "From the drivers"], ["robot", "Robot on the field"]];
const GAME_OPTIONS = GAMES.map(({ id, name, year }): SelectOption => [id, `${year}, ${name}`]);
const MODES: readonly SelectOption[] = [["teleop", "Teleop"], ["autonomous", "Autonomous"]];
const ALLIANCES: readonly SelectOption[] = [["blue", "Blue"], ["red", "Red"]];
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
    if (id === intakeSensor()?.id) return keyed(`intake sensor ${id}`, hint(`${name} sees a piece between the rollers of the intake.`));
    const label = deviceType === "CANRANGE" ? `${name} sees an object` : `${name} (DIO ${port}) is on`;
    return keyed(`sensor ${id}`, field(label, checkbox(trippedIds.has(id), (isTripped) => {
        if (isTripped) trippedIds.add(id);
        else trippedIds.delete(id);
        setDriverStation({ sensors: sensorStates() });
    })));
}

/* ---- Starting ---- */
async function toggleSimulation() {
    if (currentSession()) return stopSession();
    clearError();
    stopPicking();
    const { address, mass, hasColliders } = simulationSettings();
    if (!/^wss?:\/\/./.test(address)) return showBanner("The address of the robot code has to start with ws://, such as ws://localhost:3300/wpilibws.");
    setDriverStation({ sensors: sensorStates() });
    refillShelves(refillKind());
    showEdges(hasColliders);
    const model = await physicalRobot(describeRobot(mass, null).robot.mechanisms);
    const { robot } = describeRobot(mass, describeIntake(loadedRobot()?.joints), model?.bodies);
    startSession({ game: simulatedGame().id, address, robot, meshes: model?.meshes ?? [], pose: startPose() });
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
    return [
        buttonRow(start, enable), keyed("match", buttonRow(...matchButtons())),
        keyed("mode", field("Mode", select(MODES, mode, (next) => setDriverStation({ mode: next as typeof mode })))),
        keyed("alliance", field("Alliance", select(ALLIANCES, alliance, (next) => {
            setDriverStation({ alliance: next as typeof alliance });
            placeRobot(startPose());
        }))),
    ];
}

function setupFields() {
    const { address, mass, x, y, heading: turned } = simulationSettings();
    const { id, field: { length, width } } = simulatedGame();
    const game = keyed("game", field("Game", select(GAME_OPTIONS, id, (gameId) => {
        changeSettings({ gameId });
        renderSimulation();
        refreshPreview();
    })));
    return [
        ...(GAMES.length > 1 ? [game] : []),
        keyed("address", field("Robot code", textInput(address, (next) => changeSettings({ address: next })))),
        keyed("mass", field("Robot mass (kg)", numberInput(mass, { min: 5, max: 100 }, setNumber("mass")))),
        keyed("x", field("Start X (m)", numberInput(x, { min: 0, max: length }, setNumber("x")))),
        keyed("y", field("Start Y (m)", numberInput(y, { min: 0, max: width }, setNumber("y")))),
        keyed("heading", field("Start heading (°)", numberInput(turned, { min: -360, max: 360 }, setNumber("heading")))),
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
    const { camera, mass, hasColliders } = simulationSettings();
    const isRunning = currentSession() !== null;
    const { problems } = describeRobot(mass, describeIntake());
    const sensors = simulatedSensors();
    const { name, year } = simulatedGame();
    redraw(byId("simulationSide"), "", () => [
        heading(`Field simulation: ${year}, ${name}`), ...runCard(),
        keyed("camera", field("Show", select(CAMERAS, camera, (next) => {
            changeSettings({ camera: next as typeof camera });
            refreshPreview();
        }))),
        keyed("colliders", field("Show colliders", checkbox(hasColliders, (next) => {
            changeSettings({ hasColliders: next });
            showEdges(next);
        }))),
        ...(isRunning ? [] : [...setupFields(), heading("Intake"), ...intakeFields(renderSimulation)]),
        heading("Human players"), ...humanPlayerFields(),
        ...(sensors.length ? [heading("Sensors"), ...sensors.map(sensorField)] : []),
        ...(problems.length ? [heading("Not simulated"), ...problems.map((problem) => keyed(problem, hint(`${problem}.`)))] : []),
        heading("Driving"), keyed("keys", hint(keyHelp(driveKeys()))), keyList(renderSimulation), helpText(),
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
    if (!session) return ["Press Start to simulate the robot on the field."];
    if (!session.state) return ["Loading the field…"];
    const { pose, speed, battery, mechanisms, seen, touched, seconds } = session.state;
    // Always there, because another line would change the size of the 3D view.
    const held = seen ? `There is a ${simulatedGame().kinds[seen].label} between the rollers` : touched ? "The rollers touch a piece" : "The intake is empty";
    return [
        `${LINKS[session.link]}. ${connectedGamepad() ? "Gamepad connected" : "No gamepad, so use the keyboard"}.`,
        `${rounded(seconds)} s, robot at X ${rounded(pose.x, 2)} m, Y ${rounded(pose.y, 2)} m, ${rounded(speed, 2)} m/s`,
        `Battery ${rounded(battery.voltage)} V, ${rounded(battery.current, 0)} A, lowest ${rounded(battery.lowest)} V`,
        ...mechanisms.map(mechanismLine),
        ...(session.robot.intake ? [held] : []),
    ];
}

function showReadings() {
    const view = byId("simulationView");
    const list = view.querySelector<HTMLElement>(".simulation-readings");
    const state = currentSession()?.state;
    const stock = state ? [`The human players have ${updateStations(byId("simulationSide"), state)}`] : [];
    if (list) redraw(list, "", () => [...readings(), ...stock].map((text) => element("li", text)));
    const board = view.querySelector<HTMLElement>(".simulation-board")!;
    board.hidden = !state;
    if (state) redraw(board, "", () => scoreboard(state));
}

/* ---- Setup ---- */
export function setupSimulation() {
    const panel = previewPanel();
    const board = element("div", "", "simulation-board");
    board.hidden = true;
    byId("simulationMain").append(board);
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

    onRobotChange(renderSimulation);
    setupDriveKeys(isActive, renderSimulation, givePieceByKey);
}
