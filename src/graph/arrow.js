import { selection, setSelected, deselectAll, isAdditiveEvent } from "./selection.js";
import { changed } from "../core/changes.js";
import { scale, svg, SVG_NS, graphObjects, keepOnBoard, registerGraphObject, snap } from "./board.js";
import { clientToBoard } from "./viewport.js";
import { makeDraggable } from "./drag.js";
import { waitingNode } from "./connect.js";

const LANE_GAP = 40; // px between a lane and its nodes, more than a NOT tab sticks out
const arrowsByEnds = new Map();
const endsKey = (startNodeId, endNodeId) => JSON.stringify([startNodeId, endNodeId]);

export class Arrow {
    static between(startNodeId, endNodeId) {
        return arrowsByEnds.get(endsKey(startNodeId, endNodeId)) ?? null;
    }

    constructor(startNodeId, waypoints = [], endNodeId, id = null) {
        this.id = registerGraphObject(this, "arrow", id);
        this.startNodeId = startNodeId;
        this.endNodeId = endNodeId;
        this.reverse = Arrow.between(endNodeId, startNodeId); // the arrow the other way
        this.waypoints = [];
        this.dragElements = [];
        this.group = null;
        this.hitPath = null;
        this.visiblePath = null;
        for (const wp of waypoints) {
            this.addWaypoint(wp);
        }
        this.compilePoints();
        this.drawArrow();
        arrowsByEnds.set(endsKey(startNodeId, endNodeId), this);
        this.reverse?.setReverse(this);
    }

    static getTop({ box }) {
        return [
            Math.round(box.left + box.width / 2),
            Math.round(box.top)
        ];
    }

    static getBottom({ box }) {
        return [
            Math.round(box.left + box.width / 2),
            Math.round(box.top + box.height)
        ];
    }

    static getMidpoint(first, second) {
        const dx = second[0] - first[0];
        const dy = second[1] - first[1];
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX === 0 || absY === 0 || absX === absY) {
            return null;
        }
        if (absX > absY) {
            return [second[0] - absY * Math.sign(dx), first[1]];
        } else {
            return [first[0], second[1] - absX * Math.sign(dy)];
        }
    }

    static distToSegmentSq(p, a, b) {
        const vx = b[0] - a[0];
        const vy = b[1] - a[1];
        const wx = p[0] - a[0];
        const wy = p[1] - a[1];
        const lenSq = vx * vx + vy * vy;
        let t = lenSq === 0 ? 0 : (wx * vx + wy * vy) / lenSq;
        t = Math.max(0, Math.min(1, t));
        const projX = a[0] + t * vx;
        const projY = a[1] + t * vy;
        const dx = p[0] - projX;
        const dy = p[1] - projY;
        return dx * dx + dy * dy;
    }

    static createSvgEl(tag, attrs = {}) {
        const el = document.createElementNS(SVG_NS, tag);
        Arrow.updateSvgEl(el, attrs);
        return el;
    }

    static updateSvgEl(el, attrs) {
        for (const [key, value] of Object.entries(attrs)) {
            el.setAttribute(key, value);
        }
    }

    get el() {
        return this.group;
    }

    setReverse(arrow) {
        this.reverse = arrow;
        this.compilePoints();
        this.drawArrow();
    }

    // The corners of the route around both nodes that keeps a two-way pair apart. One of the two takes it: the one
    // from the lower node, or from the right one at the same height. It is only drawn, never saved.
    getLane() {
        if (!this.reverse || this.waypoints.length) return [];
        const start = graphObjects.get(this.startNodeId).box;
        const end = graphObjects.get(this.endNodeId).box;
        const isLevel = start.top === end.top;
        if (isLevel ? start.left <= end.left : start.top < end.top) return [];

        const left = Math.min(start.left, end.left) - LANE_GAP;
        const right = Math.max(start.left + start.width, end.left + end.width) + LANE_GAP;
        const isRight = start.left + start.width / 2 >= end.left + end.width / 2;
        const fits = (side) => keepOnBoard([side, 0])[0] === side;
        const x = (isRight ? [right, left] : [left, right]).find(fits) ?? 0;
        const bottom = start.top + start.height + scale;
        const top = end.top - scale * (isLevel ? 2 : 1); // at the same height, the other arrow comes down here too
        return [bottom, top].map((y) => keepOnBoard(snap([x, y])));
    }

    getCompiledWaypoints() {
        const startNode = graphObjects.get(this.startNodeId);
        const endNode = graphObjects.get(this.endNodeId);
        if (!startNode || !endNode) return [];
        const initial = snap(Arrow.getBottom(startNode));
        const afterInitial = [initial[0], initial[1] + scale];
        const final = snap(Arrow.getTop(endNode));
        const beforeFinal = [final[0], final[1] - scale];
        return [initial, afterInitial, ...this.getLane(), ...this.waypoints, beforeFinal, final];
    }

    compilePoints() {
        const compiled_waypoints = this.getCompiledWaypoints();
        if (!compiled_waypoints.length) return;
        const final = compiled_waypoints[compiled_waypoints.length - 1];
        this.points = [];
        for (let i = 0; i < compiled_waypoints.length - 1; i++) {
            const first = compiled_waypoints[i];
            const second = compiled_waypoints[i + 1];
            this.points.push(first);
            const midpoint = Arrow.getMidpoint(first, second);
            if (midpoint) {
                this.points.push(midpoint);
            }
        }
        this.points.push(final);
    }

    findInsertIndex(rawPoint) {
        const compiled_waypoints = this.getCompiledWaypoints();
        if (!compiled_waypoints.length) return;
        let bestLeg = 0;
        let bestDist = Infinity;
        for (let i = 0; i < compiled_waypoints.length - 1; i++) {
            const first = compiled_waypoints[i];
            const second = compiled_waypoints[i + 1];
            const midpoint = Arrow.getMidpoint(first, second);
            const subSegments = midpoint
                ? [[first, midpoint], [midpoint, second]]
                : [[first, second]];
            for (const [a, b] of subSegments) {
                const dist = Arrow.distToSegmentSq(rawPoint, a, b);
                if (dist < bestDist) {
                    bestDist = dist;
                    bestLeg = i;
                }
            }
        }
        return Math.max(0, Math.min(this.waypoints.length, bestLeg - 1));
    }

    drawArrow() {
        const d = this.points
            .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`)
            .join("");
        if (!this.group) {
            this.group = Arrow.createSvgEl("g", { class: "edge-group" });
            this.hitPath = Arrow.createSvgEl("path", { class: "edge-hit", d });
            this.visiblePath = Arrow.createSvgEl("path", {
                class: "edge",
                d,
                "marker-end": "url(#arrow)"
            });
            this.group.appendChild(this.hitPath);
            this.group.appendChild(this.visiblePath);
            svg.appendChild(this.group);
            // Keep waypoint handles above the line, so they can be grabbed.
            for (const handle of this.dragElements) svg.appendChild(handle);
            this.hitPath.addEventListener("click", (e) => {
                if (isAdditiveEvent(e)) return setSelected(this, !selection.has(this));
                if (!selection.has(this) || waitingNode()) { // this also cancels the waiting arrow
                    deselectAll();
                    setSelected(this, true);
                    return;
                }
                for (const corner of this.getLane()) this.addWaypoint(corner); // keeps the route on screen
                const rawPoint = clientToBoard(e.clientX, e.clientY);
                const snapped = snap(rawPoint);
                const insertIndex = this.findInsertIndex(rawPoint);
                this.addWaypoint(snapped, insertIndex);
            });
            this.hitPath.addEventListener("contextmenu", (e) => {
                e.preventDefault();
                this.remove();
            });
        } else {
            Arrow.updateSvgEl(this.hitPath, { class: "edge-hit", d });
            Arrow.updateSvgEl(this.visiblePath, {
                class: "edge",
                d,
                "marker-end": "url(#arrow)"
            });
        }
    }

    addWaypoint(waypoint, index = this.waypoints.length) {
        changed();
        const snapped = snap(waypoint);
        const circle = this.getDragElement(snapped);
        this.waypoints.splice(index, 0, snapped);
        this.dragElements.splice(index, 0, circle);
        this.compilePoints();
        this.drawArrow();
    }

    editWaypoint(index, waypoint) {
        if (index >= 0 && index < this.waypoints.length) {
            this.waypoints[index] = snap(waypoint);
            this.syncWaypointHandle(index);
            this.compilePoints();
            this.drawArrow();
        }
    }

    // Replaces every waypoint at once (used when the arrow's nodes are dragged, or the board is organized)
    setWaypoints(points) {
        this.waypoints = points.map(point => snap(point));
        for (const circle of this.dragElements.splice(points.length)) circle.remove();
        for (const point of this.waypoints.slice(this.dragElements.length)) this.dragElements.push(this.getDragElement(point));
        for (let i = 0; i < this.waypoints.length; i++) {
            this.syncWaypointHandle(i);
        }
        this.compilePoints();
        this.drawArrow();
    }

    syncWaypointHandle(index) {
        const circle = this.dragElements[index];
        if (circle) {
            Arrow.updateSvgEl(circle, { cx: this.waypoints[index][0], cy: this.waypoints[index][1] });
        }
    }

    removeWaypoint(index) {
        changed();
        if (index >= 0 && index < this.waypoints.length) {
            const [circle] = this.dragElements.splice(index, 1);
            if (circle) circle.remove();
            this.waypoints.splice(index, 1);
            this.compilePoints();
            this.drawArrow();
        }
    }

    remove() {
        changed();
        selection.delete(this);
        if (this.group) {
            this.group.remove();
            this.group = null;
        }
        for (const circle of this.dragElements) {
            if (circle) circle.remove();
        }
        this.dragElements = [];
        graphObjects.delete(this.id);
        arrowsByEnds.delete(endsKey(this.startNodeId, this.endNodeId));
        this.reverse?.setReverse(null);
        this.reverse = null;
    }

    getDragElement(waypoint) {
        const [originX, originY] = waypoint;
        const circle = Arrow.createSvgEl("circle", {
            class: "waypoint",
            r: 8,
            cx: originX,
            cy: originY
        });
        svg.appendChild(circle);

        let startPoint = null;
        makeDraggable(circle, {
            onStart: () => {
                const index = this.dragElements.indexOf(circle);
                startPoint = index === -1 ? null : [...this.waypoints[index]];
            },
            onMove: (dx, dy) => {
                const index = this.dragElements.indexOf(circle);
                if (startPoint && index !== -1) {
                    this.editWaypoint(index, keepOnBoard([startPoint[0] + dx, startPoint[1] + dy]));
                }
            },
            onCancel: () => this.editWaypoint(this.dragElements.indexOf(circle), startPoint)
        });
        circle.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            const index = this.dragElements.indexOf(circle);
            this.removeWaypoint(index);
        });
        return circle;
    }
}

export function updateArrowsForNodes(nodeIds) {
    for (const object of graphObjects.values()) {
        if (
            object instanceof Arrow &&
            (nodeIds.has(object.startNodeId) || nodeIds.has(object.endNodeId))
        ) {
            object.compilePoints();
            object.drawArrow();
        }
    }
}
