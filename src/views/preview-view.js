// Decides what the 3D preview shows, and moves the one 3D view to where it is needed:
// the inspector (selected state), the subsystem editor, or the 3D Preview tab.
import * as store from "../core/store.js";
import { allAssignments, openMachine, statesOf } from "../core/machines.js";
import { inRange } from "../core/registry.js";
import { attachParts } from "../preview/attachments.js";
import { jointOf, poseOf, statePoses } from "../preview/pose.js";
import { readStoredModel, writeStoredModel } from "../preview/model-storage.js";
import { readRobotFiles } from "../preview/robot-files.js";
import { CONFIG, NOTES, parseRobotFolder } from "../preview/robot-folder.js";
import { parseRobotModel } from "../preview/robot-model.js";
import { connectionCard, readChanges, writeChanges } from "./robot-parts.js";
import { selectedEntity } from "../graph/selection.js";
import { selectedHardware } from "./hardware-view.js";
import { clearError, showBanner } from "../ui/banner.js";
import { afterPress } from "../ui/press.js";
import { element, field, numberInput, select } from "../ui/controls.js";
import { keyed, on, redraw } from "../ui/redraw.js";

const byId = (id) => document.getElementById(id);
let canvas = null;
let scene = null;
let loading = null;
let failure = "";
let shown = []; // the joints on screen, for tests
let substateId = null; // chosen in the subsystem editor
let stateId = null; // chosen in the 3D tab
let highlighted = null; // the subsystem (its id) or the part (its name) whose settings are used in the 3D tab
let robot = null; // the loaded robot model, or null for the placeholder
let robotName = ""; // its file name, also when the stored model could not be read
let robotWork = Promise.resolve();
let restored = null;

export function previewPanel() {
    const panel = keyed("preview", element("div", "", "preview-panel"));
    panel.dataset.keep = ""; // refreshPreview() fills it
    panel.append(element("div", "", "preview-host"), element("ul", "", "preview-status"));
    return panel;
}

export const previewInfo = () => ({ joints: shown, values: scene?.values() ?? null, failure });
export const loadedRobot = () => robot; // for tests
export const previewCamera = () => scene?.camera ?? null; // for tests

// The substate the subsystem editor is showing: the chosen one, or the first with a position.
export function previewedSubstate({ substates = [] }) {
    return substates.find((s) => s.id === substateId)
        ?? substates.find((s) => s.templateId?.startsWith("talonfx.position")) ?? substates[0];
}

const refreshChosen = () => refreshPreview();

// Shows a substate when its box is used, and follows its setpoint while it is typed.
export function followSubstate(box, substate) {
    const choose = ({ currentTarget }) => {
        // Deleting a substate removes its box before the click gets here.
        if (substateId === substate.id || !currentTarget.isConnected) return;
        substateId = substate.id;
        for (const other of document.querySelectorAll(".substate-editor-row.previewed")) other.classList.remove("previewed");
        currentTarget.classList.add("previewed");
        afterPress(refreshChosen);
    };
    on(box, "click", choose);
    on(box, "focusin", choose);
    on(box, "input", (event) => {
        const param = event.target.closest("[data-param]")?.dataset.param;
        const value = Number(event.target.value);
        if (param === "setpoint" && event.target.value !== "" && inRange(value)) refreshPreview(value);
    });
}

function chosenState() {
    const states = statesOf(openMachine().id);
    return states.find((s) => s.id === stateId)
        ?? (stateId === "" ? undefined : states.find((s) => s.id === selectedEntity()?.entity.id) ?? states[0]);
}

function currentView(setpoint) {
    const subsystems = store.list("subsystem");
    const view = document.querySelector(".view-panel.active").dataset.viewPanel;
    if (!subsystems.length && !(robot && view === "preview3d")) return null;
    if (view === "fsm") {
        const state = selectedEntity()?.entity;
        if (state?.kind !== "state") return null;
        return { parent: byId("inspectorContent"), joints: statePoses(subsystems, allAssignments(state), robot) };
    }
    if (view === "hardware") {
        const subsystem = selectedHardware();
        if (subsystem.kind !== "subsystem") return null;
        const substate = previewedSubstate(subsystem);
        const joints = statePoses(subsystems, {}, robot);
        const focus = joints.find((joint) => joint.id === subsystem.id);
        focus.substate = substate?.name;
        if (focus.pose.type !== "unlinked") focus.pose = poseOf(subsystem, substate, setpoint, robot, "No substates yet");
        return { parent: byId("hwDetailPane"), joints, focus };
    }
    if (view === "preview3d") return { parent: byId("preview3dView"), joints: statePoses(subsystems, allAssignments(chosenState()), robot), zoom: true,
        highlighted: robot && highlighted };
    return null;
}

function loadScene() {
    canvas = element("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "3D preview of the subsystems");
    // Waiting for the stored model avoids showing the placeholder first.
    loading = Promise.all([import("../preview/scene.js"), restoreRobot()]).then(([{ createScene }]) => {
        scene = createScene(canvas);
    }).catch((error) => {
        console.warn("3D preview:", error);
        failure = "The 3D view could not start in this browser. WebGL may be turned off.";
    }).then(() => refreshPreview());
}

export function refreshPreview(setpoint) {
    const view = currentView(setpoint);
    const panel = view?.parent.querySelector(".preview-panel");
    if (!panel) {
        shown = [];
        canvas?.remove();
        return;
    }
    shown = view.joints;
    panel.querySelector(".preview-status").replaceChildren(...(view.focus ? [view.focus] : view.joints).map(({ name, substate, pose }) => {
        const item = element("li", `${name}: ${substate ? `${substate}, ` : ""}${pose.text}`);
        item.classList.toggle("is-uncertain", ["unknown", "unlinked"].includes(pose.type) || Boolean(pose.limited));
        return item;
    }));

    const host = panel.querySelector(".preview-host");
    if (!loading) loadScene();
    if (failure) return host.replaceChildren(element("p", failure, "inspector-hint"));
    if (canvas.parentElement !== host) host.replaceChildren(canvas);
    if (!scene) return;
    scene.resize();
    scene.show(view.joints, view.focus?.id ?? view.highlighted ?? null, Boolean(view.zoom), robot);
}

// Loading and removing run one at a time, so the last one wins, on screen and in storage.
function queueRobotWork(work) {
    robotWork = robotWork.then(work).catch((error) => {
        console.warn("Robot model:", error);
        showBanner(`Something went wrong with the robot model. ${error.message}`);
    });
    return robotWork;
}

// Checks everything, and throws a message that names the file with the problem. `model` is from readRobotFiles().
async function readRobot(model) {
    return model.files ? readFolder(model.files) : readPair(model);
}

async function readFolder(files) {
    const text = (name) => new TextDecoder().decode(files[name] ?? new ArrayBuffer(0));
    const folder = parseRobotFolder(text(CONFIG), text(NOTES));
    const joints = attachParts(folder.joints, readChanges(folder.name));
    const { loadRobotFolder } = await import("../preview/model-loader.js");
    return Object.assign(await loadRobotFolder(files, { ...folder, joints }), { name: folder.name, exported: folder.joints, unknownKeys: [] });
}

// Changes what parts of a robot folder sit on. See attachments.js for `changes`.
function changeParts(changes) {
    queueRobotWork(async () => {
        const { arrangeParts } = await import("../preview/model-loader.js");
        arrangeParts(robot, attachParts(robot.exported, changes));
        const isStored = writeChanges(robot.name, changes);
        showRobot();
        if (!isStored) showBanner("This browser could not store how the parts are connected. It will not be remembered.");
    });
}

async function readPair({ name, glb, json, jsonName = "robot-model.json" }) {
    const about = (file) => (error) => {
        throw new Error(`${file} could not be used. ${error.message}`);
    };
    const { joints, unknownKeys } = await Promise.resolve(json).then(parseRobotModel).catch(about(jsonName));
    const model = await import("../preview/model-loader.js").then(({ loadRobot }) => loadRobot(glb, joints)).catch(about(name));
    return Object.assign(model, { unknownKeys });
}

function showRobot() {
    afterPress(() => {
        renderPreviewTab();
        refreshPreview();
    });
}

async function setRobot(next, name) {
    const old = robot;
    robot = next;
    robotName = name;
    showRobot();
    if (old) (await import("../preview/model-loader.js")).disposeRobot(old);
}

// Brings back the stored model, once, when a preview or the 3D tab is first shown.
function restoreRobot() {
    restored ??= queueRobotWork(async () => {
        let stored;
        try {
            stored = await readStoredModel();
        } catch (error) {
            console.warn("Robot model storage:", error);
            return showBanner("This browser's storage could not be read. If a robot model was saved, it could not be loaded.");
        }
        if (!stored) return;
        try {
            await setRobot(await readRobot(stored), stored.name);
        } catch (error) {
            await setRobot(null, stored.name);
            showBanner(`The stored robot model could not be read. ${error.message}`);
        }
    });
    return restored;
}

function loadRobotFiles(files) {
    queueRobotWork(async () => {
        let model;
        let next;
        try {
            model = await readRobotFiles(files);
            next = await readRobot(model);
            model.name = next.name ?? model.name; // a robot folder has a name of its own
        } catch (error) {
            return showBanner(`The robot model was not loaded. ${error.message}`);
        }
        await setRobot(next, model.name);
        const { unknownKeys: unknown } = next;
        const named = unknown.slice(0, 3).join(", ") + (unknown.length > 3 ? ` and ${unknown.length - 3} more` : "");
        const note = unknown.length ? ` ${model.jsonName} has unknown keys, which were ignored: ${named}.` : "";
        if (await writeStoredModel(model)) return showBanner(`Loaded "${model.name}".${note}`, !note);
        // Otherwise the model it replaced would come back.
        const isCleared = await writeStoredModel(null);
        showBanner(`Loaded "${model.name}", but this browser could not store it. It will not be remembered.${
            isCleared ? "" : " A model stored earlier may come back after a reload."}${note}`);
    });
}

function removeRobot() {
    queueRobotWork(async () => {
        await setRobot(null, "");
        if (await writeStoredModel(null)) return clearError();
        showBanner("The robot model could not be removed from browser storage. It may come back.");
    });
}

export function setupRobotModel() {
    const fileInput = byId("robotModelFiles");
    byId("loadRobotBtn").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
        const files = [...fileInput.files];
        fileInput.value = ""; // so the same files can be chosen again
        if (files.length) loadRobotFiles(files);
    });
    byId("removeRobotBtn").addEventListener("click", removeRobot);
}

// Which part of the robot model the subsystem moves.
function partSelect({ id, visualization }, set) {
    const chosen = visualization?.jointName;
    const options = robot.joints.map(({ name, parent, isStage }) => {
        const owner = store.list("subsystem").find((other) => other.visualization?.jointName === name);
        const notes = [parent && `${isStage ? "slides out" : "moves"} with ${parent}`, owner && owner.id !== id && `used by ${owner.name}`].filter(Boolean);
        return [name, notes.length ? `${name} (${notes.join(", ")})` : name];
    });
    if (chosen && !options.some(([name]) => name === chosen)) options.push([chosen, `⚠ Missing: ${chosen}`]);
    return select([["", "Not linked"], ...options], chosen, (name) => set("jointName", name, ""));
}

// The axes of the 3D view. A robot faces right in it, and the placeholder has no front.
const PLACEHOLDER_AXES = { x: "X, sideways", y: "Y, up", z: "Z, toward you" };
const ROBOT_AXES = { x: "Front to back", y: "Up and down", z: "Side to side" };

// While a control in the card has the focus, its part is colored. `id` is a subsystem's, or the name of a part.
function followCard(card, id) {
    const highlight = (next) => {
        if (highlighted === next) return;
        highlighted = next;
        afterPress(refreshChosen);
    };
    on(card, "focusin", () => highlight(id));
    on(card, "focusout", ({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) highlight(null);
    });
}

// How one subsystem's joint moves in the preview. Only values that differ from the default are stored.
function setupCard(subsystem) {
    const joint = jointOf(subsystem, robot);
    const link = robot?.joints.find(({ name }) => name === subsystem.visualization?.jointName);
    const set = (key, value, fallback) => store.edit(subsystem.id, ({ visualization = {} }) => {
        const { [key]: old = fallback, ...others } = visualization;
        if (value === old) return {}; // not an undo step
        const next = value === fallback ? others : { ...others, [key]: value };
        return { visualization: Object.keys(next).length ? next : undefined };
    });
    const card = element("div", "", "subsystem glass no-active");
    card.append(element("h3", subsystem.name));
    followCard(card, subsystem.id);
    if (robot) card.append(keyed("part", field("Part", partSelect(subsystem, set))));
    if (robot && (!link || link.isStage)) return keyed(subsystem.id, card); // it moves nothing
    if (link && !link.motion) card.append(element("p", "The export has no joint here, so choose how it moves.", "inspector-hint"));
    const axisNames = link ? ROBOT_AXES : PLACEHOLDER_AXES;
    const autoAxis = jointOf({ ...subsystem, visualization: { motion: joint.motion } }).axis;
    // The robot model decides how a part with a joint moves.
    if (!link?.motion) card.append(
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
    const cards = robot.joints.map((joint) => {
        const card = connectionCard(joint, robot, changeParts);
        followCard(card, joint.name);
        return keyed(`part ${joint.name}`, card);
    });
    return [keyed("connections", element("h2", "What each part sits on", "hw-section-title")), ...cards];
}

export function renderPreviewTab() {
    const subsystems = store.list("subsystem");
    if (byId("preview3dView").classList.contains("active")) restoreRobot();
    byId("robotModelName").textContent = robot || !robotName ? robotName || "None, using the placeholder" : `⚠ ${robotName} could not be read`;
    byId("removeRobotBtn").hidden = !robotName;
    byId("previewEmpty").hidden = subsystems.length > 0;
    byId("previewJoints").hidden = !subsystems.length;
    const states = statesOf(openMachine().id).map((state) => [state.id, state.name]);
    redraw(byId("previewStatePicker"), "", () => [field("State", select([["", "None (at rest)"], ...states], chosenState()?.id ?? "", (id) => {
        stateId = id;
        refreshPreview();
    }))]);
    redraw(byId("previewSetup"), "", () => [...store.list("subsystem").map(setupCard), ...connections()]);
    const main = byId("previewMain");
    const panel = main.querySelector(".preview-panel");
    if (!subsystems.length && !robot) panel?.remove();
    else if (!panel) main.append(previewPanel());
}
