// Reads, changes and writes the .path files of PathPlanner. Pure: every change returns a new path. The rules for what
// moves along with a waypoint are those of PathPlanner. Fields that the editor does not know stay in the file.
// Positions are in meters from the corner of the blue alliance, angles in degrees counterclockwise.
import type { Unchecked } from "./types.ts";

export interface Place {
    readonly x: number;
    readonly y: number;
}
export interface PathWaypoint {
    readonly anchor: Place;
    readonly prevControl: Place | null; // null only at the start
    readonly nextControl: Place | null; // null only at the end
    readonly isLocked?: boolean;
    readonly linkedName?: string | null; // waypoints with the same name are at the same place, in all paths
}
export interface RotationTarget {
    readonly waypointRelativePos: number; // 1.5 is halfway between the second and the third waypoint
    readonly rotationDegrees: number;
}
interface Zone {
    readonly minWaypointRelativePos: number;
    readonly maxWaypointRelativePos: number;
}
export interface EventMarker {
    readonly name?: string;
    readonly waypointRelativePos: number;
    readonly endWaypointRelativePos?: number | null;
}
interface EndState {
    readonly velocity: number;
    readonly rotation: number;
}
export interface FieldPath {
    readonly waypoints: readonly PathWaypoint[];
    readonly rotationTargets: readonly RotationTarget[];
    readonly constraintZones: readonly Zone[];
    readonly pointTowardsZones: readonly Zone[];
    readonly eventMarkers: readonly EventMarker[];
    readonly idealStartingState: EndState;
    readonly goalEndState: EndState;
    readonly globalConstraints?: Partial<PathLimits>;
}
export type Control = "prevControl" | "nextControl";
export type End = "idealStartingState" | "goalEndState";

const FILE_VERSION = "2025.0"; // also of PathPlanner for 2026
const OLDEST_YEAR = 2025;
const SHORTEST_CONTROL = 0.25; // PathPlanner makes shorter ones this long

/* ---- Geometry ---- */
const RADIANS = Math.PI / 180;
const plus = (a: Place, b: Place, factor = 1): Place => ({ x: a.x + b.x * factor, y: a.y + b.y * factor });
const middle = (a: Place, b: Place): Place => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const distance = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
export const angleTo = (from: Place, to: Place) => Math.atan2(to.y - from.y, to.x - from.x) / RADIANS;
export const placeAt = (from: Place, angle: number, length: number): Place =>
    plus(from, { x: Math.cos(angle * RADIANS), y: Math.sin(angle * RADIANS) }, length);
// The same angle, above -180 and up to 180.
export const wrapAngle = (angle: number) => 180 - ((((180 - angle) % 360) + 360) % 360);

/* ---- Reading ---- */
const isPlace = (value: Unchecked): value is Place => Number.isFinite(value?.x) && Number.isFinite(value?.y);

function check(ok: boolean, problem: string) {
    if (!ok) throw new Error(problem);
}

// Throws with the reason if the text is not a path that the editor can change without a loss.
export function parsePath(text: string): FieldPath {
    let json: Unchecked;
    try {
        json = JSON.parse(text);
    } catch {
        throw new Error("It is not valid JSON.");
    }
    check(parseFloat(json?.version) >= OLDEST_YEAR, "It is from an older PathPlanner. Open it once in the current one.");
    const { waypoints } = json;
    check(Array.isArray(waypoints) && waypoints.length > 1, "It has fewer than two waypoints.");
    const isComplete = (waypoint: Unchecked, i: number) => isPlace(waypoint?.anchor)
        && (i === 0 ? !waypoint.prevControl : isPlace(waypoint.prevControl))
        && (i === waypoints.length - 1 ? !waypoint.nextControl : isPlace(waypoint.nextControl));
    check(waypoints.every(isComplete), "One of its waypoints is incomplete.");

    const listOf = (key: string, ...numbers: string[]) => {
        const list = json[key] ?? [];
        check(Array.isArray(list) && list.every((item) => numbers.every((number) => Number.isFinite(item?.[number]))), `Its ${key} cannot be read.`);
        return list;
    };
    const endOf = (key: End) => {
        const end = { velocity: 0, rotation: 0, ...json[key] };
        check(Number.isFinite(end.velocity) && Number.isFinite(end.rotation), `Its ${key} cannot be read.`);
        return end;
    };
    return {
        ...json,
        rotationTargets: listOf("rotationTargets", "waypointRelativePos", "rotationDegrees"),
        constraintZones: listOf("constraintZones", "minWaypointRelativePos", "maxWaypointRelativePos"),
        pointTowardsZones: listOf("pointTowardsZones", "minWaypointRelativePos", "maxWaypointRelativePos"),
        eventMarkers: listOf("eventMarkers", "waypointRelativePos"),
        idealStartingState: endOf("idealStartingState"),
        goalEndState: endOf("goalEndState"),
    };
}

/* ---- Writing ---- */
// Looks like PathPlanner's own files, so that git shows only what changed. PathPlanner writes most whole numbers as "3.0",
// but some as "3". `old` is the text of the file before, to keep those.
export function formatPath(path: FieldPath, old = "") {
    const plainNumbers = new Set([...old.matchAll(/"(\w+)":\s*(-?\d+)(?=[\s,}])/g)].map(([, key, number]) => `${key} ${number}`));
    const write = (value: unknown, key: string, indent: string): string => {
        if (typeof value === "number") return Number.isInteger(value) && !plainNumbers.has(`${key} ${value}`) ? value.toFixed(1) : String(value);
        if (value === null || typeof value !== "object") return JSON.stringify(value);
        const inner = `${indent}  `;
        const lines = Array.isArray(value)
            ? value.map((item) => inner + write(item, "", inner))
            : Object.entries(value).map(([name, item]) => `${inner}${JSON.stringify(name)}: ${write(item, name, inner)}`);
        const [open, close] = Array.isArray(value) ? "[]" : "{}";
        return lines.length ? `${open}\n${lines.join(",\n")}\n${indent}${close}` : open + close;
    };
    return write(path, "", "");
}

// The limits that PathPlanner gives to new paths, from its settings.
export interface PathLimits {
    readonly maxVelocity: number;
    readonly maxAcceleration: number;
    readonly maxAngularVelocity: number;
    readonly maxAngularAcceleration: number;
    readonly nominalVoltage: number;
}

export function newPath(limits: PathLimits): FieldPath {
    const path = {
        version: FILE_VERSION,
        waypoints: [
            { anchor: { x: 2, y: 7 }, prevControl: null, nextControl: { x: 3, y: 7 }, isLocked: false, linkedName: null },
            { anchor: { x: 4, y: 6 }, prevControl: { x: 3, y: 6 }, nextControl: null, isLocked: false, linkedName: null },
        ],
        rotationTargets: [], constraintZones: [], pointTowardsZones: [], eventMarkers: [],
        globalConstraints: { ...limits, unlimited: false },
        goalEndState: { velocity: 0, rotation: 0 },
        reversed: false,
        folder: null,
        idealStartingState: { velocity: 0, rotation: 0 },
        useDefaultConstraints: true,
    };
    return path;
}

/* ---- Looking ---- */
// Where the path is at a position such as 1.5.
export function placeOnPath({ waypoints }: FieldPath, position: number): Place {
    const last = waypoints.length - 1;
    const index = Math.min(Math.max(Math.floor(position), 0), last - 1);
    const t = Math.min(Math.max(position - index, 0), 1);
    const [from, to] = [waypoints[index], waypoints[index + 1]];
    const corners = [from.anchor, from.nextControl!, to.prevControl!, to.anchor];
    const parts = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t ** 2 * (1 - t), t ** 3];
    return corners.reduce((sum, corner, i) => plus(sum, corner, parts[i]), { x: 0, y: 0 });
}

// The direction in which the robot moves through a waypoint.
export const directionOf = ({ anchor, prevControl, nextControl }: PathWaypoint) =>
    (nextControl ? angleTo(anchor, nextControl) : angleTo(prevControl!, anchor));

/* ---- Changing ---- */
const withWaypoint = (path: FieldPath, index: number, change: (waypoint: PathWaypoint) => PathWaypoint): FieldPath =>
    ({ ...path, waypoints: path.waypoints.map((waypoint, i) => (i === index ? change(waypoint) : waypoint)) });

// Its controls move along.
export const moveWaypoint = (path: FieldPath, index: number, to: Place) => withWaypoint(path, index, (waypoint) => {
    const by = plus(to, waypoint.anchor, -1);
    const moved = (place: Place | null) => place && plus(place, by);
    return { ...waypoint, anchor: to, prevControl: moved(waypoint.prevControl), nextControl: moved(waypoint.nextControl) };
});

// Both controls stay on one line through the waypoint, so that the path has no corner.
export const setDirection = (path: FieldPath, index: number, angle: number) => withWaypoint(path, index, (waypoint) => {
    const { anchor, prevControl, nextControl } = waypoint;
    return {
        ...waypoint,
        prevControl: prevControl && placeAt(anchor, angle + 180, distance(anchor, prevControl)),
        nextControl: nextControl && placeAt(anchor, angle, distance(anchor, nextControl)),
    };
});

export const setControlLength = (path: FieldPath, index: number, control: Control, length: number) => withWaypoint(path, index, (waypoint) => {
    const { anchor, [control]: place } = waypoint;
    return { ...waypoint, [control]: place && placeAt(anchor, angleTo(anchor, place), Math.max(length, SHORTEST_CONTROL)) };
});

// A locked waypoint keeps its direction.
export function moveControl(path: FieldPath, index: number, control: Control, to: Place) {
    const { anchor, isLocked, [control]: place } = path.waypoints[index];
    const angle = isLocked ? angleTo(anchor, place!) : angleTo(anchor, to);
    const length = distance(anchor, to) * (isLocked ? Math.cos((angleTo(anchor, to) - angle) * RADIANS) : 1);
    const turned = isLocked ? path : setDirection(path, index, control === "nextControl" ? angle : angle + 180);
    return setControlLength(turned, index, control, length);
}

export const setLocked = (path: FieldPath, index: number, isLocked: boolean) =>
    withWaypoint(path, index, (waypoint) => ({ ...waypoint, isLocked }));

export const setEnd = (path: FieldPath, end: End, changes: Partial<EndState>): FieldPath => ({ ...path, [end]: { ...path[end], ...changes } });

// PathPlanner keeps them in the order in which the robot reaches them.
export const setRotationTargets = (path: FieldPath, targets: readonly RotationTarget[]): FieldPath =>
    ({ ...path, rotationTargets: targets.toSorted((a, b) => a.waypointRelativePos - b.waypointRelativePos) });

// What is at a position along the path has another one after a waypoint was added or deleted.
function withPositions(path: FieldPath, next: (position: number) => number): FieldPath {
    const last = path.waypoints.length - 1;
    // PathPlanner uses steps of 0.05 for those that it has to work out again.
    const moved = (position: number) => {
        const place = next(position);
        return Number.isInteger(place - position) ? place : Math.min(Math.max(Math.round(place * 20) / 20, 0), last);
    };
    const zone = <T extends Zone>(item: T): T => ({
        ...item, minWaypointRelativePos: moved(item.minWaypointRelativePos), maxWaypointRelativePos: moved(item.maxWaypointRelativePos) });
    return {
        ...path,
        rotationTargets: path.rotationTargets.map((item) => ({ ...item, waypointRelativePos: moved(item.waypointRelativePos) })),
        eventMarkers: path.eventMarkers.map((item) => ({
            ...item, waypointRelativePos: moved(item.waypointRelativePos),
            ...(item.endWaypointRelativePos == null ? {} : { endWaypointRelativePos: moved(item.endWaypointRelativePos) }),
        })),
        constraintZones: path.constraintZones.map(zone),
        pointTowardsZones: path.pointTowardsZones.map(zone),
    };
}

const NOT_SPECIAL = { isLocked: false, linkedName: null };

// Adds a waypoint after the last one.
export function appendWaypoint(path: FieldPath, anchor: Place): FieldPath {
    const last = path.waypoints.at(-1)!;
    const nextControl = plus(last.anchor, plus(last.anchor, last.prevControl!, -1));
    return { ...path, waypoints: [
        ...path.waypoints.slice(0, -1), { ...last, nextControl }, { anchor, prevControl: middle(nextControl, anchor), nextControl: null, ...NOT_SPECIAL },
    ] };
}

// Adds a waypoint halfway to the next one.
export function insertWaypoint(path: FieldPath, after: number): FieldPath {
    const index = after + 1;
    const anchor = placeOnPath(path, after + 0.5);
    const prevControl = middle(anchor, path.waypoints[after].nextControl!);
    const nextControl = plus(anchor, plus(anchor, prevControl, -1));
    const waypoints = path.waypoints.toSpliced(index, 0, { anchor, prevControl, nextControl, ...NOT_SPECIAL });
    return withPositions({ ...path, waypoints }, (position) => {
        if (position >= index) return position + 1;
        return position > after ? after + (position - after) * 2 : position;
    });
}

// The last two waypoints cannot be deleted.
export function removeWaypoint(path: FieldPath, index: number): FieldPath {
    if (path.waypoints.length < 3) return path;
    const waypoints = path.waypoints.toSpliced(index, 1);
    waypoints[0] = { ...waypoints[0], prevControl: null };
    waypoints.push({ ...waypoints.pop()!, nextControl: null });
    return withPositions({ ...path, waypoints }, (position) => {
        if (position >= index + 1) return position - 1;
        if (position >= index) return index - 0.5 + (position - index) / 2;
        return position > index - 1 ? index - 1 + (position - index + 1) / 2 : position;
    });
}

/* ---- Linked waypoints ---- */
// Moves the waypoints of `path` that have the same link as one of `source`, and the heading if it starts or ends there.
export function followLinks(path: FieldPath, source: FieldPath): FieldPath {
    let next = path;
    source.waypoints.forEach(({ linkedName, anchor }, from) => {
        if (!linkedName) return;
        const end = endAt(source, from);
        path.waypoints.forEach((waypoint, index) => {
            if (waypoint.linkedName !== linkedName) return;
            if (distance(waypoint.anchor, anchor) > 0) next = moveWaypoint(next, index, anchor);
            const ownEnd = endAt(path, index);
            const rotation = end && source[end].rotation;
            if (ownEnd && end && next[ownEnd].rotation !== rotation) next = setEnd(next, ownEnd, { rotation: rotation! });
        });
    });
    return next;
}

// The state with the robot's heading at this waypoint, if it has one.
export function endAt({ waypoints }: FieldPath, index: number): End | null {
    if (index === 0) return "idealStartingState";
    return index === waypoints.length - 1 ? "goalEndState" : null;
}
