import { selection, setSelected, clearSelection } from "./selection.js";
import { changed } from "../core/changes.js";
import { scale, svg, SVG_NS, graphObjects, registerGraphObject, snap } from "./board.js";
import { clientToBoard, getBoardBox } from "./viewport.js";
import { makeDraggable } from "./drag.js";

export class Arrow {
    constructor(startNodeId, waypoints = [], endNodeId, id = null) {
        this.id = registerGraphObject(this, "arrow", id);
        this.startNodeId = startNodeId;
        this.endNodeId = endNodeId;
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
    }

    static getAnchorEl(node) {
        return node.el;
    }

    static getElementTop(el) {
        const box = getBoardBox(el);
        return [
            Math.round(box.left + box.width / 2),
            Math.round(box.top)
        ];
    }

    static getElementBottom(el) {
        const box = getBoardBox(el);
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

    getCompiledWaypoints() {
        const startNode = graphObjects.get(this.startNodeId);
        const endNode = graphObjects.get(this.endNodeId);
        if (!startNode || !endNode) return [];
        const startAnchor = Arrow.getAnchorEl(startNode);
        const endAnchor = Arrow.getAnchorEl(endNode);
        const initial = snap(Arrow.getElementBottom(startAnchor));
        const afterInitial = [initial[0], initial[1] + scale];
        const final = snap(Arrow.getElementTop(endAnchor));
        const beforeFinal = [final[0], final[1] - scale];
        return [initial, afterInitial, ...this.waypoints, beforeFinal, final];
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
                if (!selection.has(this)) {
                    clearSelection();
                    setSelected(this, true);
                    return;
                }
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

    // Replaces every waypoint at once (used when the arrow's nodes are dragged)
    setWaypoints(points) {
        this.waypoints = points.map(point => snap(point));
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
                    this.editWaypoint(index, [startPoint[0] + dx, startPoint[1] + dy]);
                }
            }
        });
        circle.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            const index = this.dragElements.indexOf(circle);
            this.removeWaypoint(index);
        });
        return circle;
    }
}

export function updateArrowsForNode(nodeId) {
    for (const object of graphObjects.values()) {
        if (
            object instanceof Arrow &&
            (object.startNodeId === nodeId || object.endNodeId === nodeId)
        ) {
            object.compilePoints();
            object.drawArrow();
        }
    }
}

/* ============================================================================
   NOT BLOCK
   A purple "!" tile. Drop it next to a Trigger node and it docks onto that
   trigger's left or right side as a tab (the trigger is then inverted).
   The tab is a child element of the trigger node, so it follows the trigger
   automatically when the node is dragged or relabeled.
   ============================================================================ */
