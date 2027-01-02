// Decides what the 3D preview shows, and moves the one 3D view to where it is needed:
// the inspector (selected state), the Substates tab, the Subsystems tab, the 3D Preview tab, or the Simulation tab.
import * as store from "../core/store.ts";
import { allAssignments, isBelow, openMachine, statesOf, usersOf } from "../core/machines.ts";
import { inRange } from "../core/registry.ts";
import { robotSize } from "../core/robot-paths.ts";
import { readSetting, writeSetting } from "../core/storage.ts";
import { isSwerve } from "../core/swerve.ts";
import type { ModelId } from "../core/saved-projects.ts";
import type { AxisName, State, Subsystem, Substate, Visualization } from "../core/types.ts";
import { attachParts, leadOf } from "../preview/attachments.ts";
import type { ShownField } from "../preview/field.ts";
import { fieldPlaceOf, type FieldPlace } from "../preview/field-place.ts";
import type { ShownWorld } from "../preview/live-world.ts";
import type { Carried, Driver } from "../preview/physical-robot.ts";
import { jointOf, poseOf, simulatedValue, statePoses } from "../preview/pose.ts";
import { changeModel, cleanUpModels, idOf, modelId, onModelChange, openedProject, readModel } from "../preview/project-model.ts";
import { readRobotFiles, type FilesByName, type PairFiles, type RobotFiles } from "../preview/robot-files.ts";
import { CONFIG, NOTES, parseRobotFolder } from "../preview/robot-folder.ts";
import { MATES } from "../preview/mates.ts";
import type { FolderRobot } from "../preview/model-loader.ts";
import { parseRobotModel } from "../preview/robot-model.ts";
import type { PickedRoller, PreviewScene } from "../preview/scene.ts";
import type { PartChanges, Robot, RobotJoint, ShownJoint } from "../preview/types.ts";
import { carryParts, currentSession, driverStation, onSession } from "../simulation/session.ts";
import type { MechanismDescription } from "../simulation/robot-description.ts";
import { mechanismState } from "../simulation/mechanism.ts";
import { connectionCard, readChanges, writeChanges } from "./robot-parts.ts";
import { selectedEntity } from "../graph/selection.ts";
import { chosenFieldFor3d } from "./field-choice.ts";
import { simulatedGame, simulationCamera, startPose } from "./field-simulation-settings.ts";
import { describeIntake } from "./intake-choice.ts";
import { goToPart } from "./go-to.ts";
import { selectedSubsystem } from "./selected-subsystem.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { afterPress } from "../ui/press.ts";
import { byId } from "../ui/by-id.ts";
import { element, field, numberInput, select, type SelectOption } from "../ui/controls.ts";
import { keyed, on, redraw } from "../ui/redraw.ts";

interface PairRobot extends Robot {
    readonly unknownKeys: readonly string[]; // in its robot-model.json
    readonly name?: undefined;
    readonly exported?: undefined;
    readonly gaps?: undefined;
}
type ConnectableRobot = FolderRobot & {
    readonly unknownKeys: readonly string[];
    readonly name: string;
    readonly exported: readonly RobotJoint[]; // the joints without the user's changes
    readonly gaps: readonly string[]; // what the preview cannot show
};
type LoadedRobot = PairRobot | ConnectableRobot;

let canvas: HTMLCanvasElement; // exists once `loading` is set
let scene: PreviewScene | null = null;
let loading: Promise<void> | null = null;
let failure = "";
let shown: readonly ShownJoint[] = []; // the joints on screen, for tests
const substateIds = new Map<string, string>(); // where each subsystem is while one of them is edited: subsystem ID to substate ID
let stateId: string | null = null; // chosen in the 3D tab
let rowId: string | null = null; // the state whose row was last used in the Substates tab
let highlighted: string | null = null; // the subsystem (its id) or the part (its name) whose settings are used in the 3D tab
const UNKNOWN_ROBOT = "The robot of this project";
let robot: LoadedRobot | null = null; // the loaded robot model, or null for the placeholder
let robotName = ""; // its file name, also when the stored model could not be read
let robotWork = Promise.resolve();
// The project's model that was last shown, also if it could not be read. Null until a preview needs one.
let shownModel: { readonly id: ModelId; readonly files: RobotFiles | null } | null = null;

// What the 3D tab looks at. The first is the default.
const CAMERAS = [["field", "Whole field"], ["robot", "Robot on the field"], ["none", "Robot only"]] as const;
type Camera = typeof CAMERAS[number][0];
const CAMERA = "monophonic_preview_camera"; // kept in this browser, not in the project
let camera: Camera = CAMERAS.find(([name]) => name === readSetting(CAMERA))?.[0] ?? "field";

// In a small or narrow view, the whole field would be too small.
const smallCamera = () => (camera === "none" ? "none" : "robot");

// A swerve drive moves the whole robot, not a part of it, so it has a place on the field instead.
const movingSubsystems = () => store.list("subsystem").filter((subsystem) => !isSwerve(subsystem));

// The drive that the open state machine runs, or one below it. Without one, the preview shows no field.
function driveOfMachine() {
    const { id: openId } = openMachine();
    const isRun = ({ id }: Subsystem) => usersOf(id).some((machine) => machine.id === openId || isBelow(machine.id, openId));
    return store.list("subsystem").filter(isSwerve).find(isRun);
}

export const hasStatePreview = () => movingSubsystems().length > 0 || driveOfMachine() !== undefined;

export function previewPanel() {
    const panel = keyed("preview", element("div", "", "preview-panel"));
    panel.dataset.keep = ""; // refreshPreview() fills it
    panel.append(element("div", "", "preview-host"), element("ul", "", "preview-status"));
    return panel;
}

export const previewInfo = () => ({ joints: shown, values: scene?.values() ?? null, failure, field: scene?.fieldPose() ?? null });
export const loadedRobot = () => robot;
const robotListeners: (() => void)[] = [];
export const onRobotChange = (listener: () => void) => robotListeners.push(listener);
export const previewCamera = () => scene?.camera ?? null; // for tests

// The substate that a subsystem has in the subsystem editor's preview: chosen for it there, or last used while it was edited.
export const chosenSubstate = ({ id, substates = [] }: Subsystem) => substates.find((s) => s.id === substateIds.get(id));

// Puts another subsystem in this substate, or at rest without one.
export function chooseSubstate(subsystemId: string, substateId: string) {
    if (substateId) substateIds.set(subsystemId, substateId);
    else substateIds.delete(subsystemId);
    afterPress(refreshChosen);
}

// The substate shown for the subsystem that is edited: the chosen one, or the first with a position.
export function previewedSubstate(subsystem: Subsystem): Substate | undefined {
    const { substates = [] } = subsystem;
    return chosenSubstate(subsystem)
        ?? (isSwerve(subsystem) ? substates.find((s) => fieldPlaceOf(s).isKnown) : undefined)
        ?? substates.find((s) => s.templateId?.startsWith("talonfx.position")) ?? substates[0];
}

const refreshChosen = () => refreshPreview();

// Calls `choose` when a row is used, and marks it as the one that is shown.
function showWhenUsed(row: HTMLElement, choose: () => void) {
    const use = ({ currentTarget }: { currentTarget: HTMLElement }) => {
        // A button that deletes its row removes it before the click gets here.
        if (!currentTarget.isConnected) return;
        choose(); // also if it is shown already, so that it stays when another one would be shown by default
        if (currentTarget.classList.contains("previewed")) return;
        for (const other of currentTarget.parentElement!.children) other.classList.toggle("previewed", other === currentTarget);
        afterPress(refreshChosen);
    };
    on(row, "click", use);
    on(row, "focusin", use);
}

// Shows a state when its row in the Substates tab is used.
export const followState = (row: HTMLElement, { id }: State) => showWhenUsed(row, () => { rowId = id; });

// Shows a substate when its box is used, and follows its setpoint while it is typed.
export function followSubstate(box: HTMLElement, subsystemId: string, substate: Substate) {
    showWhenUsed(box, () => { substateIds.set(subsystemId, substate.id); });
    on(box, "input", (event) => {
        const input = event.target as HTMLInputElement;
        const param = input.closest<HTMLElement>("[data-param]")?.dataset.param;
        const value = Number(input.value);
        if (param === "setpoint" && input.value !== "" && inRange(value)) refreshPreview(value);
    });
}

// The state with this ID, or else the one selected on the board, or the first.
function stateToShow(id: string | null) {
    const states = statesOf(openMachine().id);
    const find = (wanted: string | null | undefined) => states.find((state) => state.id === wanted);
    return find(id) ?? find(selectedEntity()?.entity.id) ?? states[0];
}
const chosenState = () => (stateId === "" ? undefined : stateToShow(stateId));
export const previewedState = () => stateToShow(rowId);

interface View {
    readonly parent: HTMLElement; // has the panel for the preview
    readonly title?: string;
    readonly joints: readonly ShownJoint[];
    readonly focus?: ShownJoint;
    readonly others?: readonly ShownJoint[]; // those that were put in a substate beside `focus`
    readonly zoom?: boolean;
    readonly highlighted?: string | null;
    readonly drive?: ShownDrive | null;
    readonly camera?: Camera; // only matters with a drive
    readonly world?: ShownWorld; // only in the Simulation tab
}
interface ShownDrive {
    readonly id: string;
    readonly name: string;
    readonly substate: string | undefined;
    readonly place: FieldPlace;
}

function shownDrive({ id, name }: Subsystem, substate: Substate | undefined, missing?: string): ShownDrive {
    return { id, name, substate: substate?.name, place: fieldPlaceOf(substate, missing) };
}

// How the robot stands in a state, and where on the field.
function stateView(state: State | undefined) {
    const assignments = allAssignments(state);
    const drive = driveOfMachine();
    const substateId = drive && assignments[drive.id];
    return {
        joints: statePoses(movingSubsystems(), assignments, robot),
        drive: drive && shownDrive(drive, drive.substates?.find(({ id }) => id === substateId), substateId ? "Deleted substate" : undefined),
    };
}

function fieldOf({ drive, camera: looksAt = "field" }: View): ShownField | null {
    if (!drive || looksAt === "none") return null;
    return { ...chosenFieldFor3d(), camera: looksAt, place: drive.place, size: robotSize() };
}

function currentView(setpoint?: number): View | null {
    const subsystems = movingSubsystems();
    const view = document.querySelector<HTMLElement>(".view-panel.active")!.dataset.viewPanel;
    if (view === "fsm") {
        const state = selectedEntity()?.entity;
        if (state?.kind !== "state" || !hasStatePreview()) return null;
        return { parent: byId("inspectorContent"), ...stateView(state), camera: smallCamera() };
    }
    if (view === "assign") {
        if (!hasStatePreview()) return null;
        const state = previewedState();
        return { parent: byId("assignPreview"), title: `Preview of ${state.name}`, zoom: true, ...stateView(state), camera: smallCamera() };
    }
    if (view === "subsystems") {
        const subsystem = selectedSubsystem();
        if (!subsystem) return null;
        const substate = previewedSubstate(subsystem);
        if (isSwerve(subsystem)) {
            return { parent: byId("subsystemPane"), joints: statePoses(subsystems, {}, robot), drive: shownDrive(subsystem, substate, "No substates yet"), others: [] };
        }
        const chosen = subsystems.flatMap((other) => {
            const choice = other === subsystem ? undefined : chosenSubstate(other);
            return choice ? [[other.id, choice.id] as const] : [];
        });
        const assignments = Object.fromEntries(chosen);
        const joints = statePoses(subsystems, assignments, robot);
        const focus = joints.find((joint) => joint.id === subsystem.id)!;
        focus.substate = substate?.name;
        if (focus.pose.type !== "unlinked") focus.pose = poseOf(subsystem, substate, setpoint, robot, "No substates yet");
        return { parent: byId("subsystemPane"), joints, focus, others: joints.filter(({ id }) => assignments[id]) };
    }
    if (view === "preview3d") {
        if (!hasStatePreview() && !robot) return null;
        // A part that is being set up would be too small on the field.
        return { parent: byId("preview3dView"), ...stateView(chosenState()), zoom: true, highlighted: robot && highlighted, camera: highlighted ? "none" : camera };
    }
    if (view === "simulation") {
        const camera = onPick ? "close" : simulationCamera();
        const world: ShownWorld = { game: simulatedGame(), camera, alliance: driverStation().alliance, size: robotSize(), start: startPose() };
        return { parent: byId("simulationView"), joints: statePoses(subsystems, {}, robot), others: [], zoom: true, world };
    }
    return null;
}

/* ---- The field simulation ---- */
// Where mechanisms of the simulation put their joints, by the subsystem's ID.
const placesOf = (mechanisms: readonly { readonly id: string; readonly angle: number; readonly travel: number | null }[]) =>
    new Map(mechanisms.flatMap(({ id, angle, travel }) => {
        const subsystem = store.getAs("subsystem", id);
        return subsystem ? [[id, simulatedValue(subsystem, { angle, travel }, robot)] as const] : [];
    }));

let carried: readonly Carried[] = []; // the parts of the running simulation that only the 3D view can move

// The parts and meshes of the robot model for the physics engine. Null without a model.
export async function physicalRobot(mechanisms: readonly MechanismDescription[]) {
    await loading;
    await robotWork;
    const drivers = mechanisms.flatMap(({ id, name, type, range }): Driver[] => {
        const part = type === "roller" ? undefined : store.getAs("subsystem", id)?.visualization?.jointName;
        return part ? [{ name, part, range }] : [];
    });
    const model = scene?.physicalRobot(robotSize(), drivers, (positions) => placesOf(mechanisms.flatMap(({ id, name, type, radius }) =>
        (name in positions ? [mechanismState({ type, radius }, positions[name], 0, 0)].map((state) => ({ id, ...state })) : [])))) ?? null;
    carried = model?.carried ?? [];
    return model;
}

// Draws where the field simulation has moved everything, and tells it where that puts the parts that it cannot move itself.
function showSimulation() {
    const session = currentSession();
    if (!scene) return;
    const isShown = byId("simulationView").classList.contains("active");
    if (!session?.report) {
        if (!isShown) return;
        scene.forgetWorld();
        return refreshPreview();
    }
    const { state, edges, cameras } = session.report;
    const positions = placesOf(state.mechanisms);
    if (carried.length) carryParts(scene.motionsOf(carried, positions)); // also while another tab is shown
    if (isShown) scene.showWorld({ state, positions, edges, cameras });
}
onSession(showSimulation);

/* ---- Clicking a roller of the robot ---- */
type PickHandler = (rollers: readonly PickedRoller[] | null) => void; // empty if nothing round was clicked, and null if the user gave up
let onPick: PickHandler | null = null;
const STILL = 5; // pixels that the mouse may move in a click. More turns the view

export const isPicking = () => onPick !== null;

// The next click on the robot chooses a roller.
export function pickRoller(handler: PickHandler) {
    onPick = handler;
    canvas.classList.add("picking");
    refreshPreview();
}

function finishPicking(rollers: readonly PickedRoller[] | null) {
    const handler = onPick;
    onPick = null;
    canvas.classList.remove("picking");
    if (handler) refreshPreview(); // looks from where it did before
    handler?.(rollers);
}

export const stopPicking = () => finishPicking(null);

function setupPicking() {
    let start = { x: 0, y: 0 };
    canvas.addEventListener("pointerdown", ({ clientX: x, clientY: y }) => { start = { x, y }; });
    canvas.addEventListener("click", ({ clientX: x, clientY: y }) => {
        if (!onPick || Math.hypot(x - start.x, y - start.y) > STILL) return;
        const rollers = scene!.pickRollers(x, y);
        if (rollers) finishPicking(rollers);
    });
    window.addEventListener("keydown", ({ key }) => { if (key === "Escape") stopPicking(); });
}

function loadScene() {
    canvas = element("canvas");
    setupPicking();
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "3D preview of the robot");
    canvas.title = "Drag to turn the view. Drag with the right button, or with Shift, to move it. Double-click to put it back.";
    // Waiting for the stored model avoids showing the placeholder first.
    loading = Promise.all([import("../preview/scene.ts"), restoreRobot()]).then(([{ createScene }]) => {
        scene = createScene(canvas, showBanner);
    }).catch((error) => {
        console.warn("3D preview:", error);
        failure = "The 3D view could not start in this browser. WebGL may be turned off.";
    }).then(() => refreshPreview());
}

function loadingMessage() {
    const message = element("div", "", "loading-message");
    message.append(element("span", "", "loading-bar"), element("span", "Loading the 3D view…"));
    return message;
}

// One line under the view: where a subsystem is. If it has no part of the robot model, the line links to where that is set.
function statusLine({ id, name, substate, pose }: ShownJoint) {
    const text = `${name}: ${substate ? `${substate}, ` : ""}${pose.text}`;
    const isUnlinked = pose.type === "unlinked";
    const line = keyed(`status ${id}`, element("li", isUnlinked ? "" : text));
    line.classList.toggle("is-uncertain", isUnlinked || pose.type === "unknown" || Boolean(pose.limited));
    if (!isUnlinked) return line;
    const link = element("a", text);
    link.href = "#3d-preview";
    link.title = "Choose its part in the 3D Preview tab";
    on(link, "click", (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return; // opens another browser tab or window
        event.preventDefault();
        goToPart(id);
    });
    line.append(link);
    return line;
}

// Where the robot is on the field.
function driveLine({ id, name, substate, place }: ShownDrive) {
    const line = keyed(`drive ${id}`, element("li", `${name}: ${substate ? `${substate}, ` : ""}${place.text}`));
    line.classList.toggle("is-uncertain", !place.isKnown);
    return line;
}

// The subsystems that the lines under the view are about.
function namedJoints({ joints, focus, others }: View) {
    if (focus) return [focus, ...others ?? []];
    return others ?? joints;
}

export function refreshPreview(setpoint?: number) {
    if (onPick && !byId("simulationView").classList.contains("active")) stopPicking(); // another tab was opened
    const view = currentView(setpoint);
    const panel = view?.parent.querySelector(".preview-panel");
    if (!view || !panel) {
        shown = [];
        canvas?.remove();
        return;
    }
    shown = view.joints;
    if (view.title) view.parent.querySelector(".preview-title")!.textContent = view.title;
    redraw(panel.querySelector<HTMLElement>(".preview-status")!, "", () =>
        [...(view.drive ? [driveLine(view.drive)] : []), ...namedJoints(view).map(statusLine)]);

    const host = panel.querySelector(".preview-host")!;
    if (!loading) loadScene();
    if (failure) return host.replaceChildren(element("p", failure, "inspector-hint"));
    if (!scene) return host.replaceChildren(loadingMessage());
    if (canvas.parentElement !== host) host.replaceChildren(canvas);
    scene.resize();
    scene.show({
        list: view.joints, focusId: view.focus?.id ?? view.highlighted ?? null, zoom: Boolean(view.zoom), robot,
        isWide: Boolean(view.others?.length), field: fieldOf(view), world: view.world ?? null, intake: view.world ? describeIntake(robot?.joints) : null,
    });
}

// Loading and removing run one at a time, so the last one wins, on screen and in storage.
function queueRobotWork(work: () => Promise<void>) {
    robotWork = robotWork.then(work).catch((error) => {
        console.warn("Robot model:", error);
        showBanner(`Something went wrong with the robot model. ${error.message}`);
    });
    return robotWork;
}

// Checks everything, and throws a message that names the file with the problem. `model` is from readRobotFiles().
async function readRobot(model: RobotFiles): Promise<LoadedRobot> {
    return model.files ? readFolder(model.files) : readPair(model);
}

async function readFolder(files: FilesByName): Promise<ConnectableRobot> {
    const text = (name: string) => new TextDecoder().decode(files[name] ?? new ArrayBuffer(0));
    const folder = parseRobotFolder(text(CONFIG), text(NOTES), text(MATES));
    const joints = attachParts(folder.joints, readChanges(folder.name));
    const { loadRobotFolder } = await import("../preview/model-loader.ts");
    const { name, gaps, joints: exported } = folder;
    return Object.assign(await loadRobotFolder(files, { ...folder, joints }), { name, exported, gaps, unknownKeys: [] });
}

async function arrange(connected: ConnectableRobot, changes: PartChanges) {
    const { arrangeParts } = await import("../preview/model-loader.ts");
    arrangeParts(connected, attachParts(connected.exported, changes));
    showRobot();
}

// Call this after the stored changes to the parts were replaced.
export function rearrangeParts() {
    queueRobotWork(async () => { if (robot?.exported) await arrange(robot, readChanges(robot.name)); });
}

// Changes what parts of a robot folder sit on. See attachments.ts for `changes`.
function changeParts(changes: PartChanges) {
    queueRobotWork(async () => {
        const connected = robot as ConnectableRobot;
        await arrange(connected, changes);
        const isStored = writeChanges(connected.name, changes);
        if (!isStored) showBanner("This browser could not store how the parts are connected. It will not be remembered.");
    });
}

async function readPair({ name, glb, json, jsonName = "robot-model.json" }: PairFiles): Promise<PairRobot> {
    const about = (file: string) => (error: Error): never => {
        throw new Error(`${file} could not be used. ${error.message}`);
    };
    const { joints, unknownKeys } = await Promise.resolve(json).then(parseRobotModel).catch(about(jsonName));
    const model = await import("../preview/model-loader.ts").then(({ loadRobot }) => loadRobot(glb, joints)).catch(about(name));
    return Object.assign(model, { unknownKeys });
}

function showRobot() {
    afterPress(() => {
        renderPreviewTab();
        refreshPreview();
        for (const listener of robotListeners) listener();
    });
}

async function setRobot(next: LoadedRobot | null, name: string) {
    const old = robot;
    robot = next;
    robotName = name;
    showRobot();
    if (old) (await import("../preview/model-loader.ts")).disposeRobot(old);
}

// Shows the model of the open project. Called when a preview or the 3D tab is shown, and does nothing if it is there already.
function restoreRobot() {
    const isShown = () => shownModel !== null && shownModel.id === modelId();
    return isShown() ? robotWork : queueRobotWork(async () => {
        if (isShown()) return;
        const id = modelId();
        const shownFiles = shownModel?.files;
        shownModel = { id, files: null };
        const giveUp = async (name: string, problem: string) => {
            await setRobot(null, name);
            showBanner(problem);
        };
        let stored;
        try {
            stored = await readModel();
        } catch (error) {
            console.warn("Robot model storage:", error);
            return giveUp(id ? UNKNOWN_ROBOT : "", "This browser's storage could not be read. If a robot model was saved, it could not be loaded.");
        }
        if (id !== modelId()) return; // another project was opened, and its model comes next
        shownModel = { id, files: stored };
        if (stored && stored === shownFiles) return; // only its ID is new, because an older project was saved
        if (!stored) {
            return id ? giveUp(UNKNOWN_ROBOT, "The robot model of this project is not in this browser. Load it again.") : setRobot(null, "");
        }
        try {
            await setRobot(await readRobot(stored), stored.name);
        } catch (error) {
            await giveUp(stored.name, `The stored robot model could not be read. ${(error as Error).message}`);
        }
    });
}

// If no preview was needed so far, the model of the next project can wait too.
onModelChange(() => { if (shownModel) restoreRobot(); });

function loadRobotFiles(files: readonly File[]) {
    const project = openedProject();
    queueRobotWork(async () => {
        let model: RobotFiles;
        let next: LoadedRobot;
        try {
            model = await readRobotFiles(files);
            next = await readRobot(model);
            model.name = next.name ?? model.name; // a robot folder has a name of its own
        } catch (error) {
            return showBanner(`The robot model was not loaded. ${(error as Error).message}`);
        }
        const id = await idOf(model);
        if (project !== openedProject()) return (await import("../preview/model-loader.ts")).disposeRobot(next);
        shownModel = { id, files: model };
        changeModel(id, model);
        await setRobot(next, model.name);
        const { unknownKeys: unknown } = next;
        const named = unknown.slice(0, 3).join(", ") + (unknown.length > 3 ? ` and ${unknown.length - 3} more` : "");
        const note = unknown.length ? ` ${model.jsonName} has unknown keys, which were ignored: ${named}.` : "";
        showBanner(`Loaded "${model.name}". Save the project to keep it.${note}`, !note);
    });
}

function removeRobot() {
    const project = openedProject();
    queueRobotWork(async () => {
        if (project !== openedProject()) return;
        const isShared = modelId() === undefined;
        shownModel = { id: null, files: null };
        changeModel(null, null);
        await setRobot(null, "");
        if (isShared) cleanUpModels({ alsoShared: true });
        clearError();
    });
}

export function setupRobotModel() {
    const fileInput = byId<HTMLInputElement>("robotModelFiles");
    byId("loadRobotBtn").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
        const files = [...fileInput.files!];
        fileInput.value = ""; // so the same files can be chosen again
        if (files.length) loadRobotFiles(files);
    });
    byId("removeRobotBtn").addEventListener("click", removeRobot);
}

// Which part of the robot model the subsystem moves.
function partSelect({ id, visualization }: Subsystem, joints: readonly RobotJoint[], save: (name: string) => void) {
    const chosen = visualization?.jointName;
    const options = joints.map(({ name, parent, isStage, follows }): SelectOption => {
        const owner = store.list("subsystem").find((other) => other.visualization?.jointName === name);
        const movement = follows ? `slides together with ${follows.name}` : parent && `${isStage ? "slides out" : "moves"} with ${parent}`;
        const notes = [movement, owner && owner.id !== id && `used by ${owner.name}`].filter(Boolean);
        return [name, notes.length ? `${name} (${notes.join(", ")})` : name];
    });
    if (chosen && !options.some(([name]) => name === chosen)) options.push([chosen, `⚠ Missing: ${chosen}`]);
    return select([["", "Not linked"], ...options], chosen, save);
}

// The axes of the 3D view. A robot faces right in it, and the placeholder has no front.
const PLACEHOLDER_AXES: Readonly<Record<AxisName, string>> = { x: "X, sideways", y: "Y, up", z: "Z, toward you" };
const ROBOT_AXES: Readonly<Record<AxisName, string>> = { x: "Front to back", y: "Up and down", z: "Side to side" };

// While a control in the card has the focus, its part is colored. `id` is a subsystem's, or the name of a part.
function followCard(card: HTMLElement, id: string) {
    const highlight = (next: string | null) => {
        if (highlighted === next) return;
        highlighted = next;
        afterPress(refreshChosen);
    };
    on(card, "focusin", () => highlight(id));
    on(card, "focusout", ({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget as Node | null)) highlight(null);
    });
}

// How one subsystem's joint moves in the preview. Only values that differ from the default are stored.
function setupCard(subsystem: Subsystem) {
    const joint = jointOf(subsystem, robot);
    const link = robot?.joints.find(({ name }) => name === subsystem.visualization?.jointName);
    const set = (key: keyof Visualization, value: string | number, fallback: string | number) =>
        store.edit(subsystem.id, ({ visualization = {} }: Subsystem) => {
            const { [key]: old = fallback, ...others } = visualization;
            if (value === old) return {}; // not an undo step
            const next = value === fallback ? others : { ...others, [key]: value };
            return { visualization: Object.keys(next).length ? next : undefined };
        });
    const card = element("div", "", "subsystem glass no-active");
    card.append(element("h3", subsystem.name));
    followCard(card, subsystem.id);
    if (robot) card.append(keyed("part", field("Part", partSelect(subsystem, robot.joints, (name) => set("jointName", name, "")))));
    const lead = link && leadOf(robot!.joints, link);
    if (robot && (!link || (!lead && (link.isStage || link.follows)))) return keyed(subsystem.id, card); // it moves nothing
    if (lead) card.append(element("p", `${lead.leader.name} moves too. The setpoint is how far ${link.name} gets in total.`, "inspector-hint"));
    else if (link && !link.motion) card.append(element("p", "The export has no joint here, so choose how it moves.", "inspector-hint"));
    const axisNames = link ? ROBOT_AXES : PLACEHOLDER_AXES;
    const autoAxis = jointOf({ ...subsystem, visualization: { motion: joint.motion } }).axis as AxisName; // no vector without a model
    // The robot model decides how a part with a joint moves.
    if (!link?.motion && !lead) card.append(
        keyed("motion", field("Motion", select([["", `Auto (${joint.natural})`], ["linear", "Linear"], ["rotational", "Rotational"]],
            subsystem.visualization?.motion ?? "", (motion) => set("motion", motion, "")))),
        keyed("axis", field("Axis", select([["", `Auto (${link ? axisNames[autoAxis].toLowerCase() : autoAxis})`], ...Object.entries(axisNames)],
            subsystem.visualization?.axis ?? "", (axis) => set("axis", axis, "")))),
    );
    card.append(
        field(joint.unit === joint.jointUnit ? "Scale" : `Scale (${joint.jointUnit} per ${joint.unit})`,
            numberInput(joint.scale, {}, (scale) => set("scale", scale, 1))),
        field(`Offset (${joint.jointUnit})`, numberInput(joint.offset, {}, (offset) => set("offset", offset, 0))),
    );
    return keyed(subsystem.id, card);
}

// Only the parts of a robot folder can be connected in another way.
function connections() {
    if (!robot?.exported?.length) return [];
    const connected = robot;
    const cards = robot.joints.map((joint) => {
        const card = connectionCard(joint, connected, changeParts);
        followCard(card, joint.name);
        return keyed(`part ${joint.name}`, card);
    });
    const gaps = connected.gaps.map((gap) => keyed(`gap ${gap}`, element("p", gap, "inspector-hint")));
    return [keyed("connections", element("h2", "What each part sits on", "hw-section-title")), ...gaps, ...cards];
}

function cameraSelect() {
    return keyed("camera", field("Show", select(CAMERAS, camera, (name) => {
        camera = name as Camera;
        writeSetting(CAMERA, name);
        refreshPreview();
    })));
}

export function renderPreviewTab() {
    const subsystems = movingSubsystems();
    const isShowing = hasStatePreview();
    if (byId("preview3dView").classList.contains("active")) restoreRobot();
    byId("robotModelName").textContent = robot || !robotName ? robotName || "None, using the placeholder" : `⚠ ${robotName} could not be read`;
    byId("removeRobotBtn").hidden = !robotName;
    byId("previewEmpty").hidden = isShowing;
    byId("previewJoints").hidden = !isShowing;
    const states = statesOf(openMachine().id).map((state) => [state.id, state.name] as const);
    redraw(byId("previewStatePicker"), "", () => [field("State", select([["", "None (at rest)"], ...states], chosenState()?.id ?? "", (id) => {
        stateId = id;
        refreshPreview();
    })), ...(driveOfMachine() ? [cameraSelect()] : [])]);
    redraw(byId("previewSetup"), "", () => [...subsystems.map(setupCard), ...connections()]);
    const main = byId("previewMain");
    const panel = main.querySelector(".preview-panel");
    if (!isShowing && !robot) panel?.remove();
    else if (!panel) main.append(previewPanel());
}
