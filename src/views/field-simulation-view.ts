// The Simulation tab: the robot of the project on the field of a game, moved by its own code or by a gamepad.
import { boardOf } from "../core/boards.ts";
import { wrapAngle } from "../core/path-file.ts";
import { drives } from "../core/path-substates.ts";
import { shapeOf } from "../core/season-fields.ts";
import * as store from "../core/store.ts";
import { GAMES } from "../games/registry.ts";
import { keyHelp } from "../simulation/gamepad.ts";
import { describeCode, topMachines } from "../simulation/project-code.ts";
import { describeRobot } from "../simulation/robot-description.ts";
import type { TrippedSensor } from "../simulation/robot-link.ts";
import {
    connectedGamepad, currentSession, driverStation, onSession, placeRobot, refillShelves, setDriverStation, showEdges, startSession, stopSession,
} from "../simulation/session.ts";
import type { MachineState } from "../simulation/state-machines.ts";
import type { LinkState, ShownCamera, SimulationReport } from "../simulation/worker.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { button, buttonRow, checkbox, element, field, numberInput, select, textInput, type SelectOption } from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { driveKeys, keyList, setupDriveKeys } from "./drive-keys-view.ts";
import { chooseSeason, chosenSeason } from "./field-choice.ts";
import { changeSettings, preloadKind, refillKind, simulatedGame, simulationSettings, startPose, type SimulationSettings } from "./field-simulation-settings.ts";
import { describeIntake, intakeSensor, simulatedSensors, type SimulatedSensor } from "./intake-choice.ts";
import { intakeFields } from "./intake-view.ts";
import { givePieceByKey, humanPlayerFields, matchButtons, scoreboard, updateStations } from "./match-view.ts";
import { loadedRobot, onRobotChange, physicalRobot, previewPanel, refreshPreview, stopPicking } from "./preview-view.ts";

const READINGS = 100; // milliseconds between two updates of the numbers
const CAMERAS: readonly SelectOption[] = [["field", "Whole field"], ["driver", "From the drivers"], ["robot", "Robot on the field"]];
const FIELDS = GAMES.map(({ id, name, year }): SelectOption => [id, `${name} (${year})`]); // as on the Paths tab
const MODES: readonly SelectOption[] = [["teleop", "Teleop"], ["autonomous", "Autonomous"]];
const ALLIANCES: readonly SelectOption[] = [["blue", "Blue"], ["red", "Red"]];
const LINKS: Readonly<Record<LinkState, string>> = {
    waiting: "No robot code found",
    connected: "Connected to the robot code",
    "old library": "The robot code runs, but its library does not know this simulation. Update the library",
};
const WITHOUT_CODE: readonly SelectOption[] = [["machines", "Run the state machines of this project"], ["gamepad", "Only drive with the gamepad"]];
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
    return { id, type: SENSOR_TYPES[deviceType], port, bus: canBus, isTripped, isAtIntake };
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
let startedCode = ""; // what the simulation that runs knows about the project
const projectCode = () => describeCode(boardOf, simulationSettings().machineIds);

async function toggleSimulation() {
    if (currentSession()) return stopSession();
    clearError();
    stopPicking();
    const { address, mass, hasColliders, hasStateMachines } = simulationSettings();
    if (!/^wss?:\/\/./.test(address)) return showBanner("The address of the robot code has to start with ws://, such as ws://localhost:3300/wpilibws.");
    setDriverStation({ sensors: sensorStates() });
    refillShelves(refillKind());
    showEdges(hasColliders);
    const model = await physicalRobot(describeRobot(mass, null).robot.mechanisms);
    const { robot } = describeRobot(mass, describeIntake(loadedRobot()?.joints), model?.bodies);
    const code = projectCode();
    startedCode = JSON.stringify(code);
    startSession({ game: simulatedGame().id, address, robot, meshes: model?.meshes ?? [], pose: startPose(), held: preloadKind(), code: hasStateMachines ? code : null });
}

function setNumber(key: "mass" | "x" | "y" | "heading") {
    return (value: number) => {
        changeSettings({ [key]: value } satisfies Partial<SimulationSettings>);
        refreshPreview();
    };
}

/* ---- The side panel ---- */
const hasMatch = () => (currentSession()?.report?.state.match.period ?? "practice") !== "practice";

function runCard() {
    const isRunning = currentSession() !== null;
    const { isEnabled, mode, alliance } = driverStation();
    const isInMatch = hasMatch();
    const start = keyed("start", button(isRunning ? "Stop" : "Start", isRunning ? "End the simulation" : "Simulate this project's robot", toggleSimulation));
    if (!isRunning) return [buttonRow(start)];
    const enable = keyed("enable", button(isEnabled ? "Disable" : "Enable", "Like the driver station", () => {
        setDriverStation({ isEnabled: !driverStation().isEnabled });
        renderSimulation();
    }));
    enable.setAttribute("aria-pressed", String(isEnabled));
    enable.disabled = isInMatch; // the clock of the match does it then
    const isOutdated = JSON.stringify(projectCode()) !== startedCode;
    return [
        buttonRow(start, enable),
        ...(isOutdated ? [keyed("outdated", hint("The project has changed since the start. Press Stop and Start to simulate it as it is now. Robot code has to be exported again."))] : []),
        keyed("match", buttonRow(...matchButtons())),
        ...(isInMatch ? [] : [keyed("mode", field("Mode", select(MODES, mode, (next) => setDriverStation({ mode: next as typeof mode }))))]),
        keyed("alliance", field("Alliance", select(ALLIANCES, alliance, (next) => {
            setDriverStation({ alliance: next as typeof alliance });
            placeRobot(startPose(), preloadKind());
        }))),
    ];
}

// What runs while no robot code is connected. Only a choice where there is more than one.
function codeFields() {
    const { hasStateMachines, machineIds } = simulationSettings();
    const machines = topMachines();
    const choice = keyed("without code", field("Without robot code", select(WITHOUT_CODE, hasStateMachines ? "machines" : "gamepad", (next) => {
        changeSettings({ hasStateMachines: next === "machines" });
        renderSimulation();
    })));
    if (!hasStateMachines || machines.length < 2) return [choice];
    const { topIds } = projectCode();
    const options = machines.map(({ id, name }): SelectOption => [id, name]);
    const machineOf = (mode: keyof typeof machineIds, label: string) => keyed(mode, field(label, select(options, topIds[mode] ?? "", (id) =>
        changeSettings({ machineIds: { ...simulationSettings().machineIds, [mode]: id } }))));
    return [choice, machineOf("autonomous", "In autonomous"), machineOf("teleop", "In teleop")];
}

// The Paths tab can have another field, because that one is for the robot code. Says so, and offers to change it.
function otherFieldHint() {
    const [drive] = drives();
    const { name, year } = simulatedGame();
    if (!drive || chosenSeason()?.year === year) return [];
    const inCode = shapeOf(drive.swerve.field).name;
    return [
        keyed("other field", hint(`The Paths tab and the exported code have ${inCode}. Robot code with that field sends the red alliance to wrong places here.`)),
        keyed("same field", buttonRow(button(`Use ${name} there too`, "Changes the field of the Paths tab, and that of the code when you export it again", () => chooseSeason(year)))),
    ];
}

function gameFields() {
    const { id, createReferee } = simulatedGame();
    const choice = keyed("game", field("Field", select(FIELDS, id, (gameId) => {
        changeSettings({ gameId });
        renderSimulation();
        refreshPreview();
    })));
    const only = keyed("only driving", hint("This field is only for driving so far. It has the walls and AprilTags, but no pieces, human players or points."));
    return [choice, ...(createReferee ? [] : [only]), ...otherFieldHint()];
}

function setupFields() {
    const { address, mass, x, y, heading: turned } = simulationSettings();
    const { kinds, field: { length, width } } = simulatedGame();
    const preloads: SelectOption[] = [["", "Nothing"], ...Object.entries(kinds).map(([kind, { label }]): SelectOption => [kind, `A ${label}`])];
    const hasPieces = preloads.length > 1;
    return [
        keyed("address", field("Robot code", textInput(address, (next) => changeSettings({ address: next })))),
        ...codeFields(),
        keyed("mass", field("Robot mass (kg)", numberInput(mass, { min: 5, max: 100 }, setNumber("mass")))),
        keyed("x", field("Start X (m)", numberInput(x, { min: 0, max: length }, setNumber("x")))),
        keyed("y", field("Start Y (m)", numberInput(y, { min: 0, max: width }, setNumber("y")))),
        ...(hasPieces && describeIntake() ? [keyed("preload", field("Starts with", select(preloads, preloadKind() ?? "", (preload) => changeSettings({ preload }))))] : []),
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
        heading(`Field simulation: ${year}, ${name}`), ...(isRunning ? [] : gameFields()), ...runCard(),
        keyed("camera", field("Show", select(CAMERAS, camera, (next) => {
            changeSettings({ camera: next as typeof camera });
            refreshPreview();
        }))),
        keyed("colliders", field("Show colliders", checkbox(hasColliders, (next) => {
            changeSettings({ hasColliders: next });
            showEdges(next);
        }))),
        ...(isRunning ? [] : [...setupFields(), heading("Intake"), ...intakeFields(renderSimulation)]),
        ...humanPlayerFields(),
        ...(sensors.length ? [heading("Sensors"), ...sensors.map(sensorField)] : []),
        ...(problems.length ? [heading("Not simulated"), ...problems.map((problem) => keyed(problem, hint(`${problem}.`)))] : []),
        heading("Driving"), keyed("keys", hint(keyHelp(driveKeys()))), keyList(renderSimulation), helpText(),
    ]);
    showReadings();
}

/* ---- The numbers under the view ---- */
const rounded = (value: number, digits = 1) => (Math.abs(value) < 0.5 / 10 ** digits ? 0 : value).toFixed(digits);

const nameOf = (id: string) => store.get(id)?.name ?? "Deleted";

// A roller turns on and on, so its speed says more than its angle.
function mechanismText({ id, angle, travel, speed, current }: SimulationReport["state"]["mechanisms"][number], isRoller: boolean) {
    const turned = isRoller ? `${rounded(speed / (2 * Math.PI))} turns/s` : `${rounded((angle * 180) / Math.PI, 0)}°`;
    return `${nameOf(id)} ${travel !== null ? `${rounded(travel, 2)} m` : turned}, ${rounded(current, 0)} A`;
}

// Robot code that answers rarely drives worse than on the real robot, so the pause is worth a look.
function linkText({ link, usualPause }: SimulationReport) {
    if (link === "waiting") return `${LINKS.waiting}, so ${simulationSettings().hasStateMachines ? "the editor runs the state machines" : "the gamepad drives the robot directly"}`;
    return LINKS[link] + (link === "connected" ? `, which answers every ${rounded(usualPause * 1000, 0)} ms` : "");
}

// The state of each state machine that the editor itself runs, since when, and why no trigger can end it yet.
function machineText([id, { stateId, seconds, awaited }]: [string, MachineState]) {
    const waiting = awaited.length ? `, waits for ${awaited.map(nameOf).join(" and ")}` : "";
    return `${nameOf(id)}: ${nameOf(stateId)} for ${rounded(seconds)} s${waiting}`;
}

function cameraText({ name, seen }: ShownCamera) {
    if (!seen) return `${name} is not in the robot code`;
    return `${name} sees ${seen.length ? `AprilTag ${seen.join(", ")}` : "no AprilTag"}`;
}

// How far the robot code is wrong about where the robot is.
function estimateText({ estimate, state: { pose } }: SimulationReport) {
    if (!estimate) return [];
    const distance = Math.hypot(estimate.x - pose.x, estimate.y - pose.y) * 100;
    return [`The robot code is ${rounded(distance, 0)} cm and ${rounded(Math.abs(wrapAngle(estimate.heading - pose.heading)))}° off about where the robot is`];
}

function readings() {
    const session = currentSession();
    if (!session) return ["Press Start to simulate the robot on the field."];
    if (!session.report) return ["Loading the field…"];
    const { report, robot } = session;
    const { pose, speed, battery, mechanisms, seen, touched, seconds } = report.state;
    const isRoller = (id: string) => robot.mechanisms.find((mechanism) => mechanism.id === id)?.type === "roller";
    const states = Object.entries(report.machines).map(machineText);
    // Always there, because another line would change the size of the 3D view.
    const held = seen ? `There is a ${simulatedGame().kinds[seen].label} between the rollers` : touched ? "The rollers touch a piece" : "The intake is empty";
    return [
        `${linkText(report)}. ${connectedGamepad() ? "Gamepad connected" : "No gamepad, so use the keyboard"}.`,
        `${rounded(seconds)} s, robot at X ${rounded(pose.x, 2)} m, Y ${rounded(pose.y, 2)} m, ${rounded(speed, 2)} m/s`,
        `Battery ${rounded(battery.voltage)} V, ${rounded(battery.current, 0)} A, lowest ${rounded(battery.lowest)} V`,
        ...(mechanisms.length ? [mechanisms.map((mechanism) => mechanismText(mechanism, isRoller(mechanism.id))).join(" · ")] : []),
        ...(simulationSettings().hasStateMachines ? [states.join(" · ") || "The state machines start when the robot is enabled"] : []),
        ...(robot.intake ? [held] : []),
        ...(report.cameras.length ? [report.cameras.map(cameraText).join(" · ")] : []),
        ...estimateText(report),
    ];
}

function showReadings() {
    const view = byId("simulationView");
    const list = view.querySelector<HTMLElement>(".simulation-readings");
    const state = currentSession()?.report?.state;
    const left = state && updateStations(byId("simulationSide"), state);
    const stock = left ? [`The human players have ${left}`] : [];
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

    let shown = "";
    onSession((failure) => {
        const now = `${currentSession() !== null} ${hasMatch()}`;
        if (now !== shown) {
            shown = now;
            renderSimulation();
        }
        if (failure) showBanner(`The field simulation ended. ${failure}`);
    });
    setInterval(() => { if (currentSession() && isActive()) showReadings(); }, READINGS);

    onRobotChange(renderSimulation);
    setupDriveKeys(isActive, renderSimulation, givePieceByKey);
}
