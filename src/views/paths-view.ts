// The Paths tab: the paths of PathPlanner and the points of the swerve drive, drawn on the field.
import { SUBSTATE_TEMPLATES } from "../core/registry.ts";
import {
    angleTo, appendWaypoint, directionOf, distance, endAt, insertWaypoint, moveControl, moveWaypoint, placeOnPath, removeWaypoint,
    setControlLength, setDirection, setEnd, setLocked, setRotationTargets, wrapAngle,
    type Control, type End, type FieldPath, type Place, type RotationTarget,
} from "../core/path-file.ts";
import {
    FOLLOW_PATH, GO_TO_POINT, WHY_PATHS_WAIT, addPathSubstate, addPointSubstates, deletePathWithSubstates, drives, drivesWith, pointName,
} from "../core/path-substates.ts";
import { addPath, arePathsOpen, editPath, pathNamed, pathNames, problemOf, robotSize, unsavedPaths } from "../core/robot-paths.ts";
import { NO_OFFSET, offsetParams, offsetPoints, type PointOffset } from "../core/point-offset.ts";
import { paramsOf, type SeasonField } from "../core/season-fields.ts";
import * as store from "../core/store.ts";
import type { FromTemplate, Params, Substate } from "../core/types.ts";
import { clearError, showBanner } from "../ui/banner.ts";
import { byId } from "../ui/by-id.ts";
import { addOnEnter, button, buttonRow, checkbox, element, emptyField, field, ignoreHeldKeys, named, numberInput, select } from "../ui/controls.ts";
import { keyed, redraw } from "../ui/redraw.ts";
import { showView } from "../ui/shell.ts";
import { makeSelectable } from "./entity-lists.ts";
import { chosenSeason, setupFieldChoice, showChosenField } from "./field-choice.ts";
import { drawField, frontOf, setupField, type FieldHandle, type FieldRobot, type FieldScene } from "./field-view.ts";
import { goToSubsystem } from "./go-to.ts";
import { paramFields } from "./param-fields.ts";
import { refreshPreview } from "./preview-view.ts";

type PointSubstate = Substate & FromTemplate;
interface PointRef {
    readonly driveId: string;
    readonly substateId: string;
}
type Chosen = { readonly path: string } | { readonly point: PointRef };

/* ---- What is shown. Not part of the project ---- */
let chosen: Chosen | null = null;
let selectedWaypoint = 0;
let ticked: ReadonlySet<string> = new Set(); // the IDs of the substates of the points to offset together
let offset = NO_OFFSET; // what is entered for them
let selectedDefault = ""; // the name of the default point that can be added next
// What is being dragged, until it is dropped. So a drag is one step for undo, and Escape only has to forget it.
let draggedPath: FieldPath | null = null;
let draggedPoint: Params | null = null;

const pointOf = ({ driveId, substateId }: PointRef) =>
    drivesWith(GO_TO_POINT).find(({ drive, substate }) => drive.id === driveId && substate.id === substateId);

// Falls back to the first path or point. Null if there is none.
function current(): Chosen | null {
    if (chosen && ("path" in chosen ? pathNames().includes(chosen.path) : pointOf(chosen.point))) return chosen;
    const [name] = pathNames();
    if (name !== undefined) return { path: name };
    const [point] = drivesWith(GO_TO_POINT);
    return point ? { point: { driveId: point.drive.id, substateId: point.substate.id } } : null;
}

function choose(next: Chosen) {
    chosen = next;
    selectedWaypoint = 0;
    clearError();
    renderPaths();
}

// Opens the tab with the path or point of a substate. Null if it has none to show.
export function whereOnField(driveId: string, { id, templateId, params }: Substate): (() => void) | null {
    const open = (next: Chosen) => () => {
        showView("paths");
        choose(next);
    };
    if (templateId === GO_TO_POINT) return open({ point: { driveId, substateId: id } });
    const name = templateId === FOLLOW_PATH ? params?.pathName as string : "";
    return name && pathNames().includes(name) ? open({ path: name }) : null;
}

/* ---- The list on the left ---- */
function listCard(key: string, title: string, ...content: HTMLElement[]) {
    const card = keyed(key, element("div", "", "hw-sidebar-block subsystem glass no-active"));
    card.append(element("h2", title, "hw-sidebar-title"), ...content);
    return card;
}

const hint = (text: string) => element("p", text, "inspector-hint");

function listRow(
    key: string, name: string, kind: string, isChosen: boolean, note: string, open: () => void, remove?: () => void, tickBox?: HTMLElement,
) {
    const row = keyed(key, element("div", "", "hw-list-item"));
    const label = named(`${kind} ${name}`, element("span", name, "hw-item-name"));
    row.append(...(tickBox ? [tickBox] : []), label, ...(note ? [element("small", note)] : []),
        ...(remove ? [ignoreHeldKeys(named(`Delete ${kind} ${name}`, button("×", "Delete", remove)))] : []));
    makeSelectable(row, label, isChosen, open);
    return row;
}

// Null while no robot project is open. Then the card says how to open one.
function pathsClosed() {
    if (arePathsOpen()) return null;
    if (!window.showDirectoryPicker) return [hint("Paths are in the folder of your robot project. Only Chrome and Edge can open it.")];
    return [
        hint("Paths are in the folder of your robot project. Open it in Saves & Export to see and change them here."),
        buttonRow(button("Go to Saves & Export", "Open the folder of the robot project there", () => showView("saves"))),
    ];
}

// `add` returns the reason if there cannot be one with this name.
function addRow(kind: "path" | "point", hoverText: string, add: (name: string) => string | undefined) {
    const input = named(`New ${kind} name`, element("input"));
    input.placeholder = `Name of a new ${kind}`;
    const addButton = button(`+ Add ${kind}`, hoverText, () => {
        const typed = byId("pathsList").querySelector<HTMLInputElement>(`[data-key='new ${kind}'] input`)!;
        const reason = add(typed.value.trim());
        if (reason) return showBanner(reason);
        emptyField(typed);
    });
    addOnEnter(addButton, input);
    const row = keyed(`new ${kind}`, element("div", "", "hw-add-row"));
    row.dataset.keep = ""; // the name that is being typed
    row.append(input, addButton);
    return row;
}

function addNamedPath(name: string) {
    const reason = addPath(name);
    if (!reason) choose({ path: name });
    return reason;
}

function removePath(name: string) {
    deletePathWithSubstates(name);
    showBanner(`Deleted the path "${name}". Its file is deleted when you save.`, true);
}

const removePoint = ({ driveId, substateId }: PointRef) => store.editItem(driveId, "substates", substateId, () => null);

function addPoint(name: string) {
    const [{ id: driveId }] = drives(); // a robot has only one
    const [substateId] = addPointSubstates(driveId, [{ name, params: { x: 2, y: 4 } }]); // where it can be seen
    choose({ point: { driveId, substateId } });
    return undefined;
}

/* ---- The default points of the season ---- */
// Adds them as one step for undo, and shows the first.
function addDefaults(points: SeasonField["points"]) {
    const [{ id: driveId }] = drives();
    const [substateId] = addPointSubstates(driveId, points.map((point) => ({ name: point.name, params: paramsOf(point, robotSize()) })));
    choose({ point: { driveId, substateId } });
}

// Offers the default points that the drive does not have yet.
function defaultPoints({ name: seasonName, points }: SeasonField) {
    const existing = new Set(drives()[0].substates?.map(({ name }) => name));
    const missing = points.filter(({ name }) => !existing.has(pointName(name)));
    if (!missing.length) return [hint(`All default points of ${seasonName} are in the list below.`)];
    const selected = missing.find(({ name }) => name === selectedDefault) ?? missing[0];
    const choice = named("Default point", select(missing.map(({ name }) => [name, name]), selected.name, (name) => {
        selectedDefault = name;
        renderPaths();
    }));
    const row = keyed("one default", element("div", "", "hw-add-row"));
    row.append(choice, ignoreHeldKeys(button("+ Add", "Add a substate that goes to this point", () => addDefaults([selected]))));
    return [
        hint(`Useful places on the field of ${seasonName}, for the blue alliance. The front of the robot faces them.`),
        buttonRow(ignoreHeldKeys(button(`+ Add all ${missing.length}`, "Add a substate for each of these points", () => addDefaults(missing)))),
        row,
    ];
}

/* ---- Points that are offset together ---- */
const tickedPoints = () => drivesWith(GO_TO_POINT).filter(({ substate }) => ticked.has(substate.id)); // without deleted ones

function tick(ids: readonly string[], isOn: boolean) {
    const next = new Set(ticked);
    for (const id of ids) {
        if (isOn) next.add(id);
        else next.delete(id);
    }
    ticked = next;
    renderPaths();
}

function tickAll() {
    const ids = drivesWith(GO_TO_POINT).map(({ substate }) => substate.id);
    const box = named("Tick all points", checkbox(ids.every((id) => ticked.has(id)), (isOn) => tick(ids, isOn)));
    const label = keyed("tick all", element("label", "", "tick-all"));
    label.append(box, "All, to offset them together");
    return label;
}

function applyOffset() {
    const { forward, left, turn } = offset;
    if (!forward && !left && !turn) return showBanner("Enter how far to move or turn the points first.");
    const count = tickedPoints().length;
    offsetPoints(ticked, offset);
    offset = { ...NO_OFFSET, along: offset.along }; // so a second click does not move them again
    renderPaths();
    showBanner(`Offset ${count === 1 ? "1 point" : `${count} points`}.`, true);
}

const DIRECTIONS = [["robot", "As each robot faces"], ["field", "Along the field"]] as const;

function offsetCard() {
    const count = tickedPoints().length;
    if (!count) return [];
    const change = (changes: Partial<PointOffset>) => {
        offset = { ...offset, ...changes };
        renderPaths(); // the field shows where the points would be
    };
    const isField = offset.along === "field";
    const title = `Offset ${count === 1 ? "1 point" : `${count} points`}`;
    return [settingsCard("offset", title,
        keyed("along", field("Direction", named("Offset direction", select(DIRECTIONS, offset.along, (along) => change({ along: along as PointOffset["along"] }))))),
        numberRow("forward", isField ? "X (m)" : "Forward (m)", "Offset", offset.forward, (forward) => change({ forward })),
        numberRow("left", isField ? "Y (m)" : "Left (m)", "Offset", offset.left, (left) => change({ left })),
        numberRow("turn", "Turn (deg)", "Offset", offset.turn, (turn) => change({ turn })),
        hint("The dashed robots show where the ticked points will be. Negative values go the other way."),
        buttonRow(
            ignoreHeldKeys(button("Apply offset", "Move and turn the ticked points", applyOffset)),
            button("Untick all", "Keep the points as they are", () => tick([...ticked], false)),
        ),
    )];
}

function lists(shown: Chosen | null) {
    const unsaved = unsavedPaths();
    const paths = pathNames().map((name) => listRow(name, name, "path", shown !== null && "path" in shown && shown.path === name,
        problemOf(name) && !pathNamed(name) ? "⚠ Unreadable" : unsaved.includes(name) ? "Unsaved" : "", () => choose({ path: name }), pathNamed(name) ? () => removePath(name) : undefined));
    const points = drivesWith(GO_TO_POINT).map(({ drive, substate }) => {
        const point = { driveId: drive.id, substateId: substate.id };
        const isShown = shown !== null && "point" in shown && shown.point.substateId === substate.id;
        const tickBox = named(`Tick ${substate.name}`, checkbox(ticked.has(substate.id), (isOn) => tick([substate.id], isOn)));
        return listRow(substate.id, substate.name, "point", isShown, drives().length > 1 ? drive.name : "", () => choose({ point }), () => removePoint(point), tickBox);
    });
    const season = chosenSeason();
    return [
        listCard("paths", "PATHS", ...(pathsClosed() ?? [addRow("path", "Add a path to the robot project", addNamedPath), ...paths])),
        ...(season && drives().length ? [listCard("defaults", "DEFAULT POINTS", ...defaultPoints(season))] : []),
        listCard("points", "POINTS TO GO TO", ...(drives().length
            ? [addRow("point", "Add a substate that goes to a point", addPoint), ...(points.length ? [tickAll()] : []), ...points]
            : [hint("Add a swerve drive on the Subsystems tab to go to points.")])),
    ];
}

/* ---- The settings on the right ---- */
const shorten = (value: number) => Math.round(value * 1000) / 1000;

function settingsCard(key: string, title: string, ...content: HTMLElement[]) {
    const card = keyed(key, element("div", "", "subsystem glass no-active"));
    card.append(element("h3", title), ...content);
    return card;
}

function numberRow(key: string, label: string, place: string, value: number, save: (value: number) => void, limits = {}) {
    return keyed(key, field(label, named(`${place} ${label}`, numberInput(shorten(value), limits, save))));
}

const nameOfWaypoint = (index: number, { waypoints }: FieldPath) =>
    (index === 0 ? "Start" : index === waypoints.length - 1 ? "End" : `Waypoint ${index + 1}`);

const NOT_NEGATIVE = { min: 0 };

function waypointFields(name: string, path: FieldPath, index: number) {
    const { anchor, prevControl, nextControl, isLocked, linkedName } = path.waypoints[index];
    const place = nameOfWaypoint(index, path);
    const edit = (change: (path: FieldPath) => FieldPath) => editPath(name, change);
    const length = (key: Control, label: string, control: Place | null) => (control
        ? [numberRow(key, label, place, distance(anchor, control), (value) => edit((now) => setControlLength(now, index, key, value)), NOT_NEGATIVE)] : []);
    const end = endAt(path, index);
    const actions = [
        ...(nextControl ? [button("+ Insert after", "Add a waypoint halfway to the next one", () => {
            selectedWaypoint = index + 1;
            edit((now) => insertWaypoint(now, index));
        })] : []),
    ];
    return [
        ...(linkedName ? [hint(`Linked as "${linkedName}": it moves in all paths that use it.`)] : []),
        numberRow("x", "X (m)", place, anchor.x, (x) => edit((now) => moveWaypoint(now, index, { ...now.waypoints[index].anchor, x }))),
        numberRow("y", "Y (m)", place, anchor.y, (y) => edit((now) => moveWaypoint(now, index, { ...now.waypoints[index].anchor, y }))),
        numberRow("direction", "Direction of travel (deg)", place, directionOf(path.waypoints[index]), (angle) => edit((now) => setDirection(now, index, angle))),
        ...length("prevControl", "Curve before (m)", prevControl),
        ...length("nextControl", "Curve after (m)", nextControl),
        ...(end ? [
            numberRow("heading", "Robot heading (deg)", place, path[end].rotation, (rotation) => edit((now) => setEnd(now, end, { rotation: wrapAngle(rotation) }))),
            numberRow("velocity", "Speed (m/s)", place, path[end].velocity, (velocity) => edit((now) => setEnd(now, end, { velocity })), NOT_NEGATIVE),
        ] : []),
        keyed("locked", field("Locked", named(`${place} Locked`, checkbox(isLocked, (isOn) => edit((now) => setLocked(now, index, isOn)))))),
        ...(actions.length ? [buttonRow(...actions.map(ignoreHeldKeys))] : []),
    ];
}

function waypointsCard(name: string, path: FieldPath) {
    return settingsCard("waypoints", "Waypoints", ...path.waypoints.map((_, index) => {
        const isOpen = index === selectedWaypoint;
        const box = keyed(String(index), element("div", "", "substate-editor-row"));
        const place = nameOfWaypoint(index, path);
        const title = button(place, `Show the settings of ${place.toLowerCase()}`, () => {
            selectedWaypoint = index;
            renderPaths();
        });
        title.setAttribute("aria-expanded", String(isOpen));
        const header = element("div", "", "leftright");
        header.append(title, ...(path.waypoints.length > 2 ? [ignoreHeldKeys(named(`Delete ${place}`, button("×", "Delete waypoint", () => {
            if (index <= selectedWaypoint) selectedWaypoint = Math.max(selectedWaypoint - 1, 0);
            editPath(name, (now) => removeWaypoint(now, index));
        })))] : []));
        box.append(header, ...(isOpen ? waypointFields(name, path, index) : []));
        return box;
    }), hint("Drag them on the field, or double-click the field to add one at the end."));
}

function rotationsCard(name: string, path: FieldPath) {
    const last = path.waypoints.length - 1;
    const editTargets = (change: (targets: readonly RotationTarget[]) => readonly RotationTarget[]) =>
        editPath(name, (now) => setRotationTargets(now, change(now.rotationTargets)));
    const rows = path.rotationTargets.map((target, index) => {
        const place = `Heading ${index + 1}`;
        const set = (changes: Partial<RotationTarget>) => editTargets((targets) => targets.map((item, i) => (i === index ? { ...item, ...changes } : item)));
        const box = keyed(String(index), element("div", "", "substate-editor-row"));
        const header = element("div", "", "leftright");
        header.append(element("strong", place),
            named(`Delete ${place}`, button("×", "Delete heading", () => editTargets((targets) => targets.toSpliced(index, 1)))));
        box.append(header,
            numberRow("position", "At waypoint", place, target.waypointRelativePos + 1,
                (position) => set({ waypointRelativePos: shorten(position - 1) }), { min: 1, max: last + 1 }),
            numberRow("heading", "Robot heading (deg)", place, target.rotationDegrees, (heading) => set({ rotationDegrees: wrapAngle(heading) })));
        return box;
    });
    const add = button("+ Add heading", "Turn the robot on the way", () => editTargets((targets) =>
        [...targets, { waypointRelativePos: selectedWaypoint < last ? selectedWaypoint + 0.5 : last - 0.5, rotationDegrees: 0 }]));
    return settingsCard("headings", "Headings on the way", ...rows, hint("1.5 is halfway between the first and the second waypoint."), buttonRow(ignoreHeldKeys(add)));
}

// Which substates follow this path, and a button to add one.
function usesCard(name: string) {
    const users = drivesWith(FOLLOW_PATH).filter(({ substate }) => substate.params.pathName === name);
    const [drive] = drives();
    const add = drive && button(`+ Substate of ${drive.name}`, "Add a substate that follows this path", () => addPathSubstate(drive.id, name));
    return settingsCard("uses", "Followed by",
        ...(users.length ? [] : [hint(drive ? "No substate follows this path yet." : "Add a swerve drive on the Subsystems tab to follow this path.")]),
        buttonRow(...users.map(({ drive: { id, name: driveName }, substate }) =>
            keyed(substate.id, button(`${driveName}: ${substate.name}`, "Open this substate", () => goToSubsystem(id, [substate.id])))),
        ...(add ? [ignoreHeldKeys(add)] : [])));
}

// What the editor keeps, but does not show the settings of.
function onlyInPathPlanner({ eventMarkers, constraintZones, pointTowardsZones }: FieldPath) {
    const parts = [[eventMarkers, "event markers"], [constraintZones, "constraint zones"], [pointTowardsZones, "point towards zones"]] as const;
    const present = parts.filter(([list]) => list.length).map(([list, kind]) => `${kind} (${list.length})`);
    return hint(`${present.length ? `Also in this path: ${present.join(", ")}. ` : ""}Speed limits, event markers and zones are changed in PathPlanner. The editor keeps them.`);
}

function pathSettings(name: string) {
    const path = draggedPath ?? pathNamed(name);
    if (!path) return [settingsCard("problem", name, hint(`This path cannot be read. ${problemOf(name)}`))];
    return [waypointsCard(name, path), rotationsCard(name, path), usesCard(name), settingsCard("rest", "The rest", onlyInPathPlanner(path))];
}

function pointSettings(ref: PointRef) {
    const { drive, substate } = pointOf(ref)!;
    const change = (next: (current: PointSubstate) => PointSubstate) =>
        store.editItem(drive.id, "substates", substate.id, (item) => next(item as PointSubstate));
    return [settingsCard("point", substate.name,
        ...paramFields({ ...substate, params: draggedPoint ?? substate.params }, SUBSTATE_TEMPLATES[GO_TO_POINT], ([, label]) => label, change),
        buttonRow(button(`Open in ${drive.name}`, "Open this substate on the Subsystems tab", () => goToSubsystem(drive.id, [substate.id]))),
    )];
}

/* ---- The field ---- */
const placeIn = (params: Params): Place => ({ x: Number(params.x), y: Number(params.y) });

function pointScene(params: Params): FieldScene {
    const [at, heading] = [placeIn(params), Number(params.heading)];
    return {
        curve: [], lines: [], markers: [], robots: [{ at, heading, look: "point" }],
        handles: [
            { key: "point", at, look: "point", title: "Drag to move the point", isSelected: true },
            { key: "point heading", at: frontOf(at, heading, robotSize()), look: "heading", title: "Drag to turn the robot" },
        ],
    };
}

function pathScene(path: FieldPath): FieldScene {
    const { waypoints, rotationTargets } = path;
    const last = waypoints.length - 1;
    const selected = Math.min(selectedWaypoint, last);
    const robotAt = (at: Place, heading: number, look: FieldRobot["look"], key: string) => ({
        robot: { at, heading, look },
        handle: { key: `heading ${key}`, at: frontOf(at, heading, robotSize()), look: "heading", title: "Drag to turn the robot" } satisfies FieldHandle,
    });
    const robots = [
        robotAt(waypoints[0].anchor, path.idealStartingState.rotation, "start", "idealStartingState"),
        ...rotationTargets.map(({ waypointRelativePos, rotationDegrees }, i) => robotAt(placeOnPath(path, waypointRelativePos), rotationDegrees, "target", String(i))),
        robotAt(waypoints[last].anchor, path.goalEndState.rotation, "end", "goalEndState"),
    ];
    const { anchor } = waypoints[selected];
    const controls = (["prevControl", "nextControl"] as const).flatMap((control) => {
        const at = waypoints[selected][control];
        return at ? [{ key: `${control} ${selected}`, at, look: "control", title: "Drag to bend the path" } satisfies FieldHandle] : [];
    });
    return {
        curve: waypoints.slice(1).map((to, i) => [waypoints[i].anchor, waypoints[i].nextControl!, to.prevControl!, to.anchor] as const),
        lines: controls.map(({ at }) => [anchor, at] as const),
        markers: path.eventMarkers.map(({ name = "", waypointRelativePos }) => ({ at: placeOnPath(path, waypointRelativePos), title: `Event marker ${name}` })),
        robots: robots.map(({ robot }) => robot),
        handles: [
            ...robots.map(({ handle }) => handle),
            ...waypoints.map((waypoint, i): FieldHandle => ({
                key: `waypoint ${i}`, at: waypoint.anchor, look: "anchor", title: nameOfWaypoint(i, path), isSelected: i === selected, isLocked: waypoint.isLocked,
            })),
            ...controls,
        ],
    };
}

const EMPTY: FieldScene = { curve: [], lines: [], markers: [], robots: [], handles: [] };

function chosenScene(shown: Chosen | null) {
    if (!shown) return EMPTY;
    if ("point" in shown) return pointScene(draggedPoint ?? pointOf(shown.point)!.substate.params);
    const path = draggedPath ?? pathNamed(shown.path);
    return path ? pathScene(path) : EMPTY;
}

function sceneOf(shown: Chosen | null): FieldScene {
    const scene = chosenScene(shown);
    const offsetRobots = tickedPoints().map(({ substate }): FieldRobot => {
        const params = offsetParams(substate.params, offset);
        return { at: placeIn(params), heading: Number(params.heading), look: "offset" };
    });
    return { ...scene, robots: [...offsetRobots, ...scene.robots] };
}

// Whole degrees are easier to read, and exact enough for a hand.
const headingTo = (from: Place, to: Place) => wrapAngle(Math.round(angleTo(from, to)));

function dragPath(path: FieldPath, key: string, to: Place): FieldPath {
    const [kind, which] = key.split(" ");
    const index = Number(which);
    if (kind === "waypoint") return path.waypoints[index].isLocked ? path : moveWaypoint(path, index, to);
    if (kind !== "heading") return moveControl(path, index, kind as Control, to);
    if (Number.isNaN(index)) {
        const { anchor } = path.waypoints.at(which === "goalEndState" ? -1 : 0)!;
        return setEnd(path, which as End, { rotation: headingTo(anchor, to) });
    }
    return setRotationTargets(path, path.rotationTargets.map((target, i) =>
        (i === index ? { ...target, rotationDegrees: headingTo(placeOnPath(path, target.waypointRelativePos), to) } : target)));
}

function drag(key: string, to: Place) {
    const shown = current();
    if (!shown) return;
    if ("point" in shown) {
        const params = draggedPoint ?? pointOf(shown.point)!.substate.params;
        draggedPoint = { ...params, ...(key === "point" ? to : { heading: headingTo(placeIn(params), to) }) };
    } else {
        draggedPath = dragPath(draggedPath ?? pathNamed(shown.path)!, key, to);
    }
    renderPaths();
}

function forgetDrag() {
    draggedPath = draggedPoint = null;
    renderPaths();
}

function drop() {
    const shown = current();
    const [path, params] = [draggedPath, draggedPoint];
    if (path && shown && "path" in shown) editPath(shown.path, () => path);
    if (params && shown && "point" in shown) {
        store.editItem(shown.point.driveId, "substates", shown.point.substateId, (item) => ({ ...item, params } as Substate));
    }
    forgetDrag();
}

function press(key: string) {
    const [kind, index] = key.split(" ");
    if (kind !== "waypoint") return;
    selectedWaypoint = Number(index);
    renderPaths();
}

function appendAt(at: Place) {
    const shown = current();
    const path = shown && "path" in shown && pathNamed(shown.path);
    if (!path) return;
    selectedWaypoint = path.waypoints.length;
    editPath((shown as { path: string }).path, (now) => appendWaypoint(now, at));
}

export function renderPaths() {
    if (!byId("pathsView").classList.contains("active")) return;
    showChosenField();
    const shown = current();
    const path = shown && "path" in shown && pathNamed(shown.path);
    if (path) selectedWaypoint = Math.min(selectedWaypoint, path.waypoints.length - 1); // undo can remove some
    redraw(byId("pathsList"), "", () => lists(shown));
    drawField(sceneOf(shown), robotSize());
    const subject = !shown ? "" : "path" in shown ? `path ${shown.path}` : `point ${shown.point.substateId}`;
    redraw(byId("pathSettings"), subject, () => {
        if (!shown) return [settingsCard("nothing", "Nothing to show yet", hint("Choose a path or a point on the left."))];
        return [...offsetCard(), ...("path" in shown ? pathSettings(shown.path) : pointSettings(shown.point))];
    });
}

export function setupPaths() {
    setupField({ onPress: press, onDrag: drag, onDrop: drop, onCancel: forgetDrag, onDoubleClick: appendAt });
    setupFieldChoice(() => {
        renderPaths();
        refreshPreview(); // it shows the same field
    });
    byId("pathsWarning").textContent = `The robot cannot follow paths yet, because ${WHY_PATHS_WAIT}. You can already draw them, but the robot stands still in a state with a path, and does not leave it by itself. Points work.`;
    byId("fieldHint").textContent = "The blue alliance is on the left. X goes to the right and Y up, from the corner at the bottom left.";
}
