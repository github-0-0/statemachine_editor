// Draws the field from above, and reports what is dragged on it. It knows places on the field, but not what they mean:
// paths-view.ts says what to draw, and what changes when a handle is moved.
import { placeAt, type Place } from "../core/path-file.ts";
import { fieldWidth, type FieldScale } from "../core/fields.ts";
import type { RobotSize } from "../core/robot-paths.ts";
import { byId } from "../ui/by-id.ts";

// The field that is shown, in meters. field-choice.ts sets it.
let shown = { length: 0, width: 0, margin: 0 };

export interface FieldRobot {
    readonly at: Place;
    readonly heading: number;
    readonly look: "start" | "end" | "target" | "point" | "offset";
}
export interface FieldHandle {
    readonly key: string; // reported when it is dragged
    readonly at: Place;
    readonly look: "anchor" | "control" | "heading" | "point";
    readonly title: string;
    readonly isSelected?: boolean;
    readonly isLocked?: boolean;
}
export interface FieldScene {
    readonly curve: readonly (readonly [from: Place, control: Place, control: Place, to: Place])[];
    readonly lines: readonly (readonly [Place, Place])[]; // from a waypoint to its controls
    readonly markers: readonly { readonly at: Place; readonly title: string }[];
    readonly robots: readonly FieldRobot[];
    readonly handles: readonly FieldHandle[];
}
export interface FieldEvents {
    onPress: (key: string) => void;
    onDrag: (key: string, to: Place) => void; // many times
    onDrop: () => void;
    onCancel: () => void; // Escape
    onDoubleClick: (at: Place) => void;
}

/* ---- Drawing ---- */
// The drawing is in centimeters, because browsers round text and lines below one unit. Its Y points down.
const toDrawing = ({ x, y }: Place) => [x * 100, (shown.width - y) * 100].map((value) => value.toFixed(1)).join(" ");
const RADIUS: Readonly<Record<FieldHandle["look"], number>> = { anchor: 15, control: 10, heading: 10, point: 15 };
const EASY_TO_HIT = 24; // the radius in which a handle can be pressed

function shape(tag: string, attributes: Readonly<Record<string, string | number>>, title = "") {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
    if (title) el.append(shape("title", {}));
    if (title) el.firstElementChild!.textContent = title;
    return el;
}

function circle(at: Place, radius: number, className: string) {
    const [cx, cy] = toDrawing(at).split(" ");
    return shape("circle", { cx, cy, r: radius, class: className });
}

const line = (from: Place, to: Place, className: string) => shape("path", { d: `M ${toDrawing(from)} L ${toDrawing(to)}`, class: className });

// The front of the robot, where its heading can be dragged.
export const frontOf = (at: Place, heading: number, { length, offsetX }: RobotSize) => placeAt(at, heading, length / 2 + offsetX);

function drawRobot({ at, heading, look }: FieldRobot, size: RobotSize) {
    const [x, y] = toDrawing(at).split(" ");
    const group = shape("g", { class: `field-robot ${look}`, transform: `translate(${x} ${y}) rotate(${-heading})` });
    group.append(shape("rect", {
        x: (size.offsetX - size.length / 2) * 100, y: (-size.offsetY - size.width / 2) * 100,
        width: size.length * 100, height: size.width * 100, rx: 8,
    }));
    if (look === "offset") { // it has no handle at its front
        const [front, side] = [(size.offsetX + size.length / 2) * 100, size.width * 30];
        group.append(shape("path", { d: `M ${front} ${-size.offsetY * 100 - side} V ${-size.offsetY * 100 + side}`, class: "front" }));
    }
    return group;
}

function drawHandle({ key, at, look, title, isSelected, isLocked }: FieldHandle) {
    const group = shape("g", { class: `field-handle ${look}${isSelected ? " selected" : ""}${isLocked ? " locked" : ""}`, "data-handle": key }, title);
    group.append(circle(at, EASY_TO_HIT, "hit"), circle(at, RADIUS[look], "dot"));
    return group;
}

export function drawField({ curve, lines, markers, robots, handles }: FieldScene, size: RobotSize) {
    const path = curve.map((places, i) => `${i ? "" : `M ${toDrawing(places[0])} `}C ${places.slice(1).map(toDrawing).join(" ")}`).join(" ");
    drawing().replaceChildren(
        drawing().querySelector("image")!, // kept, so that it does not flicker
        ...(path ? [shape("path", { d: path, class: "field-path-edge" }), shape("path", { d: path, class: "field-path" })] : []),
        ...robots.map((robot) => drawRobot(robot, size)),
        ...markers.map(({ at, title }) => {
            const group = shape("g", { class: "field-marker" }, title);
            group.append(circle(at, 9, "dot"));
            return group;
        }),
        ...lines.flatMap(([from, to]) => [line(from, to, "field-control-edge"), line(from, to, "field-control-line")]),
        ...handles.map(drawHandle),
    );
}

// Replaces the field. What is on it has to be drawn again after that.
export function showFieldPicture(href: string, field: FieldScale, look = "") {
    const { length, margin } = field;
    shown = { length, margin, width: fieldWidth(field) };
    const [x, y, width, height] = [-margin, -margin, length + 2 * margin, shown.width + 2 * margin].map((value) => value * 100);
    drawing().setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
    drawing().replaceChildren(shape("image", { href, x, y, width, height, class: look }));
}

// "light", "dark", or "" for that of the theme.
export function showFieldBackground(background: string) {
    drawing().dataset.background = background;
}

/* ---- Dragging ---- */
const MOVED = 3; // pixels. Less than that is a click
const drawing = () => byId("field") as unknown as SVGSVGElement;

// Rounded to centimeters, and never outside the field.
function placeOf({ clientX, clientY }: MouseEvent): Place {
    const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(drawing().getScreenCTM()!.inverse());
    const within = (value: number, most: number) => Math.min(Math.max(Math.round(value) / 100, 0), most);
    return { x: within(x, shown.length), y: within(shown.width * 100 - y, shown.width) };
}

export function setupField({ onPress, onDrag, onDrop, onCancel, onDoubleClick }: FieldEvents) {
    const field = drawing();
    let drag: { readonly key: string; readonly pointerId: number; readonly x: number; readonly y: number; isMoved: boolean } | null = null;

    const keyAt = (target: EventTarget | null) => (target as Element).closest<SVGElement>("[data-handle]")?.dataset.handle;

    function stop() {
        const stopped = drag;
        drag = null;
        field.classList.remove("is-dragging");
        document.removeEventListener("keydown", cancel, true);
        if (stopped && field.hasPointerCapture(stopped.pointerId)) field.releasePointerCapture(stopped.pointerId);
        return stopped;
    }
    function cancel(event: KeyboardEvent) {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation(); // it would also close a message
        stop();
        onCancel();
    }

    field.addEventListener("pointerdown", (event) => {
        const key = keyAt(event.target);
        if (event.button !== 0 || drag || key === undefined) return;
        drag = { key, pointerId: event.pointerId, x: event.clientX, y: event.clientY, isMoved: false };
        field.setPointerCapture(event.pointerId); // the drawing is replaced while it is dragged, so not the handle
        field.classList.add("is-dragging"); // also blocks undo
        document.addEventListener("keydown", cancel, true);
        onPress(key);
    });
    field.addEventListener("pointermove", (event) => {
        if (drag?.pointerId !== event.pointerId) return;
        drag.isMoved ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > MOVED;
        if (drag.isMoved) onDrag(drag.key, placeOf(event));
    });
    for (const type of ["pointerup", "lostpointercapture"] as const) {
        field.addEventListener(type, (event) => {
            if (drag?.pointerId === event.pointerId && stop()!.isMoved) onDrop();
        });
    }
    field.addEventListener("dblclick", (event) => {
        if (keyAt(event.target) === undefined) onDoubleClick(placeOf(event));
    });
}
