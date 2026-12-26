import * as boards from "../core/boards.ts";
import { keepOnBoard, snap } from "../core/grid.ts";
import type { ArrowData, Box, Point } from "../core/types.ts";
import { GraphObject, graphObjects, setAttributes, svg, svgElement } from "./board.ts";
import { countClick, isDoubleClick } from "./double-click.ts";
import { makeDraggable } from "./drag.ts";
import type { Node } from "./node.ts";
import { laneOf, routeOf, waypointIndex } from "./route.ts";
import { deselectAll, isAdditiveEvent, selection, setSelected } from "./selection.ts";
import { clientToBoard } from "./viewport.ts";
import { waitingNode } from "./waiting.ts";

export class Arrow extends GraphObject<"arrow", ArrowData> {
    points: Point[] = [];
    circles: SVGCircleElement[] = []; // the handles of the waypoints
    readonly hitPath: SVGPathElement;
    readonly visiblePath: SVGPathElement;
    readonly el: SVGGElement;

    constructor(id: string, kind: "arrow") {
        super(id, kind);
        this.hitPath = svgElement("path", { class: "edge-hit" });
        this.visiblePath = svgElement("path", { class: "edge", "marker-end": "url(#arrow)" });
        this.el = svgElement("g", { class: "edge-group" });
        this.el.append(this.hitPath, this.visiblePath);
        svg.append(this.el);

        this.hitPath.addEventListener("click", (e) => this.click(e));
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

    get nodeBoxes(): [start: Box, end: Box] {
        const boxOf = (id: string) => (graphObjects.get(id) as Node).box;
        return [boxOf(this.startNodeId), boxOf(this.endNodeId)];
    }

    // The way around both nodes if another arrow leads back. It is only drawn, never saved.
    getLane(): Point[] {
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
    click(e: MouseEvent) {
        if (isAdditiveEvent(e)) return setSelected(this, !selection.has(this));
        if (!selection.has(this) || waitingNode()) { // this also cancels the waiting arrow
            deselectAll();
            return setSelected(this, true);
        }
        const waypoints = [...this.getLane(), ...this.waypoints]; // keeps the route on screen
        const point = clientToBoard(e.clientX, e.clientY);
        this.setWaypoints(waypoints.toSpliced(waypointIndex(...this.nodeBoxes, waypoints, point), 0, point));
    }

    setWaypoints(points: readonly Point[]) {
        boards.update(this.id, { waypoints: points.map(snap) });
    }

    removeWaypoint(index: number) {
        this.setWaypoints(this.waypoints.toSpliced(index, 1));
    }

    createCircle(index: number) {
        const circle = svgElement("circle", { class: "waypoint", r: 8 });
        svg.append(circle);

        let before: readonly Point[] = [];
        makeDraggable(circle, {
            onStart: () => { before = this.waypoints; },
            onMove: (dx, dy) => {
                const [x, y] = before[index];
                boards.move([[this.id, { waypoints: before.with(index, snap(keepOnBoard([x + dx, y + dy]))) }]]);
            },
            onClick: () => countClick(circle),
            onCancel: () => boards.move([[this.id, { waypoints: before }]]),
        });
        circle.addEventListener("dblclick", () => { if (isDoubleClick(circle)) this.removeWaypoint(index); });
        return circle;
    }
}
