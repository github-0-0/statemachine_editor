import * as boards from "../core/boards.js";
import { keepOnBoard, snap } from "../core/grid.js";
import { GraphObject, graphObjects, setAttributes, svg, svgElement } from "./board.js";
import { makeDraggable } from "./drag.js";
import { laneOf, routeOf, waypointIndex } from "./route.js";
import { deselectAll, isAdditiveEvent, selection, setSelected } from "./selection.js";
import { clientToBoard } from "./viewport.js";
import { waitingNode } from "./waiting.js";

export class Arrow extends GraphObject {
    constructor(id, kind) {
        super(id, kind);
        this.points = [];
        this.circles = []; // the handles of the waypoints
        this.hitPath = svgElement("path", { class: "edge-hit" });
        this.visiblePath = svgElement("path", { class: "edge", "marker-end": "url(#arrow)" });
        this.el = svgElement("g", { class: "edge-group" });
        this.el.append(this.hitPath, this.visiblePath);
        svg.append(this.el);

        this.hitPath.addEventListener("click", (e) => this.click(e));
        this.hitPath.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            this.remove();
        });
    }

    get startNodeId() {
        return this.item.startNodeId;
    }

    get endNodeId() {
        return this.item.endNodeId;
    }

    get waypoints() {
        return this.item.waypoints;
    }

    get nodeBoxes() {
        return [this.startNodeId, this.endNodeId].map((id) => graphObjects.get(id).box);
    }

    // The way around both nodes if another arrow leads back. It is only drawn, never saved.
    getLane() {
        if (this.waypoints.length || !boards.arrowBetween(this.endNodeId, this.startNodeId)) return [];
        return laneOf(...this.nodeBoxes);
    }

    draw() {
        this.points = routeOf(...this.nodeBoxes, [...this.getLane(), ...this.waypoints]);
        const d = `M${this.points.map(([x, y]) => `${x} ${y}`).join("L")}`;
        if (d !== this.visiblePath.getAttribute("d")) {
            for (const path of [this.hitPath, this.visiblePath]) path.setAttribute("d", d);
        }
        for (const circle of this.circles.splice(this.waypoints.length)) circle.remove();
        this.waypoints.forEach(([cx, cy], index) => {
            this.circles[index] ??= this.createCircle(index);
            setAttributes(this.circles[index], { cx, cy });
        });
    }

    erase() {
        selection.delete(this);
        for (const el of [this.el, ...this.circles]) el.remove();
    }

    // The first click selects, and the next ones add a waypoint.
    click(e) {
        if (isAdditiveEvent(e)) return setSelected(this, !selection.has(this));
        if (!selection.has(this) || waitingNode()) { // this also cancels the waiting arrow
            deselectAll();
            return setSelected(this, true);
        }
        const waypoints = [...this.getLane(), ...this.waypoints]; // keeps the route on screen
        const point = clientToBoard(e.clientX, e.clientY);
        this.setWaypoints(waypoints.toSpliced(waypointIndex(...this.nodeBoxes, waypoints, point), 0, point));
    }

    setWaypoints(points) {
        boards.update(this.id, { waypoints: points.map(snap) });
    }

    removeWaypoint(index) {
        this.setWaypoints(this.waypoints.toSpliced(index, 1));
    }

    createCircle(index) {
        const circle = svgElement("circle", { class: "waypoint", r: 8 });
        svg.append(circle);

        let before = null;
        makeDraggable(circle, {
            onStart: () => { before = this.waypoints; },
            onMove: (dx, dy) => {
                const [x, y] = before[index];
                boards.move([[this.id, { waypoints: before.with(index, snap(keepOnBoard([x + dx, y + dy]))) }]]);
            },
            onCancel: () => boards.move([[this.id, { waypoints: before }]]),
        });
        circle.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            this.removeWaypoint(index);
        });
        return circle;
    }
}
