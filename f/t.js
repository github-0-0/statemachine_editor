const toggle = document.getElementById('theme-toggle');
const root = document.documentElement;

const savedTheme = localStorage.getItem('theme');
const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

if (savedTheme === 'dark' || (!savedTheme && systemDark)) {
    root.setAttribute('data-theme', 'dark');
    toggle.checked = true;
}

toggle.addEventListener('change', () => {
    const newTheme = toggle.checked ? 'dark' : 'light';
    root.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
});

let bannerTimer = null;
function showBanner(msg, isSuccess = false) {
    const banner = document.getElementById("statusBanner");
    const text = document.getElementById("statusBannerText");
    if (!banner || !text) return;
    text.textContent = msg;
    banner.classList.toggle("success", isSuccess);
    banner.classList.add("visible");
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
        banner.classList.remove("visible");
    }, 3500);
}

function hideBanner() {
    const banner = document.getElementById("statusBanner");
    if (banner) banner.classList.remove("visible");
}

/* Collapsible Sidebars Setup */
function setupCollapsibleSidebar(sideId, toggleBtnId, expandTabId, storageKey, expandedSymbol, collapsedSymbol) {
    const sideEl = document.getElementById(sideId);
    const toggleBtn = document.getElementById(toggleBtnId);
    const expandTab = document.getElementById(expandTabId);
    if (!sideEl || !toggleBtn || !expandTab) return;

    const applyState = (collapsed) => {
        sideEl.classList.toggle("collapsed", collapsed);
        toggleBtn.innerHTML = collapsed ? collapsedSymbol : expandedSymbol;
        const label = collapsed ? "Expand panel" : "Collapse panel";
        toggleBtn.title = label;
        toggleBtn.setAttribute("aria-label", label);
    };

    if (localStorage.getItem(storageKey) === "true") {
        applyState(true);
    }

    toggleBtn.addEventListener("click", () => {
        const nextCollapsed = !sideEl.classList.contains("collapsed");
        applyState(nextCollapsed);
        localStorage.setItem(storageKey, String(nextCollapsed));
    });

    expandTab.addEventListener("click", () => {
        applyState(false);
        localStorage.setItem(storageKey, "false");
    });
}

setupCollapsibleSidebar("leftSide", "toggleLeftSide", "expandLeftTab", "staticvoid_left_collapsed", "&laquo;", "&raquo;");
setupCollapsibleSidebar("rightSide", "toggleRightSide", "expandRightTab", "staticvoid_right_collapsed", "&raquo;", "&laquo;");

const scale = 20;
const board = document.getElementById('board');
const svg = document.getElementById('edges');
const SVG_NS = "http://www.w3.org/2000/svg";
const graphObjects = new Map();
let nextGraphObjectId = 0;

function registerGraphObject(object, prefix, requestedId = null) {
    const id = requestedId || `${prefix}-${++nextGraphObjectId}`;
    if (graphObjects.has(id)) {
        throw new Error(`Duplicate graph object ID: ${id}`);
    }
    const suffix = Number(String(id).match(/-(\d+)$/)?.[1] || 0);
    nextGraphObjectId = Math.max(nextGraphObjectId, suffix);
    object.id = id;
    graphObjects.set(id, object);
    return id;
}

function cloneTemplate(id) {
    const tpl = document.getElementById(id);
    if (!tpl) {
        throw new Error(`Missing HTML template: #${id}`);
    }
    return tpl.content.cloneNode(true);
}

function createRemoveButton(onRemove, label = "Remove") {
    const button = cloneTemplate("tpl-remove-button").firstElementChild;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onRemove();
    });
    return button;
}

function createRenameButton(onRename, label = "Rename") {
    const button = cloneTemplate("tpl-rename-button").firstElementChild;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onRename();
    });
    return button;
}

/* Inline Rename Helper (replaces browser prompt/alert dialogs) */
function startInlineRename(labelEl, currentName, onCommit) {
    if (!labelEl || labelEl.dataset.renaming === "true") return;
    labelEl.dataset.renaming = "true";

    const frag = cloneTemplate("tpl-inline-rename");
    const row = frag.querySelector(".inline-rename-row");
    const input = row.querySelector(".inline-rename-input");
    const okBtn = row.querySelector(".inline-rename-ok");
    const cancelBtn = row.querySelector(".inline-rename-cancel");

    input.value = currentName;
    labelEl.classList.add("is-renaming");
    labelEl.after(row);

    const stopPropagation = (e) => {
        e.preventDefault();
        e.stopPropagation();
    };
    row.addEventListener("click", stopPropagation);
    input.addEventListener("click", stopPropagation);

    const cleanup = () => {
        delete labelEl.dataset.renaming;
        row.remove();
        labelEl.classList.remove("is-renaming");
    };

    const submit = () => {
        const nextVal = input.value.trim();
        cleanup();
        if (nextVal && nextVal !== currentName) {
            onCommit(nextVal);
        }
    };

    okBtn.addEventListener("click", (e) => {
        stopPropagation(e);
        submit();
    });
    cancelBtn.addEventListener("click", (e) => {
        stopPropagation(e);
        cleanup();
    });
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            stopPropagation(e);
            submit();
        } else if (e.key === "Escape") {
            stopPropagation(e);
            cleanup();
        }
    });

    input.focus();
    input.select();
}

function snap(point) {
    return [
        Math.round(point[0] / scale) * scale,
        Math.round(point[1] / scale) * scale
    ];
}

/* ============================================================================
   VIEWPORT: zoom, scrolling and coordinate helpers
   The board is scaled with a CSS transform. #boardSizer takes the scaled size
   so the scroll container's scrollbars match what is on screen. Everything
   below works in "board space" (unzoomed px), so zoom never leaks into the
   rest of the editor.
   ============================================================================ */
const viewport = document.getElementById('viewport');
const boardSizer = document.getElementById('boardSizer');
const zoomLabel = document.getElementById('zoomLabel');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 3;
const ZOOM_LEVELS = [0.25, 0.4, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const WHEEL_ZOOM_SPEED = 0.0015;
const SPAWN_JITTER = 60;       // how far (px) a new node may land from the viewport center
const DRAG_THRESHOLD = 3;      // screen px a press must travel before it counts as a drag
const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

let zoom = 1;

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

// Screen position -> board position
function clientToBoard(clientX, clientY) {
    const rect = board.getBoundingClientRect();
    return [(clientX - rect.left) / zoom, (clientY - rect.top) / zoom];
}

// An item's box in board space (read from its style, so it ignores zoom and transforms)
function getBoardBox(el) {
    return {
        left: Number.parseFloat(el.style.left) || 0,
        top: Number.parseFloat(el.style.top) || 0,
        width: el.offsetWidth,
        height: el.offsetHeight
    };
}

// The part of the board currently scrolled into view, in board space
function getVisibleBoardBox() {
    const left = viewport.scrollLeft / zoom;
    const top = viewport.scrollTop / zoom;
    const right = Math.min(board.offsetWidth, (viewport.scrollLeft + viewport.clientWidth) / zoom);
    const bottom = Math.min(board.offsetHeight, (viewport.scrollTop + viewport.clientHeight) / zoom);
    return {
        left,
        top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top)
    };
}

function applyZoom() {
    board.style.transform = `scale(${zoom})`;
    boardSizer.style.width = `${board.offsetWidth * zoom}px`;
    boardSizer.style.height = `${board.offsetHeight * zoom}px`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    zoomOutBtn.disabled = zoom <= ZOOM_MIN + 0.001;
    zoomInBtn.disabled = zoom >= ZOOM_MAX - 0.001;
}

// Zooms while keeping the board point under (anchorX, anchorY) - screen coords,
// defaulting to the center of the viewport - fixed on screen.
function setZoom(next, anchorX = null, anchorY = null) {
    next = clamp(Math.round(next * 1000) / 1000, ZOOM_MIN, ZOOM_MAX);
    if (next === zoom) return;

    const rect = viewport.getBoundingClientRect();
    const offsetX = anchorX === null ? viewport.clientWidth / 2 : anchorX - rect.left;
    const offsetY = anchorY === null ? viewport.clientHeight / 2 : anchorY - rect.top;
    const boardX = (viewport.scrollLeft + offsetX) / zoom;
    const boardY = (viewport.scrollTop + offsetY) / zoom;

    zoom = next;
    applyZoom();
    viewport.scrollLeft = boardX * zoom - offsetX;
    viewport.scrollTop = boardY * zoom - offsetY;
}

function stepZoom(direction) {
    const epsilon = 0.001;
    const next = direction > 0
        ? ZOOM_LEVELS.find(level => level > zoom + epsilon)
        : [...ZOOM_LEVELS].reverse().find(level => level < zoom - epsilon);
    if (next !== undefined) setZoom(next);
}

viewport.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();                       // also stops the browser's own page zoom
    if (board.querySelector('.is-dragging')) return;   // zooming mid-drag would move things under the cursor

    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 33;       // lines -> px
    else if (e.deltaMode === 2) delta *= 400; // pages -> px
    delta = clamp(delta, -100, 100);
    setZoom(zoom * Math.exp(-delta * WHEEL_ZOOM_SPEED), e.clientX, e.clientY);
}, { passive: false });

zoomInBtn.addEventListener('click', () => stepZoom(1));
zoomOutBtn.addEventListener('click', () => stepZoom(-1));
zoomLabel.addEventListener('click', () => setZoom(1));
applyZoom();

/* ============================================================================
   DRAGGING
   makeDraggable() is the low-level gesture: press, move past a small
   threshold, release. It reports movement in board space, measured from where
   the press started, so zoom and scrolling never cause drift.

   makeItemDraggable() builds on it for nodes and NOT tiles. It moves the whole
   selection together, and carries each connected arrow's waypoints along with
   the nodes so arrows keep their shape instead of stretching across the board.
   ============================================================================ */
function makeDraggable(el, { onStart = null, onMove = null, onEnd = null } = {}) {
    if (!el) return;

    let active = false;
    let activePointerId = null;
    let moved = false;
    let origin = null;

    el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || active) return;
        e.stopPropagation();

        active = true;
        activePointerId = e.pointerId;
        moved = false;
        origin = {
            x: e.clientX,
            y: e.clientY,
            scrollX: viewport.scrollLeft,
            scrollY: viewport.scrollTop
        };

        el.dataset.hasMoved = "false";
        el.classList.add('is-dragging');
        el.setPointerCapture(e.pointerId);
        if (onStart) onStart(e);
    });

    el.addEventListener('pointermove', (e) => {
        if (!active || e.pointerId !== activePointerId) return;

        if (!moved) {
            if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) <= DRAG_THRESHOLD) return;
            moved = true;
            el.dataset.hasMoved = "true";
        }

        // Scrolling mid-drag counts as movement too, so the item stays under the cursor
        const dx = (e.clientX - origin.x + viewport.scrollLeft - origin.scrollX) / zoom;
        const dy = (e.clientY - origin.y + viewport.scrollTop - origin.scrollY) / zoom;
        if (onMove) onMove(dx, dy, e);
    });

    const finish = (e) => {
        if (!active || e.pointerId !== activePointerId) return;

        const wasMoved = moved;
        active = false;
        activePointerId = null;
        moved = false;
        origin = null;

        el.classList.remove('is-dragging');
        if (el.hasPointerCapture(e.pointerId)) {
            el.releasePointerCapture(e.pointerId);
        }
        if (onEnd) onEnd(wasMoved, e);
    };

    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
}

/* ---- Selection (Nodes and NOT tiles) ---- */
const selection = new Set();

function isSelectable(object) {
    return object instanceof Node || object instanceof NotBlock;
}

// Shift (or Cmd on Mac / Ctrl elsewhere) adds to or toggles the selection
function isAdditiveEvent(e) {
    return e.shiftKey || (IS_MAC ? e.metaKey : e.ctrlKey);
}

function setSelected(item, selected) {
    if (selected) selection.add(item);
    else selection.delete(item);
    item.el.classList.toggle('selected', selected);
}

function clearSelection() {
    for (const item of [...selection]) {
        setSelected(item, false);
    }
}

/* ---- Group drag ---- */
function beginGroupDrag(items) {
    const members = items.map(item => ({ item, ...getBoardBox(item.el) }));
    const movingNodeIds = new Set(items.filter(item => item instanceof Node).map(item => item.id));

    // Snapshot every arrow touching a moving node, so each move is computed
    // from the original waypoints rather than accumulating snapped steps.
    const arrows = [];
    for (const object of graphObjects.values()) {
        if (!(object instanceof Arrow)) continue;
        const startMoves = movingNodeIds.has(object.startNodeId);
        const endMoves = movingNodeIds.has(object.endNodeId);
        if (startMoves || endMoves) {
            arrows.push({
                arrow: object,
                startMoves,
                endMoves,
                base: object.waypoints.map(waypoint => [...waypoint])
            });
        }
    }

    // How far the group can travel before something would leave the board
    const boardWidth = board.offsetWidth;
    const boardHeight = board.offsetHeight;
    const bounds = {
        minDx: Math.min(0, Math.max(...members.map(m => -m.left))),
        maxDx: Math.max(0, Math.min(...members.map(m => boardWidth - m.width - m.left))),
        minDy: Math.min(0, Math.max(...members.map(m => -m.top))),
        maxDy: Math.max(0, Math.min(...members.map(m => boardHeight - m.height - m.top)))
    };

    return { members, arrows, bounds, delta: [0, 0] };
}

// Waypoints between two nodes follow them like a rubber band:
//  - both ends move  -> waypoints move rigidly with them (shape is preserved)
//  - one end moves   -> waypoints move by a share that fades from 100% at the
//                       moving node to 0% at the fixed one, so the route
//                       stretches smoothly instead of tangling around old points
function dragArrowAlong({ arrow, startMoves, endMoves, base }, delta) {
    const count = base.length;
    arrow.setWaypoints(base.map(([x, y], index) => {
        const t = (index + 1) / (count + 1);   // 0 at the start node, 1 at the end node
        const follow = (startMoves ? 1 - t : 0) + (endMoves ? t : 0);
        return [x + delta[0] * follow, y + delta[1] * follow];
    }));
}

function moveGroup(drag, dx, dy) {
    const [snappedX, snappedY] = snap([dx, dy]);
    const delta = [
        clamp(snappedX, drag.bounds.minDx, drag.bounds.maxDx),
        clamp(snappedY, drag.bounds.minDy, drag.bounds.maxDy)
    ];
    if (delta[0] === drag.delta[0] && delta[1] === drag.delta[1]) return;
    drag.delta = delta;

    for (const member of drag.members) {
        member.item.el.style.left = `${member.left + delta[0]}px`;
        member.item.el.style.top = `${member.top + delta[1]}px`;
    }
    for (const entry of drag.arrows) {
        dragArrowAlong(entry, delta);
    }
    for (const member of drag.members) {
        if (member.item instanceof NotBlock) member.item.updatePreview();
    }
}

function endGroupDrag(drag) {
    // Dropping a NOT tile onto a trigger docks (and removes) it
    for (const member of [...drag.members]) {
        if (member.item instanceof NotBlock) member.item.dropOnTrigger();
    }
}

function makeItemDraggable(item) {
    let drag = null;
    let deselectOnRelease = false;

    makeDraggable(item.el, {
        onStart(e) {
            deselectOnRelease = false;
            if (isAdditiveEvent(e)) {
                // Already selected: wait for release, so dragging still moves the group
                if (selection.has(item)) deselectOnRelease = true;
                else setSelected(item, true);
            } else if (!selection.has(item)) {
                clearSelection();
            }
            drag = beginGroupDrag(selection.has(item) ? [...selection] : [item]);
        },
        onMove(dx, dy) {
            if (drag) moveGroup(drag, dx, dy);
        },
        onEnd(wasMoved) {
            if (wasMoved && drag) endGroupDrag(drag);
            else if (deselectOnRelease) setSelected(item, false);
            drag = null;
        }
    });
}

/* ---- Marquee: drag on empty board to select everything it touches ---- */
function initializeMarqueeSelection() {
    let marquee = null;

    board.addEventListener('pointerdown', (e) => {
        // Touch keeps scrolling the board instead
        if (e.button !== 0 || e.target !== board || e.pointerType === 'touch') return;

        if (!isAdditiveEvent(e)) clearSelection();

        const box = document.createElement('div');
        box.className = 'marquee';
        board.append(box);
        board.setPointerCapture(e.pointerId);
        marquee = {
            box,
            pointerId: e.pointerId,
            origin: clientToBoard(e.clientX, e.clientY),
            kept: new Set(selection)
        };
    });

    board.addEventListener('pointermove', (e) => {
        if (!marquee || e.pointerId !== marquee.pointerId) return;

        const [x, y] = clientToBoard(e.clientX, e.clientY);
        const [originX, originY] = marquee.origin;
        const rect = {
            left: Math.min(originX, x),
            top: Math.min(originY, y),
            width: Math.abs(x - originX),
            height: Math.abs(y - originY)
        };
        Object.assign(marquee.box.style, {
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`
        });

        for (const object of graphObjects.values()) {
            if (!isSelectable(object)) continue;
            const itemBox = getBoardBox(object.el);
            const touching =
                itemBox.left < rect.left + rect.width && itemBox.left + itemBox.width > rect.left &&
                itemBox.top < rect.top + rect.height && itemBox.top + itemBox.height > rect.top;
            setSelected(object, touching || marquee.kept.has(object));
        }
    });

    const endMarquee = (e) => {
        if (!marquee || e.pointerId !== marquee.pointerId) return;
        marquee.box.remove();
        if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
        marquee = null;
    };
    board.addEventListener('pointerup', endMarquee);
    board.addEventListener('pointercancel', endMarquee);

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || selection.size === 0) return;
        if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true']")) return;
        clearSelection();
    });
}

initializeMarqueeSelection();

class Arrow {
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

    getCompiledWaypoints() {
        const startNode = graphObjects.get(this.startNodeId);
        const endNode = graphObjects.get(this.endNodeId);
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
            this.hitPath.addEventListener("click", (e) => {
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
        if (index >= 0 && index < this.waypoints.length) {
            const [circle] = this.dragElements.splice(index, 1);
            if (circle) circle.remove();
            this.waypoints.splice(index, 1);
            this.compilePoints();
            this.drawArrow();
        }
    }

    remove() {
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

function updateArrowsForNode(nodeId) {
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
class NotBlock {
    // 60x60 box. The inner edge (right side) is notched to match the pointed
    // end of a trigger node; the outer corners are bevelled like the triggers.
    static TAB_PATH = "M 12 0 H 60 L 30 30 L 60 60 H 12 L 0 48 V 12 Z";
    static REACH_X = 70;  // how far (px) from a trigger's ends a drop still docks
    static REACH_Y = 30;  // how far (px) above/below a trigger a drop still docks

    static spawn() {
        return new NotBlock();
    }

    static ensureGlossDef() {
        if (document.getElementById("notTabGlossDefs")) return;
        const defs = Arrow.createSvgEl("svg", {
            id: "notTabGlossDefs",
            width: 0,
            height: 0,
            "aria-hidden": "true"
        });
        defs.style.position = "absolute";
        const gradient = Arrow.createSvgEl("linearGradient", {
            id: "notTabGloss",
            x1: 0, y1: 0, x2: 0, y2: 1
        });
        gradient.append(
            Arrow.createSvgEl("stop", { offset: "0", "stop-color": "#fff", "stop-opacity": 0.4 }),
            Arrow.createSvgEl("stop", { offset: "0.35", "stop-color": "#fff", "stop-opacity": 0.1 }),
            Arrow.createSvgEl("stop", { offset: "0.7", "stop-color": "#fff", "stop-opacity": 0 })
        );
        const container = Arrow.createSvgEl("defs");
        container.append(gradient);
        defs.append(container);
        document.body.append(defs);
    }

    // Builds the SVG tab for the given side ("left" | "right").
    static createTab(side, ghost = false) {
        NotBlock.ensureGlossDef();
        const mirrored = side === "right";
        const tab = Arrow.createSvgEl("svg", {
            class: `not-tab ${side}${ghost ? " ghost" : ""}`,
            viewBox: "0 0 60 60",
            width: 60,
            height: 60
        });

        const group = Arrow.createSvgEl("g");
        if (mirrored) group.setAttribute("transform", "translate(60 0) scale(-1 1)");
        group.append(
            Arrow.createSvgEl("path", { class: "not-tab-shape", d: NotBlock.TAB_PATH }),
            Arrow.createSvgEl("path", {
                class: "not-tab-gloss",
                d: NotBlock.TAB_PATH,
                fill: "url(#notTabGloss)"
            })
        );

        const label = Arrow.createSvgEl("text", {
            class: "not-tab-label",
            x: mirrored ? 44 : 16,
            y: 31,
            dy: "0.36em"
        });
        label.textContent = "!";

        if (!ghost) {
            const title = Arrow.createSvgEl("title");
            title.textContent = "NOT (!) - double-click or right-click to remove";
            tab.append(title);
        }
        tab.append(group, label);
        return tab;
    }

    // Finds the nearest not-yet-inverted trigger whose side the block is touching.
    static findDropTarget(blockEl) {
        const b = blockEl.getBoundingClientRect();
        const bx = b.left + b.width / 2;
        const by = b.top + b.height / 2;

        let best = null;
        let bestDist = Infinity;
        for (const obj of graphObjects.values()) {
            if (!(obj instanceof Node) || obj.data.type !== "trigger" || obj.isInverted) continue;

            const r = obj.el.getBoundingClientRect();
            // Reach is defined in board px, but the rects above are on screen
            const reachX = NotBlock.REACH_X * zoom;
            const reachY = NotBlock.REACH_Y * zoom;
            if (
                bx < r.left - reachX || bx > r.right + reachX ||
                by < r.top - reachY || by > r.bottom + reachY
            ) continue;

            const side = bx < r.left + r.width / 2 ? "left" : "right";
            const edgeX = side === "left" ? r.left : r.right;
            const dist = Math.hypot(bx - edgeX, by - (r.top + r.height / 2));
            if (dist < bestDist) {
                bestDist = dist;
                best = { node: obj, side };
            }
        }
        return best;
    }

    constructor(position = null, id = null) {
        registerGraphObject(this, "not-block", id);
        this.preview = null;

        this.el = document.createElement("div");
        this.el.className = "not-tile";
        this.el.textContent = "!";
        this.el.title = "NOT block - drag onto the side of a trigger. Right-click to delete.";

        const [x, y] = position ? snap(position) : Node.spawnPosition(60, 60);
        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;
        board.appendChild(this.el);

        makeItemDraggable(this);

        this.el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.remove();
        });
    }

    updatePreview() {
        const hit = NotBlock.findDropTarget(this.el);
        const same = hit && this.preview &&
            hit.node === this.preview.node && hit.side === this.preview.side;
        if (same) return;

        this.clearPreview();
        if (hit) {
            hit.node.showNotPreview(hit.side);
            this.preview = hit;
            this.el.classList.add("over-target");
        }
    }

    clearPreview() {
        this.el.classList.remove("over-target");
        if (this.preview) {
            this.preview.node.clearNotPreview();
            this.preview = null;
        }
    }

    dropOnTrigger() {
        this.clearPreview();
        const hit = NotBlock.findDropTarget(this.el);
        if (hit) {
            hit.node.setNot(hit.side);
            this.remove();
        }
    }

    remove() {
        this.clearPreview();
        selection.delete(this);
        this.el.remove();
        graphObjects.delete(this.id);
    }
}

class Node {
    static draftNodeId = null;

    constructor(data, position = null, id = null) {
        this.id = registerGraphObject(this, "node", id);
        this.data = data;
        this.draft = false;
        this.notSide = null;        // "left" | "right" | null - side the NOT tab is docked on
        this.notTabEl = null;
        this.notPreviewEl = null;
        this.createElement(data.className);
        if (position) this.moveToBoardPos(position[0], position[1]);
        if (!data.nodeEls) data.nodeEls = [];
        data.nodeEls.push(this);
    }

    get name() {
        return this.data.name;
    }

    get isInverted() {
        return this.data.type === "trigger" && this.notSide !== null;
    }

    // Docks a NOT tab on the given side, or removes it when side is null.
    setNot(side) {
        if (this.data.type !== "trigger") return;
        this.clearNotPreview();
        if (this.notTabEl) {
            this.notTabEl.remove();
            this.notTabEl = null;
        }
        this.notSide = side || null;
        if (!this.notSide) return;

        const tab = NotBlock.createTab(this.notSide);
        tab.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            this.setNot(null);
        });
        tab.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.setNot(null);
        });
        this.notTabEl = tab;
        this.el.append(tab);
    }

    showNotPreview(side) {
        this.clearNotPreview();
        this.notPreviewEl = NotBlock.createTab(side, true);
        this.el.append(this.notPreviewEl);
    }

    clearNotPreview() {
        if (this.notPreviewEl) {
            this.notPreviewEl.remove();
            this.notPreviewEl = null;
        }
    }

    refreshLabel() {
        this.el.innerText = this.name;
        this.el.style.width = "max-content";
        const naturalWidth = this.el.offsetWidth;
        let gridUnits = Math.ceil(naturalWidth / scale);
        if (gridUnits % 2 !== 0) gridUnits += 1;
        gridUnits = Math.max(2, gridUnits);
        this.el.style.width = `${gridUnits * scale}px`;
        // Setting innerText above wipes child elements, so put the NOT tab back.
        if (this.notTabEl) this.el.append(this.notTabEl);
        updateArrowsForNode(this.id);
    }
    
    moveToBoardPos(targetLeft, targetTop) {
        const [x, y] = snap([targetLeft, targetTop]);

        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;
    }

    static canConnect(sourceNode, targetNode) {
        if (sourceNode.id === targetNode.id) return false;
        const srcType = sourceNode.data.type;
        const dstType = targetNode.data.type;

        if (srcType === "state" && dstType === "state") return false;
        return true;
    }

    createElement(className) {
        this.el = cloneTemplate("tpl-node").firstElementChild;
        this.el.classList.add(...className.split(/\s+/), "node-load");

        this.el.style.left = "0px";
        this.el.style.top = "0px";

        board.appendChild(this.el);
        this.refreshLabel();

        // Appear in the part of the board that is currently scrolled into view
        const [x, y] = Node.spawnPosition(this.el.offsetWidth, this.el.offsetHeight);
        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;

        setTimeout(() => this.el.classList.remove("node-load"), 300);

        makeItemDraggable(this);

        // Double-click a Trigger node on the board to toggle its NOT tab
        this.el.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (this.data.type === "trigger") {
                this.setNot(this.isInverted ? null : "left");
            }
        });

        this.el.addEventListener("pointerup", (e) => {
            e.stopPropagation();

            // A modifier-click only edits the selection; it never starts or finishes an edge
            if (e.button !== 0 || isAdditiveEvent(e)) return;

            if (this.el.dataset.hasMoved === "false") {
                if (Node.draftNodeId !== null) {
                    const otherNode = graphObjects.get(Node.draftNodeId);

                    if (!otherNode) {
                        Node.draftNodeId = null;
                        return;
                    }

                    this.draft = false;
                    otherNode.draft = false;
                    otherNode.el.classList.remove("pulse");
                    Node.draftNodeId = null;

                    if (Node.canConnect(otherNode, this)) {
                        const arrow = new Arrow(otherNode.id, [], this.id);
                        arrow.drawArrow();
                    }
                } else {
                    this.el.classList.toggle("pulse");
                    this.draft = !this.draft;
                    Node.draftNodeId = this.id;
                }
            }
        });

        this.el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            this.remove();
        });
    }

    remove() {
        if (Node.draftNodeId === this.id) {
            Node.draftNodeId = null;
        }

        this.el.classList.remove("pulse");
        selection.delete(this);

        for (const object of [...graphObjects.values()]) {
            if (
                object instanceof Arrow &&
                (object.startNodeId === this.id || object.endNodeId === this.id)
            ) {
                object.remove();
            }
        }

        this.el.remove();
        graphObjects.delete(this.id);

        if (this.data.nodeEls) {
            const idx = this.data.nodeEls.indexOf(this);
            if (idx !== -1) this.data.nodeEls.splice(idx, 1);
        }
    }

    // Near the center of whatever part of the board is scrolled into view, with a
    // little jitter so several spawns in a row do not sit exactly on top of each other.
    static spawnPosition(width = 0, height = 0) {
        const view = getVisibleBoardBox();
        const jitter = () => (Math.random() * 2 - 1) * SPAWN_JITTER;

        const minX = view.left + scale;
        const minY = view.top + scale;
        const maxX = Math.max(minX, view.left + view.width - width - scale);
        const maxY = Math.max(minY, view.top + view.height - height - scale);

        return snap([
            clamp(view.left + (view.width - width) / 2 + jitter(), minX, maxX),
            clamp(view.top + (view.height - height) / 2 + jitter(), minY, maxY)
        ]);
    }
}

/* ============================================================================
   FRC PROPERTY DEFINITIONS & CONTROL MODES (with in, in/s, cm, cm/s, rot, RPM)
   ============================================================================ */
const FRC_PROPERTY_TYPES = {
    "Control Mode": { inputType: "control_mode", unit: "" },
    "Setpoint / Value": { inputType: "mode_value", unit: "V" },
    "Distance (m)": { inputType: "number", unit: "m" },
    "Linear Vel (m/s)": { inputType: "number", unit: "m/s" },
    "Distance (cm)": { inputType: "number", unit: "cm" },
    "Linear Vel (cm/s)": { inputType: "number", unit: "cm/s" },
    "Distance (in)": { inputType: "number", unit: "in" },
    "Linear Vel (in/s)": { inputType: "number", unit: "in/s" },
    "Rotations (rot)": { inputType: "number", unit: "rot" },
    "Rotational Vel (rps)": { inputType: "number", unit: "rps" },
    "Angular Vel (RPM)": { inputType: "number", unit: "RPM" },
    "Angle (deg)": { inputType: "number", unit: "deg" },
    "Angular Vel (deg/s)": { inputType: "number", unit: "deg/s" },
    "Voltage (V)": { inputType: "number", unit: "V" },
    "Current (A)": { inputType: "number", unit: "A" },
    "Duty Cycle (-1..1)": { inputType: "number", unit: "%" },
    "Time / Debounce (s)": { inputType: "number", unit: "s" },
    "DIO / CAN ID": { inputType: "number", unit: "ID" },
    "Button / Enum": { inputType: "text", unit: "" },
    "Subsystem Link": { inputType: "subsystem_select", unit: "" }
};

/* ============================================================================
   CONTROL MODES CATALOG
   ============================================================================ */
const CONTROL_MODES = {
    "NEUTRAL": { label: "Neutral (Coast/Brake)", category: "neutral", disabled: true },
    "DUTY_CYCLE": { label: "Duty Cycle", category: "duty", disabled: false },
    "VOLTAGE": { label: "Voltage", category: "voltage", disabled: false },
    "TORQUE_CURRENT_FOC": { label: "Current (TorqueCurrentFOC)", category: "current", disabled: false },
    "VELOCITY_VOLTAGE": { label: "Velocity (Voltage)", category: "velocity", disabled: false },
    "VELOCITY_TORQUE_CURRENT_FOC": { label: "Velocity (TorqueCurrentFOC)", category: "velocity", disabled: false },
    "VELOCITY_TRAPEZOIDAL": { label: "Velocity Trapezoidal (MotionMagic)", category: "velocity", disabled: false },
    "VELOCITY_TRAPEZOIDAL_FOC": { label: "Velocity Trapezoidal FOC", category: "velocity", disabled: false },
    "VELOCITY_EXPONENTIAL": { label: "Velocity Exponential", category: "velocity", disabled: false },
    "VELOCITY_EXPONENTIAL_FOC": { label: "Velocity Exponential FOC", category: "velocity", disabled: false },
    "POSITION_VOLTAGE": { label: "Position (Voltage)", category: "position", disabled: false },
    "POSITION_TORQUE_CURRENT_FOC": { label: "Position (TorqueCurrentFOC)", category: "position", disabled: false },
    "POSITION_TRAPEZOIDAL": { label: "Position Trapezoidal (MotionMagic)", category: "position", disabled: false },
    "POSITION_TRAPEZOIDAL_FOC": { label: "Position Trapezoidal FOC", category: "position", disabled: false },
    "POSITION_EXPONENTIAL": { label: "Position Exponential (MotionMagicExpo)", category: "position", disabled: false },
    "POSITION_EXPONENTIAL_FOC": { label: "Position Exponential FOC", category: "position", disabled: false }
};

const UNIT_BASIS_MAP = {
    "m":       { pos: "m",   vel: "m/s" },
    "cm":      { pos: "cm",  vel: "cm/s" },
    "in":      { pos: "in",  vel: "in/s" },
    "rot":     { pos: "rot", vel: "rps" },
    "rot_rpm": { pos: "rot", vel: "RPM" },
    "deg":     { pos: "deg", vel: "deg/s" }
};

function getControlModeUnit(modeKey, unitBasis = "rot") {
    const mode = CONTROL_MODES[modeKey] || CONTROL_MODES["VOLTAGE"];
    const basis = UNIT_BASIS_MAP[unitBasis] || UNIT_BASIS_MAP["rot"];
    switch (mode.category) {
        case "neutral":  return "";
        case "duty":     return "%";
        case "voltage":  return "V";
        case "current":  return "A";
        case "velocity": return basis.vel;
        case "position": return basis.pos;
        default:         return "";
    }
}

function getSubsystemPrimaryUnit(subsystemName) {
    if (!subsystemName) return "rot";
    const sub = SubsystemData.subsystems.get(toSpacedUpper(subsystemName));
    if (!sub) return "rot";

    const basis = UNIT_BASIS_MAP[sub.unitBasis || "rot"] || UNIT_BASIS_MAP["rot"];
    if (sub.attrs["Control Mode"]) {
        const usedCategories = new Set(
            sub.substates.map(st => CONTROL_MODES[st.values["Control Mode"]]?.category).filter(Boolean)
        );
        if (usedCategories.has("position")) return basis.pos;
        if (usedCategories.has("velocity")) return basis.vel;
        return basis.pos;
    }

    const units = Object.values(sub.attrs)
        .map(meta => meta.unit)
        .filter(u => u && u !== "");
    if (units.length === 0) return basis.pos;
    const motionUnits = ["m", "m/s", "cm", "cm/s", "in", "in/s", "rot", "rps", "RPM", "deg", "deg/s"];
    const positional = units.find(u => motionUnits.includes(u));
    return positional || units[0];
}

/* Reusable Inline "+ Prop" UI Builder for Subsystem & Trigger Cards */
function buildInlinePropAdder({ defaultTypeLabel, existingKeys, onConfirm, onCancel }) {
    const frag = cloneTemplate("tpl-inline-prop-adder");
    const container = frag.querySelector(".inline-prop-adder");
    const nameInput = container.querySelector(".inline-prop-name");
    const typeSelect = container.querySelector(".inline-prop-type");
    const confirmBtn = container.querySelector(".inline-prop-confirm");
    const cancelBtn = container.querySelector(".inline-prop-cancel");
    const errorEl = container.querySelector(".inline-prop-error");

    for (const [typeLabel, typeMeta] of Object.entries(FRC_PROPERTY_TYPES)) {
        const opt = new Option(
            typeMeta.unit ? `${typeMeta.unit} (${typeLabel.split(" ")[0]})` : typeLabel,
            typeLabel
        );
        typeSelect.append(opt);
    }
    if (defaultTypeLabel && FRC_PROPERTY_TYPES[defaultTypeLabel]) {
        typeSelect.value = defaultTypeLabel;
    }

    const showError = (msg) => {
        errorEl.textContent = msg;
        errorEl.classList.add("visible");
    };

    const submit = () => {
        const rawName = nameInput.value.trim();
        if (!rawName) {
            showError("Enter a property name.");
            nameInput.focus();
            return;
        }
        const duplicate = existingKeys().some(k => k.toLowerCase() === rawName.toLowerCase());
        if (duplicate) {
            showError(`"${rawName}" already exists.`);
            nameInput.focus();
            return;
        }
        onConfirm(rawName, typeSelect.value);
    };

    confirmBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        submit();
    });

    cancelBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        container.remove();
        if (onCancel) onCancel();
    });

    nameInput.addEventListener("input", () => {
        errorEl.classList.remove("visible");
    });

    nameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            submit();
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            container.remove();
            if (onCancel) onCancel();
        }
    });

    return { container, nameInput };
}

/* ============================================================================
   NAME FORMATTING HELPERS (Spaced Uppercase in UI, SCREAMING_CASE on Export)
   ============================================================================ */
function toSpacedUpper(s) {
    return String(s ?? "")
        .trim()
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ")
        .toUpperCase();
}

function toScreaming(s) {
    return toSpacedUpper(s).split(" ").filter(Boolean).join("_");
}

/* ============================================================================
   STATE DATA
   ============================================================================ */
class StateData {
    static states = new Map();
    static stateBlocks = document.getElementById("states");

    static addState() {
        const input = document.getElementById("stateName");
        try {
            new StateData(input.value);
            input.value = "";
        } catch (err) {
            showBanner(err.message);
        }
    }

    static refreshAll() {
        for (const value of StateData.states.values()) {
            value.renderSubsystemRows();
        }
    }

    constructor(name) {
        name = toSpacedUpper(name);
        if (name === "") throw new Error("State name cannot be empty.");
        if (StateData.states.has(name)) throw new Error(`State "${name}" already exists.`);

        this.name = name;
        this.type = "state";
        this.className = "state states node glass";
        this.nodeEls = [];
        this.substates = new Map();
        this.subsystemList = null;
        this.nameEl = null;
        this.createElement();
        StateData.states.set(name, this);
    }

    rename() {
        startInlineRename(this.nameEl, this.name, (nextRaw) => {
            const nextName = toSpacedUpper(nextRaw);
            if (nextName === "" || nextName === this.name) return;
            if (StateData.states.has(nextName)) {
                showBanner(`State "${nextName}" already exists.`);
                return;
            }

            StateData.states.delete(this.name);
            this.name = nextName;
            StateData.states.set(nextName, this);

            this.nameEl.innerText = "> " + this.name;
            for (const node of this.nodeEls) {
                node.refreshLabel();
            }
        });
    }

    createElement() {
        const body = cloneTemplate("tpl-card-expandable").firstElementChild;
        this.el = body;
        const div = body.querySelector(".card");
        div.classList.add("state", "states");

        const insert = body.querySelector(".insert");
        insert.title = "Add State to Board";
        insert.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (this.nodeEls.length === 0) new Node(this);
        };

        const titleGroup = body.querySelector(".card-title-group");
        this.nameEl = body.querySelector(".card-name");
        this.nameEl.innerText = "> " + this.name;

        titleGroup.prepend(
            createRemoveButton(() => this.remove(), `Remove state ${this.name}`),
            createRenameButton(() => this.rename(), `Rename state ${this.name}`)
        );

        const details = body.querySelector("details");
        this.subsystemList = cloneTemplate("tpl-subsystem-list").firstElementChild;
        details.append(this.subsystemList);
        this.renderSubsystemRows();
        StateData.stateBlocks.append(body);
    }

    remove() {
        for (const node of [...this.nodeEls]) {
            node.remove();
        }
        this.el.remove();
        StateData.states.delete(this.name);
    }

    renderSubsystemRows() {
        this.subsystemList.replaceChildren();
        for (const name of this.substates.keys()) {
            if (!SubsystemData.subsystems.has(name)) {
                this.substates.delete(name);
            }
        }

        for (const subsystem of SubsystemData.subsystems.values()) {
            if (subsystem.substates.length === 0) continue;

            const fragment = cloneTemplate("tpl-subsystem-row");
            const p = fragment.querySelector(".attr-row");
            const label = p.querySelector(".sub-label");
            const select = p.querySelector("select");

            for (const substate of subsystem.substates) {
                select.append(new Option(substate.name, substate.name));
            }

            const selected = this.substates.get(subsystem.name);
            if (subsystem.substates.some(substate => substate.name === selected)) {
                select.value = selected;
            } else {
                const firstSubstate = subsystem.substates[0].name;
                this.substates.set(subsystem.name, firstSubstate);
                select.value = firstSubstate;
            }

            select.addEventListener("change", () => {
                this.substates.set(subsystem.name, select.value);
            });

            label.innerText = subsystem.name + ":";
            this.subsystemList.append(fragment);
        }
    }
}

/* ============================================================================
   TRIGGER DATA (Full Property Editing like Subsystems + Templates + Linking)
   ============================================================================ */
class TriggerData {
    static triggers = new Map();
    static triggerBlocks = document.getElementById("triggers");
    static triggerProps = [];

    static TEMPLATES = [
        {
            label: "Controller Btn",
            name: "DRIVER BTN",
            attrs: {
                "Button": { inputType: "text", unit: "", default: "A" },
                "Debounce": { inputType: "number", unit: "s", default: "0.02" }
            }
        },
        {
            label: "Beam Break",
            name: "BEAM BREAK",
            attrs: {
                "DIO Port": { inputType: "number", unit: "ID", default: "0" }
            }
        },
        {
            label: "At Setpoint",
            name: "AT SETPOINT",
            attrs: {
                "Subsystem": { inputType: "subsystem_select", unit: "", default: "" },
                "Tolerance": { inputType: "number", unit: "m", default: "0.02", matchSubsystemUnit: true },
                "Hold Time": { inputType: "number", unit: "s", default: "0.1" }
            }
        },
        {
            label: "Current Spike",
            name: "CURRENT SPIKE",
            attrs: {
                "Threshold": { inputType: "number", unit: "A", default: "35" },
                "Debounce": { inputType: "number", unit: "s", default: "0.15" }
            }
        },
        {
            label: "Vision Target",
            name: "TAG ALIGNED",
            attrs: {
                "Max Dist": { inputType: "number", unit: "m", default: "2.5" },
                "Yaw Tol": { inputType: "number", unit: "deg", default: "2.0" }
            }
        },
        {
            label: "Timer Elapsed",
            name: "STATE TIMEOUT",
            attrs: {
                "Duration": { inputType: "number", unit: "s", default: "1.0" }
            }
        }
    ];

    static initTemplates() {
        const select = document.getElementById("triggerTemplateSelect");
        for (let i = 0; i < TriggerData.TEMPLATES.length; i++) {
            const tpl = TriggerData.TEMPLATES[i];
            select.append(new Option(tpl.label, i));
        }
        TriggerData.onTemplateSelectChange();
    }

    static onTemplateSelectChange() {
        const select = document.getElementById("triggerTemplateSelect");
        const nameInput = document.getElementById("triggerTemplateName");
        const tpl = TriggerData.TEMPLATES[Number(select.value)];
        if (tpl && nameInput) {
            nameInput.placeholder = toSpacedUpper(tpl.name);
        }
    }

    static spawnSelectedTemplate() {
        const select = document.getElementById("triggerTemplateSelect");
        const nameInput = document.getElementById("triggerTemplateName");
        const tpl = TriggerData.TEMPLATES[Number(select.value)];
        if (!tpl) return;

        let baseName = toSpacedUpper(nameInput.value);
        if (!baseName) {
            baseName = toSpacedUpper(tpl.name);
        }

        let uniqueName = baseName;
        let counter = 1;
        while (TriggerData.triggers.has(uniqueName)) {
            uniqueName = `${baseName} ${++counter}`;
        }
        const clonedAttrs = JSON.parse(JSON.stringify(tpl.attrs));
        new TriggerData(uniqueName, clonedAttrs);
        nameInput.value = "";
    }

    static refreshAllSubsystemLinks() {
        for (const trigger of TriggerData.triggers.values()) {
            trigger.syncSubsystemSelectors();
        }
    }

    static addTrigger() {
        const attrs = {};
        for (const prop of TriggerData.triggerProps) {
            const propName = prop.name.value.trim();
            if (propName) {
                const meta = FRC_PROPERTY_TYPES[prop.type.value];
                attrs[propName] = { inputType: meta.inputType, unit: meta.unit, default: "" };
            }
        }
        const input = document.getElementById("triggerName");
        try {
            new TriggerData(input.value, attrs);
            TriggerData.reset();
        } catch (err) {
            showBanner(err.message);
        }
    }

    static addTriggerProperty() {
        const container = cloneTemplate("tpl-property-row").firstElementChild;
        const name = container.querySelector("input");
        const select = container.querySelector("select");
        for (const type of Object.keys(FRC_PROPERTY_TYPES)) {
            select.append(new Option(type, type));
        }

        const prop = { name, type: select, container };
        const remove = createRemoveButton(() => {
            const index = TriggerData.triggerProps.indexOf(prop);
            if (index !== -1) TriggerData.triggerProps.splice(index, 1);
            container.remove();
        }, "Remove property");
        container.prepend(remove);
        document.getElementById("addTrigger").append(container);
        TriggerData.triggerProps.push(prop);
    }

    static reset() {
        document.getElementById("triggerName").value = "";
        for (const prop of TriggerData.triggerProps) {
            prop.container.remove();
        }
        TriggerData.triggerProps = [];
    }

    constructor(name, attrs = {}) {
        name = toSpacedUpper(name);
        if (name === "") throw new Error("Trigger name cannot be empty.");
        if (TriggerData.triggers.has(name)) throw new Error(`Trigger "${name}" already exists.`);

        this.name = name;
        this.type = "trigger";
        this.attrs = attrs;
        this.className = "trigger triggers node glass";
        this.nodeEls = [];
        this.nameEl = null;
        this.details = null;
        this.propsContainer = null;
        this.valuesContainer = null;
        this.subsystemSelectEl = null;
        this.toleranceBadgeEl = null;
        this.createElement();
        TriggerData.triggers.set(name, this);
    }

    rename() {
        startInlineRename(this.nameEl, this.name, (nextRaw) => {
            const nextName = toSpacedUpper(nextRaw);
            if (nextName === "" || nextName === this.name) return;
            if (TriggerData.triggers.has(nextName)) {
                showBanner(`Trigger "${nextName}" already exists.`);
                return;
            }

            TriggerData.triggers.delete(this.name);
            this.name = nextName;
            TriggerData.triggers.set(nextName, this);

            this.nameEl.innerText = "> " + this.name;
            for (const node of this.nodeEls) {
                node.refreshLabel();
            }
        });
    }

    syncSubsystemSelectors() {
        if (!this.subsystemSelectEl || !this.attrs["Subsystem"]) return;
        const subMeta = this.attrs["Subsystem"];
        const previousVal = toSpacedUpper(subMeta.value);
        const availableSubs = Array.from(SubsystemData.subsystems.keys());

        this.subsystemSelectEl.replaceChildren();
        if (availableSubs.length === 0) {
            this.subsystemSelectEl.append(new Option("(NONE)", ""));
            subMeta.value = "";
        } else {
            for (const subName of availableSubs) {
                this.subsystemSelectEl.append(new Option(subName, subName));
            }
            if (availableSubs.includes(previousVal)) {
                subMeta.value = previousVal;
                this.subsystemSelectEl.value = previousVal;
            } else {
                subMeta.value = availableSubs[0];
                this.subsystemSelectEl.value = availableSubs[0];
            }
        }
        this.updateMatchedToleranceUnit();
    }

    updateMatchedToleranceUnit() {
        const subName = this.attrs["Subsystem"]?.value || "";
        const matchedUnit = getSubsystemPrimaryUnit(subName);
        for (const meta of Object.values(this.attrs)) {
            if (meta.matchSubsystemUnit) {
                meta.unit = matchedUnit;
            }
        }
        if (this.toleranceBadgeEl) {
            this.toleranceBadgeEl.innerText = matchedUnit;
        }
    }

    createElement() {
        const body = cloneTemplate("tpl-card-expandable").firstElementChild;
        this.el = body;
        const div = body.querySelector(".card");
        div.classList.add("trigger", "triggers");

        const insert = body.querySelector(".insert");
        insert.title = "Spawn Trigger Instance on Board";
        insert.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            new Node(this);
        };

        const titleGroup = body.querySelector(".card-title-group");
        this.nameEl = body.querySelector(".card-name");
        this.nameEl.innerText = "> " + this.name;

        titleGroup.prepend(
            createRemoveButton(() => this.remove(), `Remove trigger ${this.name}`),
            createRenameButton(() => this.rename(), `Rename trigger ${this.name}`)
        );

        this.details = body.querySelector("details");

        // Property Manager (identical inline editing experience to Subsystems)
        this.propsContainer = cloneTemplate("tpl-prop-manager").firstElementChild;
        this.details.append(this.propsContainer);

        // Values / Inputs Container
        this.valuesContainer = cloneTemplate("tpl-substates-container").firstElementChild;
        this.details.append(this.valuesContainer);

        this.renderPropertiesManager();
        this.renderPropertyInputs();

        TriggerData.triggerBlocks.append(body);
    }

    renderPropertiesManager() {
        this.propsContainer.replaceChildren();

        const headerFrag = cloneTemplate("tpl-prop-manager-header");
        headerFrag.querySelector(".prop-header-title").textContent = "PROPERTIES";
        const addBtn = headerFrag.querySelector(".add-prop-btn");
        addBtn.title = "Add new property to this trigger";
        addBtn.onclick = () => this.openInlinePropertyAdder();
        this.propsContainer.append(headerFrag);

        const entries = Object.entries(this.attrs);
        if (entries.length === 0) {
            this.propsContainer.append(cloneTemplate("tpl-prop-empty"));
            return;
        }

        for (const [key, meta] of entries) {
            const rowFrag = cloneTemplate("tpl-prop-chip-row");
            const left = rowFrag.querySelector(".prop-chip-left");
            const label = rowFrag.querySelector(".prop-chip-label");
            const typeSelect = rowFrag.querySelector(".prop-chip-type");

            label.innerText = key;
            left.prepend(
                createRemoveButton(() => this.removeProperty(key), `Remove property ${key}`),
                createRenameButton(() => this.renameProperty(key, label), `Rename property ${key}`)
            );

            for (const [typeLabel, typeMeta] of Object.entries(FRC_PROPERTY_TYPES)) {
                const opt = new Option(
                    typeMeta.unit ? `${typeMeta.unit} (${typeLabel.split(" ")[0]})` : typeLabel,
                    typeLabel
                );
                if (typeMeta.inputType === meta.inputType && typeMeta.unit === meta.unit) {
                    opt.selected = true;
                }
                typeSelect.append(opt);
            }
            typeSelect.addEventListener("change", () => {
                const chosen = FRC_PROPERTY_TYPES[typeSelect.value];
                this.attrs[key] = {
                    ...meta,
                    inputType: chosen.inputType,
                    unit: chosen.unit,
                    matchSubsystemUnit: false
                };
                this.renderPropertyInputs();
            });

            this.propsContainer.append(rowFrag);
        }
    }

    openInlinePropertyAdder() {
        const existingAdder = this.propsContainer.querySelector(".inline-prop-adder");
        if (existingAdder) {
            existingAdder.querySelector(".inline-prop-name").focus();
            return;
        }

        const emptyHint = this.propsContainer.querySelector(".prop-empty-hint");
        if (emptyHint) emptyHint.classList.add("hidden");

        const { container, nameInput } = buildInlinePropAdder({
            defaultTypeLabel: "Time / Debounce (s)",
            existingKeys: () => Object.keys(this.attrs),
            onConfirm: (propName, chosenTypeLabel) => {
                const chosen = FRC_PROPERTY_TYPES[chosenTypeLabel] || { inputType: "number", unit: "s" };
                this.attrs[propName] = {
                    inputType: chosen.inputType,
                    unit: chosen.unit,
                    value: ""
                };
                this.renderPropertiesManager();
                this.renderPropertyInputs();
            },
            onCancel: () => {
                if (emptyHint && Object.keys(this.attrs).length === 0) {
                    emptyHint.classList.remove("hidden");
                }
            }
        });

        this.propsContainer.append(container);
        nameInput.focus();
    }

    renderPropertyInputs() {
        this.valuesContainer.replaceChildren();
        this.subsystemSelectEl = null;
        this.toleranceBadgeEl = null;

        for (const [key, meta] of Object.entries(this.attrs)) {
            const fragment = cloneTemplate("tpl-attr-row");
            const p = fragment.querySelector(".attr-row");
            const label = p.querySelector(".attr-label");
            const oldInput = p.querySelector("input");
            const controlsDiv = p.querySelector(".attr-controls");

            label.innerText = key + ":";

            if (meta.inputType === "subsystem_select") {
                const select = cloneTemplate("tpl-subsystem-select").firstElementChild;
                oldInput.replaceWith(select);
                this.subsystemSelectEl = select;

                select.addEventListener("change", () => {
                    meta.value = select.value;
                    this.updateMatchedToleranceUnit();
                });
            } else {
                oldInput.type = meta.inputType === "number" ? "number" : "text";
                if (meta.inputType === "number") oldInput.step = "any";
                const initialVal = meta.value !== undefined ? meta.value : (meta.default || "");
                oldInput.value = initialVal;
                meta.value = initialVal;
                oldInput.addEventListener("input", () => {
                    meta.value = oldInput.value;
                });
            }

            if (meta.unit || meta.matchSubsystemUnit) {
                const badge = cloneTemplate("tpl-unit-badge").firstElementChild;
                badge.innerText = meta.unit || "";
                if (meta.matchSubsystemUnit) {
                    this.toleranceBadgeEl = badge;
                }
                controlsDiv.append(badge);
            }

            this.valuesContainer.append(fragment);
        }

        if (this.subsystemSelectEl) {
            this.syncSubsystemSelectors();
        }
    }

    renameProperty(oldKey, labelEl) {
        startInlineRename(labelEl, oldKey, (rawNew) => {
            const newKey = rawNew.trim();
            if (!newKey || newKey === oldKey) return;
            if (this.attrs[newKey]) {
                showBanner(`Property "${newKey}" already exists.`);
                return;
            }

            const updatedAttrs = {};
            for (const [k, v] of Object.entries(this.attrs)) {
                updatedAttrs[k === oldKey ? newKey : k] = v;
            }
            this.attrs = updatedAttrs;
            this.renderPropertiesManager();
            this.renderPropertyInputs();
        });
    }

    removeProperty(key) {
        delete this.attrs[key];
        this.renderPropertiesManager();
        this.renderPropertyInputs();
    }

    remove() {
        for (const node of [...this.nodeEls]) {
            node.remove();
        }
        this.el.remove();
        TriggerData.triggers.delete(this.name);
    }
}

/* ============================================================================
   SUBSYSTEM DATA (Built-in & Custom Templates + Control Modes + Units)
   ============================================================================ */
class SubsystemData {
    static subsystems = new Map();
    static subsystemBlocks = document.getElementById("subsystems");
    static subsystemProps = [];

    static BUILTIN_TEMPLATES = [
        {
            label: "Elevator (m, m/s)",
            defaultName: "ELEVATOR",
            unitBasis: "m",
            custom: false,
            attrs: {
                "Control Mode": { inputType: "control_mode", unit: "" },
                "Position": { inputType: "mode_value", unit: "m" }
            },
            substates: [
                { name: "STOWED", values: { "Control Mode": "POSITION_TRAPEZOIDAL", "Position": "0.0" } },
                { name: "L1",     values: { "Control Mode": "POSITION_TRAPEZOIDAL", "Position": "0.35" } },
                { name: "L2",     values: { "Control Mode": "POSITION_TRAPEZOIDAL", "Position": "0.75" } },
                { name: "L3",     values: { "Control Mode": "POSITION_TRAPEZOIDAL", "Position": "1.20" } }
            ]
        },
        {
            label: "Arm / Pivot (deg)",
            defaultName: "ARM",
            unitBasis: "deg",
            custom: false,
            attrs: {
                "Control Mode": { inputType: "control_mode", unit: "" },
                "Position": { inputType: "mode_value", unit: "deg" }
            },
            substates: [
                { name: "STOWED", values: { "Control Mode": "POSITION_TRAPEZOIDAL", "Position": "0" } },
                { name: "SCORE",  values: { "Control Mode": "POSITION_TRAPEZOIDAL", "Position": "65" } }
            ]
        },
        {
            label: "Flywheel (rot, RPM)",
            defaultName: "FLYWHEEL",
            unitBasis: "rot_rpm",
            custom: false,
            attrs: {
                "Control Mode": { inputType: "control_mode", unit: "" },
                "Velocity": { inputType: "mode_value", unit: "RPM" }
            },
            substates: [
                { name: "OFF",   values: { "Control Mode": "NEUTRAL", "Velocity": "0" } },
                { name: "IDLE",  values: { "Control Mode": "VELOCITY_VOLTAGE", "Velocity": "1500" } },
                { name: "SHOOT", values: { "Control Mode": "VELOCITY_TORQUE_CURRENT_FOC", "Velocity": "4500" } }
            ]
        },
        {
            label: "Intake Roller (rot, RPM)",
            defaultName: "INTAKE",
            unitBasis: "rot_rpm",
            custom: false,
            attrs: {
                "Control Mode": { inputType: "control_mode", unit: "" },
                "Value": { inputType: "mode_value", unit: "V" }
            },
            substates: [
                { name: "OFF",     values: { "Control Mode": "NEUTRAL", "Value": "0" } },
                { name: "INTAKE",  values: { "Control Mode": "VOLTAGE", "Value": "8.0" } },
                { name: "OUTTAKE", values: { "Control Mode": "VOLTAGE", "Value": "-6.0" } }
            ]
        },
        {
            label: "Generic Subsystem",
            defaultName: "SUBSYSTEM",
            unitBasis: "rot",
            custom: false,
            attrs: {
                "Control Mode": { inputType: "control_mode", unit: "" },
                "Value": { inputType: "mode_value", unit: "V" }
            },
            substates: [
                { name: "OFF",    values: { "Control Mode": "NEUTRAL", "Value": "0" } },
                { name: "ACTIVE", values: { "Control Mode": "VOLTAGE", "Value": "6.0" } }
            ]
        }
    ];

    static templates = [];

    static loadCustomTemplatesFromStorage() {
        try {
            const raw = localStorage.getItem("staticvoid_subsystem_templates");
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    static saveCustomTemplatesToStorage() {
        try {
            const customOnly = SubsystemData.templates.filter(t => t.custom);
            localStorage.setItem("staticvoid_subsystem_templates", JSON.stringify(customOnly));
        } catch {
            // Ignore storage errors if private mode restricts localStorage
        }
    }

    static initTemplates() {
        const propTypeSelect = document.getElementById("newTplPropType");
        propTypeSelect.replaceChildren();
        for (const type of Object.keys(FRC_PROPERTY_TYPES)) {
            propTypeSelect.append(new Option(type, type));
        }
        propTypeSelect.value = "Setpoint / Value";

        SubsystemData.templates = [
            ...SubsystemData.BUILTIN_TEMPLATES,
            ...SubsystemData.loadCustomTemplatesFromStorage()
        ];
        SubsystemData.renderTemplateSelect(0);
    }

    static renderTemplateSelect(selectedIndex = 0) {
        const select = document.getElementById("subsystemTemplateSelect");
        select.replaceChildren();
        SubsystemData.templates.forEach((tpl, idx) => {
            const suffix = tpl.custom ? " [Custom]" : "";
            select.append(new Option(tpl.label + suffix, idx));
        });
        select.value = String(Math.min(selectedIndex, SubsystemData.templates.length - 1));
        SubsystemData.onTemplateSelectChange();
    }

    static onTemplateSelectChange() {
        const select = document.getElementById("subsystemTemplateSelect");
        const tpl = SubsystemData.templates[Number(select.value)];
        if (!tpl) return;

        document.getElementById("templateUnitBasis").value = tpl.unitBasis || "rot";
        document.getElementById("templateSubsystemName").placeholder = toSpacedUpper(tpl.defaultName || "SUBSYSTEM");
        const delBtn = document.getElementById("deleteSubTemplateBtn");
        delBtn.classList.toggle("visible", Boolean(tpl.custom));
    }

    static deleteSelectedTemplate() {
        const select = document.getElementById("subsystemTemplateSelect");
        const idx = Number(select.value);
        const tpl = SubsystemData.templates[idx];
        if (!tpl || !tpl.custom) return;

        SubsystemData.templates.splice(idx, 1);
        SubsystemData.saveCustomTemplatesToStorage();
        SubsystemData.renderTemplateSelect(0);
    }

    static createCustomTemplateFromBuilder() {
        const label = document.getElementById("newTplLabel").value.trim();
        const defaultName = toSpacedUpper(document.getElementById("newTplSubName").value.trim() || label || "CUSTOM SUB");
        const unitBasis = document.getElementById("newTplBasis").value || "m";
        const propName = document.getElementById("newTplPropName").value.trim() || "Position";
        const propTypeLabel = document.getElementById("newTplPropType").value;
        const propMeta = FRC_PROPERTY_TYPES[propTypeLabel] || { inputType: "mode_value", unit: "m" };

        const rawSubstates = document.getElementById("newTplSubstates").value
            .split(",")
            .map(s => toSpacedUpper(s))
            .filter(Boolean);
        const substateNames = rawSubstates.length > 0 ? rawSubstates : ["STOWED", "ACTIVE"];

        const attrs = {
            "Control Mode": { inputType: "control_mode", unit: "" },
            [propName]: { inputType: propMeta.inputType, unit: propMeta.unit }
        };

        const substates = substateNames.map((stName, i) => ({
            name: stName,
            values: {
                "Control Mode": i === 0 ? "NEUTRAL" : "POSITION_TRAPEZOIDAL",
                [propName]: "0"
            }
        }));

        const newTpl = {
            label: label || `${defaultName} (${unitBasis})`,
            defaultName,
            unitBasis,
            custom: true,
            attrs,
            substates
        };

        SubsystemData.templates.push(newTpl);
        SubsystemData.saveCustomTemplatesToStorage();
        SubsystemData.renderTemplateSelect(SubsystemData.templates.length - 1);

        document.getElementById("newTplLabel").value = "";
        document.getElementById("newTplSubName").value = "";
        showBanner(`Saved template "${newTpl.label}"`, true);
    }

    static spawnSelectedTemplate() {
        const select = document.getElementById("subsystemTemplateSelect");
        const tpl = SubsystemData.templates[Number(select.value)];
        if (!tpl) return;

        const nameInput = document.getElementById("templateSubsystemName");
        const basisSelect = document.getElementById("templateUnitBasis");
        const basis = basisSelect.value || tpl.unitBasis || "rot";

        let baseName = toSpacedUpper(nameInput.value);
        if (!baseName) {
            baseName = toSpacedUpper(tpl.defaultName || "SUBSYSTEM");
        }
        let uniqueName = baseName;
        let counter = 1;
        while (SubsystemData.subsystems.has(uniqueName)) {
            uniqueName = `${baseName} ${++counter}`;
        }

        const clonedAttrs = JSON.parse(JSON.stringify(tpl.attrs));
        const sub = new SubsystemData(uniqueName, clonedAttrs, false, basis);
        for (const st of tpl.substates) {
            sub.addSubstate(st.name, { ...st.values });
        }
        nameInput.value = "";
    }

    static addSubsystem() {
        const attrs = {};
        for (const prop of SubsystemData.subsystemProps) {
            const propName = prop.name.value.trim();
            if (propName) {
                const meta = FRC_PROPERTY_TYPES[prop.type.value];
                attrs[propName] = { inputType: meta.inputType, unit: meta.unit };
            }
        }
        const input = document.getElementById("subsystemName");
        try {
            new SubsystemData(input.value, attrs, true, "rot");
            SubsystemData.reset();
        } catch (err) {
            showBanner(err.message);
        }
    }

    static addSubsystemProperty() {
        const container = cloneTemplate("tpl-property-row").firstElementChild;
        const name = container.querySelector("input");
        const select = container.querySelector("select");
        for (const type of Object.keys(FRC_PROPERTY_TYPES)) {
            select.append(new Option(type, type));
        }

        const prop = { name, type: select, container };
        const remove = createRemoveButton(() => {
            const index = SubsystemData.subsystemProps.indexOf(prop);
            if (index !== -1) SubsystemData.subsystemProps.splice(index, 1);
            container.remove();
        }, "Remove property");
        container.prepend(remove);
        document.getElementById("addSubsystem").append(container);
        SubsystemData.subsystemProps.push(prop);
    }

    static reset() {
        document.getElementById("subsystemName").value = "";
        for (const prop of SubsystemData.subsystemProps) {
            prop.container.remove();
        }
        SubsystemData.subsystemProps = [];
    }

    constructor(name, attrs = {}, addDefaultSubstate = true, unitBasis = "rot") {
        name = toSpacedUpper(name);
        if (name === "") throw new Error("Subsystem name cannot be empty.");
        if (SubsystemData.subsystems.has(name)) throw new Error(`Subsystem "${name}" already exists.`);

        this.name = name;
        this.type = "subsystem";
        this.unitBasis = unitBasis;
        this.attrs = attrs;
        this.substates = [];
        this.details = null;
        this.propsContainer = null;
        this.substatesContainer = null;
        this.nameEl = null;
        this.createElement();
        SubsystemData.subsystems.set(name, this);
        if (addDefaultSubstate) {
            this.addSubstate("DEFAULT");
        }
        TriggerData.refreshAllSubsystemLinks();
    }

    saveAsTemplate() {
        const label = `${this.name} (${this.unitBasis})`;
        const tpl = {
            label,
            defaultName: this.name,
            unitBasis: this.unitBasis || "rot",
            custom: true,
            attrs: JSON.parse(JSON.stringify(this.attrs)),
            substates: this.substates.map(st => ({
                name: st.name,
                values: { ...st.values }
            }))
        };

        SubsystemData.templates.push(tpl);
        SubsystemData.saveCustomTemplatesToStorage();
        SubsystemData.renderTemplateSelect(SubsystemData.templates.length - 1);
        showBanner(`Saved "${label}" to templates`, true);
    }

    rename() {
        startInlineRename(this.nameEl, this.name, (nextRaw) => {
            const nextName = toSpacedUpper(nextRaw);
            if (nextName === "" || nextName === this.name) return;
            if (SubsystemData.subsystems.has(nextName)) {
                showBanner(`Subsystem "${nextName}" already exists.`);
                return;
            }

            const oldName = this.name;
            SubsystemData.subsystems.delete(oldName);
            this.name = nextName;
            SubsystemData.subsystems.set(nextName, this);

            for (const state of StateData.states.values()) {
                if (state.substates.has(oldName)) {
                    const chosen = state.substates.get(oldName);
                    state.substates.delete(oldName);
                    state.substates.set(nextName, chosen);
                }
            }

            for (const trigger of TriggerData.triggers.values()) {
                if (trigger.attrs["Subsystem"]?.value === oldName) {
                    trigger.attrs["Subsystem"].value = nextName;
                }
            }

            this.nameEl.innerText = "> " + this.name;
            StateData.refreshAll();
            TriggerData.refreshAllSubsystemLinks();
        });
    }

    createElement() {
        const body = cloneTemplate("tpl-card-expandable").firstElementChild;
        this.el = body;
        const div = body.querySelector(".card");
        div.classList.add("subsystem", "subsystems");
        body.querySelector(".insert").remove();

        const titleGroup = body.querySelector(".card-title-group");
        this.nameEl = body.querySelector(".card-name");
        this.nameEl.innerText = "> " + this.name;

        const saveTplBtn = cloneTemplate("tpl-save-template-button").firstElementChild;
        saveTplBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.saveAsTemplate();
        });

        titleGroup.prepend(
            createRemoveButton(() => this.remove(), `Remove subsystem ${this.name}`),
            createRenameButton(() => this.rename(), `Rename subsystem ${this.name}`),
            saveTplBtn
        );

        this.details = body.querySelector("details");

        // Properties Management Section
        this.propsContainer = cloneTemplate("tpl-prop-manager").firstElementChild;
        this.details.append(this.propsContainer);
        this.renderPropertiesManager();

        // Add Substate Row
        const addRow = cloneTemplate("tpl-substate-add");
        const nameInput = addRow.querySelector(".substate-input");
        addRow.querySelector(".add-substate").onclick = () => {
            try {
                this.addSubstate(nameInput.value);
                nameInput.value = "";
            } catch (err) {
                showBanner(err.message);
            }
        };
        this.details.append(addRow);

        // Substates Container
        this.substatesContainer = cloneTemplate("tpl-substates-container").firstElementChild;
        this.details.append(this.substatesContainer);

        SubsystemData.subsystemBlocks.append(body);
    }

    renderPropertiesManager() {
        this.propsContainer.replaceChildren();

        const basisFrag = cloneTemplate("tpl-unit-basis-row");
        const basisSelect = basisFrag.querySelector(".unit-basis-select");
        basisSelect.value = this.unitBasis || "rot";
        basisSelect.addEventListener("change", () => {
            this.unitBasis = basisSelect.value;
            this.rerenderAllSubstates();
            TriggerData.refreshAllSubsystemLinks();
        });
        this.propsContainer.append(basisFrag);

        const headerFrag = cloneTemplate("tpl-prop-manager-header");
        headerFrag.querySelector(".prop-header-title").textContent = "DOF / PROPERTIES";
        const addBtn = headerFrag.querySelector(".add-prop-btn");
        addBtn.title = "Add new property to this subsystem";
        addBtn.onclick = () => this.openInlinePropertyAdder();
        this.propsContainer.append(headerFrag);

        const entries = Object.entries(this.attrs);
        if (entries.length === 0) {
            this.propsContainer.append(cloneTemplate("tpl-prop-empty"));
            return;
        }

        for (const [key, meta] of entries) {
            const rowFrag = cloneTemplate("tpl-prop-chip-row");
            const left = rowFrag.querySelector(".prop-chip-left");
            const label = rowFrag.querySelector(".prop-chip-label");
            const typeSelect = rowFrag.querySelector(".prop-chip-type");

            label.innerText = key;
            left.prepend(
                createRemoveButton(() => this.removeProperty(key), `Remove property ${key}`),
                createRenameButton(() => this.renameProperty(key, label), `Rename property ${key}`)
            );

            for (const [typeLabel, typeMeta] of Object.entries(FRC_PROPERTY_TYPES)) {
                const opt = new Option(
                    typeMeta.unit ? `${typeMeta.unit} (${typeLabel.split(" ")[0]})` : typeLabel,
                    typeLabel
                );
                if (typeMeta.inputType === meta.inputType && (typeMeta.unit === meta.unit || meta.inputType === "mode_value")) {
                    opt.selected = true;
                }
                typeSelect.append(opt);
            }
            typeSelect.addEventListener("change", () => {
                const chosen = FRC_PROPERTY_TYPES[typeSelect.value];
                this.attrs[key] = { inputType: chosen.inputType, unit: chosen.unit };
                this.rerenderAllSubstates();
                TriggerData.refreshAllSubsystemLinks();
            });

            this.propsContainer.append(rowFrag);
        }
    }

    openInlinePropertyAdder() {
        const existingAdder = this.propsContainer.querySelector(".inline-prop-adder");
        if (existingAdder) {
            existingAdder.querySelector(".inline-prop-name").focus();
            return;
        }

        const emptyHint = this.propsContainer.querySelector(".prop-empty-hint");
        if (emptyHint) emptyHint.classList.add("hidden");

        const basis = UNIT_BASIS_MAP[this.unitBasis || "rot"] || UNIT_BASIS_MAP["m"];
        const defaultTypeByPos = {
            "m": "Distance (m)",
            "cm": "Distance (cm)",
            "in": "Distance (in)",
            "rot": "Rotations (rot)",
            "deg": "Angle (deg)"
        }[basis.pos] || "Distance (m)";

        const { container, nameInput } = buildInlinePropAdder({
            defaultTypeLabel: defaultTypeByPos,
            existingKeys: () => Object.keys(this.attrs),
            onConfirm: (propName, chosenTypeLabel) => {
                const chosen = FRC_PROPERTY_TYPES[chosenTypeLabel] || { inputType: "number", unit: "m" };
                this.attrs[propName] = { inputType: chosen.inputType, unit: chosen.unit };
                for (const substate of this.substates) {
                    if (substate.values[propName] === undefined) {
                        substate.values[propName] = "";
                    }
                }
                this.renderPropertiesManager();
                this.rerenderAllSubstates();
                TriggerData.refreshAllSubsystemLinks();
            },
            onCancel: () => {
                if (emptyHint && Object.keys(this.attrs).length === 0) {
                    emptyHint.classList.remove("hidden");
                }
            }
        });

        this.propsContainer.append(container);
        nameInput.focus();
    }

    renameProperty(oldKey, labelEl) {
        startInlineRename(labelEl, oldKey, (rawNew) => {
            const newKey = rawNew.trim();
            if (!newKey || newKey === oldKey) return;
            if (this.attrs[newKey]) {
                showBanner(`Property "${newKey}" already exists.`);
                return;
            }

            const updatedAttrs = {};
            for (const [k, v] of Object.entries(this.attrs)) {
                updatedAttrs[k === oldKey ? newKey : k] = v;
            }
            this.attrs = updatedAttrs;

            for (const substate of this.substates) {
                if (Object.prototype.hasOwnProperty.call(substate.values, oldKey)) {
                    substate.values[newKey] = substate.values[oldKey];
                    delete substate.values[oldKey];
                }
            }

            this.renderPropertiesManager();
            this.rerenderAllSubstates();
        });
    }

    removeProperty(key) {
        delete this.attrs[key];
        for (const substate of this.substates) {
            delete substate.values[key];
        }
        this.renderPropertiesManager();
        this.rerenderAllSubstates();
        TriggerData.refreshAllSubsystemLinks();
    }

    rerenderAllSubstates() {
        this.substatesContainer.replaceChildren();
        for (const substate of this.substates) {
            this.createSubstateElement(substate);
        }
    }

    addSubstate(name, presetValues = {}) {
        name = toSpacedUpper(name);
        if (name === "") throw new Error("Substate name cannot be empty.");
        if (this.substates.some(substate => substate.name === name)) {
            throw new Error(`Substate "${name}" already exists on ${this.name}.`);
        }

        const substate = { name, values: { ...presetValues }, el: null, nameEl: null };
        this.substates.push(substate);
        this.createSubstateElement(substate);
        StateData.refreshAll();
        TriggerData.refreshAllSubsystemLinks();
    }

    renameSubstate(substate) {
        startInlineRename(substate.nameEl, substate.name, (nextRaw) => {
            const nextName = toSpacedUpper(nextRaw);
            if (nextName === "" || nextName === substate.name) return;
            if (this.substates.some(s => s.name === nextName)) {
                showBanner(`Substate "${nextName}" already exists.`);
                return;
            }

            const oldName = substate.name;
            substate.name = nextName;
            substate.nameEl.innerText = "> " + nextName;

            for (const state of StateData.states.values()) {
                if (state.substates.get(this.name) === oldName) {
                    state.substates.set(this.name, nextName);
                }
            }
            StateData.refreshAll();
        });
    }

    createSubstateElement(substate) {
        const details = cloneTemplate("tpl-substate").firstElementChild;
        substate.el = details;

        const titleGroup = details.querySelector(".card-title-group");
        substate.nameEl = details.querySelector(".substate-name");
        substate.nameEl.innerText = "> " + substate.name;

        const controls = [];
        if (this.substates.length > 1 || substate.name !== "DEFAULT") {
            controls.push(createRemoveButton(
                () => this.removeSubstate(substate),
                `Remove substate ${substate.name}`
            ));
        }
        controls.push(createRenameButton(
            () => this.renameSubstate(substate),
            `Rename substate ${substate.name}`
        ));
        titleGroup.prepend(...controls);

        const modePropKey = Object.keys(this.attrs).find(
            k => this.attrs[k].inputType === "control_mode"
        );
        const currentModeKey = modePropKey
            ? (substate.values[modePropKey] || "VOLTAGE")
            : "VOLTAGE";

        const dynamicValueWidgets = [];

        const syncModeWidgets = (selectedModeKey) => {
            const modeSpec = CONTROL_MODES[selectedModeKey] || CONTROL_MODES["VOLTAGE"];
            const unitStr = getControlModeUnit(selectedModeKey, this.unitBasis);
            for (const widget of dynamicValueWidgets) {
                widget.input.disabled = modeSpec.disabled;
                widget.input.classList.toggle("disabled-mode", modeSpec.disabled);
                if (modeSpec.disabled) {
                    widget.input.value = "0";
                    substate.values[widget.key] = "0";
                }
                widget.badge.innerText = unitStr || "neutral";
            }
            TriggerData.refreshAllSubsystemLinks();
        };

        for (const [key, meta] of Object.entries(this.attrs)) {
            const fragment = cloneTemplate("tpl-attr-row");
            const p = fragment.querySelector(".attr-row");
            const label = p.querySelector(".attr-label");
            const oldInput = p.querySelector("input");
            const controlsDiv = p.querySelector(".attr-controls");

            label.innerText = key + ":";

            if (meta.inputType === "control_mode") {
                const modeSelect = cloneTemplate("tpl-control-mode-select").firstElementChild;

                for (const [mKey, mSpec] of Object.entries(CONTROL_MODES)) {
                    modeSelect.append(new Option(mSpec.label, mKey));
                }

                const initMode = substate.values[key] && CONTROL_MODES[substate.values[key]]
                    ? substate.values[key]
                    : "VOLTAGE";
                substate.values[key] = initMode;
                modeSelect.value = initMode;

                modeSelect.addEventListener("change", () => {
                    substate.values[key] = modeSelect.value;
                    syncModeWidgets(modeSelect.value);
                });

                oldInput.replaceWith(modeSelect);
            } else if (meta.inputType === "mode_value") {
                oldInput.type = "number";
                oldInput.step = "any";
                if (substate.values[key] !== undefined) {
                    oldInput.value = substate.values[key];
                } else {
                    substate.values[key] = oldInput.value;
                }
                oldInput.addEventListener("input", () => {
                    substate.values[key] = oldInput.value;
                });

                const badge = cloneTemplate("tpl-unit-badge").firstElementChild;
                controlsDiv.append(badge);
                dynamicValueWidgets.push({ key, input: oldInput, badge });
            } else {
                oldInput.type = meta.inputType || "number";
                oldInput.step = "any";
                if (substate.values[key] !== undefined) {
                    oldInput.value = substate.values[key];
                } else {
                    substate.values[key] = oldInput.value;
                }

                oldInput.addEventListener("input", () => {
                    substate.values[key] = oldInput.value;
                });

                if (meta.unit) {
                    const badge = cloneTemplate("tpl-unit-badge").firstElementChild;
                    badge.innerText = meta.unit;
                    controlsDiv.append(badge);
                }
            }

            details.append(fragment);
        }

        if (dynamicValueWidgets.length > 0) {
            syncModeWidgets(currentModeKey);
        }

        this.substatesContainer.append(details);
    }

    removeSubstate(substate) {
        if (this.substates.length <= 1) {
            showBanner("Subsystem must retain at least one substate.");
            return;
        }
        substate.el.remove();
        this.substates.splice(this.substates.indexOf(substate), 1);
        StateData.refreshAll();
        TriggerData.refreshAllSubsystemLinks();
    }

    remove() {
        this.el.remove();
        SubsystemData.subsystems.delete(this.name);
        StateData.refreshAll();
        TriggerData.refreshAllSubsystemLinks();
    }
}

/* ============================================================================
   INITIALIZATION & DEFAULT ELEVATOR EXAMPLE SETUP
   ============================================================================ */
TriggerData.initTemplates();
SubsystemData.initTemplates();

new StateData("IDLE");
new StateData("ACTIVE");
new TriggerData("ACTION BTN", { "Button": { inputType: "text", unit: "", default: "RT" } });

// Spawn default Elevator subsystem from the first preset (m, m/s units + Position property)
SubsystemData.spawnSelectedTemplate();

/* ============================================================================
   PROJECT FILES, LOCAL SAVES, AND UNDO / REDO

   Requirements:
   - Keep editable project files separate from exportJava()'s code-oriented JSON.
   - Preserve subsystem templates, states, triggers, subsystems, their editable
     properties/values, graph nodes, absolute node positions, NOT inversion,
     floating NOT blocks, arrow connections, and arrow waypoints.
   - Save named projects in browser storage and import/export portable files.
   - Validate imported files before modifying the active project.
   - Undo/redo model edits and graph edits, including node/waypoint movement.

   Testing plan:
   - Save and reload a named project; verify model data and coordinates persist.
   - Export a project file, clear/change the workspace, then import and compare.
   - Verify custom subsystem templates survive save, export, import, and reload.
   - Verify malformed/unsupported files are rejected without changing the graph.
   - Undo/redo add, rename, edit, delete, connect, invert, and move operations.
   - Verify project-file import/load can itself be undone and redone.
   - Verify Code JSON export remains independent of project-file serialization.
   ============================================================================ */
const PROJECT_FILE_FORMAT = "staticvoid-project";
const PROJECT_FILE_VERSION = 1;
const PROJECT_STORAGE_KEY = "staticvoid_projects";
const MAX_HISTORY_ENTRIES = 100;
let currentProjectName = "Untitled Project";
let undoStack = [];
let redoStack = [];
let pendingHistorySnapshot = null;
let historyTimer = null;
let historySuspended = false;

function jsonClone(value) {
    return JSON.parse(JSON.stringify(value));
}

function getElementTranslate(el) {
    const transform = el?.style?.transform || "";
    const match = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px\s*\)/.exec(transform);
    return match ? [Number(match[1]) || 0, Number(match[2]) || 0] : [0, 0];
}

function getElementBoardPosition(el, offsetX = 0, offsetY = 0) {
    const [tx, ty] = getElementTranslate(el);
    return [
        (Number.parseFloat(el.style.left) || 0) + offsetX + tx,
        (Number.parseFloat(el.style.top) || 0) + offsetY + ty
    ];
}

function serializeProjectData() {
    const states = Array.from(StateData.states.values(), state => ({
        name: state.name,
        substates: Array.from(state.substates.entries(), ([subsystem, substate]) => [subsystem, substate])
    }));

    const triggers = Array.from(TriggerData.triggers.values(), trigger => ({
        name: trigger.name,
        attrs: jsonClone(trigger.attrs)
    }));

    const subsystems = Array.from(SubsystemData.subsystems.values(), subsystem => ({
        name: subsystem.name,
        unitBasis: subsystem.unitBasis || "rot",
        attrs: jsonClone(subsystem.attrs),
        substates: subsystem.substates.map(substate => ({
            name: substate.name,
            values: jsonClone(substate.values)
        }))
    }));

    const customTemplates = SubsystemData.templates
        .filter(template => template.custom)
        .map(template => jsonClone(template));

    const nodes = [];
    const notBlocks = [];
    const arrows = [];
    for (const object of graphObjects.values()) {
        if (object instanceof Node) {
            const [x, y] = getElementBoardPosition(object.el);
            nodes.push({
                id: object.id,
                type: object.data.type,
                name: object.data.name,
                x,
                y,
                notSide: object.notSide || null
            });
        } else if (object instanceof NotBlock) {
            const [x, y] = getElementBoardPosition(object.el);
            notBlocks.push({ id: object.id, x, y });
        } else if (object instanceof Arrow) {
            arrows.push({
                id: object.id,
                startNodeId: object.startNodeId,
                endNodeId: object.endNodeId,
                waypoints: object.waypoints.map(([x, y]) => [x, y])
            });
        }
    }

    return {
        states,
        triggers,
        subsystems,
        customTemplates,
        graph: { nodes, notBlocks, arrows }
    };
}

function createProjectDocument(name = currentProjectName) {
    return {
        format: PROJECT_FILE_FORMAT,
        version: PROJECT_FILE_VERSION,
        projectName: String(name || "Untitled Project").trim().slice(0, 80) || "Untitled Project",
        savedAt: new Date().toISOString(),
        data: serializeProjectData()
    };
}

function validateProjectDocument(project) {
    const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
    const requireArray = (value, label) => {
        if (!Array.isArray(value)) throw new Error(`Invalid project: ${label} must be an array.`);
    };
    const requireName = (value, label) => {
        if (typeof value !== "string" || !value.trim()) throw new Error(`Invalid project: ${label} is missing a name.`);
    };
    const validateAttributes = (attrs, label) => {
        if (!isRecord(attrs)) throw new Error(`Invalid project: properties for ${label} are malformed.`);
        const supportedInputs = new Set(Object.values(FRC_PROPERTY_TYPES).map(meta => meta.inputType));
        supportedInputs.add("control_mode");
        supportedInputs.add("mode_value");
        for (const [propertyName, meta] of Object.entries(attrs)) {
            if (!propertyName.trim() || !isRecord(meta) || !supportedInputs.has(meta.inputType)) {
                throw new Error(`Invalid project: property "${propertyName}" in ${label} is malformed.`);
            }
            if (meta.unit !== undefined && meta.unit !== null && typeof meta.unit !== "string") {
                throw new Error(`Invalid project: unit for "${propertyName}" in ${label} is malformed.`);
            }
        }
    };

    if (!isRecord(project) || project.format !== PROJECT_FILE_FORMAT) {
        throw new Error("This is not a Static Void project file.");
    }
    if (project.version !== PROJECT_FILE_VERSION) {
        throw new Error(`Unsupported project version: ${project.version}.`);
    }
    if (!isRecord(project.data)) throw new Error("Invalid project: project data is missing.");

    const data = project.data;
    requireArray(data.states, "states");
    requireArray(data.triggers, "triggers");
    requireArray(data.subsystems, "subsystems");
    requireArray(data.customTemplates, "custom templates");
    if (!isRecord(data.graph)) throw new Error("Invalid project: graph data is missing.");
    requireArray(data.graph.nodes, "graph nodes");
    requireArray(data.graph.notBlocks, "NOT blocks");
    requireArray(data.graph.arrows, "arrows");

    const uniqueNames = (items, label) => {
        const names = new Set();
        for (const item of items) {
            if (!isRecord(item)) throw new Error(`Invalid project: malformed ${label}.`);
            requireName(item.name, label);
            const key = item.name.trim().toUpperCase();
            if (names.has(key)) throw new Error(`Invalid project: duplicate ${label} "${item.name}".`);
            names.add(key);
        }
    };
    uniqueNames(data.states, "state");
    uniqueNames(data.triggers, "trigger");
    uniqueNames(data.subsystems, "subsystem");

    const stateNames = new Set(data.states.map(item => item.name));
    const triggerNames = new Set(data.triggers.map(item => item.name));
    const subsystemByName = new Map(data.subsystems.map(item => [item.name, item]));

    for (const subsystem of data.subsystems) {
        validateAttributes(subsystem.attrs, subsystem.name);
        if (!new Set(["m", "cm", "in", "rot", "rot_rpm", "deg"]).has(subsystem.unitBasis)) {
            throw new Error(`Invalid project: unit basis for ${subsystem.name} is invalid.`);
        }
        if (!Array.isArray(subsystem.substates)) throw new Error(`Invalid project: substates for ${subsystem.name} are malformed.`);
        const seen = new Set();
        for (const substate of subsystem.substates) {
            if (!isRecord(substate)) throw new Error(`Invalid project: malformed substate in ${subsystem.name}.`);
            requireName(substate.name, "substate");
            if (seen.has(substate.name.toUpperCase())) throw new Error(`Invalid project: duplicate substate "${substate.name}".`);
            seen.add(substate.name.toUpperCase());
            if (!isRecord(substate.values)) throw new Error(`Invalid project: values for ${substate.name} are malformed.`);
        }
    }

    for (const state of data.states) {
        if (!Array.isArray(state.substates)) throw new Error(`Invalid project: subsystem selections for ${state.name} are malformed.`);
        for (const pair of state.substates) {
            if (!Array.isArray(pair) || pair.length !== 2 || !subsystemByName.has(pair[0])) {
                throw new Error(`Invalid project: ${state.name} references an unknown subsystem.`);
            }
            const sub = subsystemByName.get(pair[0]);
            if (!sub.substates.some(st => st.name === pair[1])) {
                throw new Error(`Invalid project: ${state.name} references an unknown substate.`);
            }
        }
    }

    for (const trigger of data.triggers) {
        validateAttributes(trigger.attrs, trigger.name);
    }

    for (const template of data.customTemplates) {
        if (!isRecord(template)) throw new Error("Invalid project: malformed custom template.");
        requireName(template.label, "custom template label");
        requireName(template.defaultName, "custom template default name");
        validateAttributes(template.attrs, template.label);
        if (!new Set(["m", "cm", "in", "rot", "rot_rpm", "deg"]).has(template.unitBasis)) {
            throw new Error(`Invalid project: unit basis for template "${template.label}" is invalid.`);
        }
        if (!Array.isArray(template.substates)) {
            throw new Error(`Invalid project: template "${template.label}" is incomplete.`);
        }
        for (const substate of template.substates) {
            if (!isRecord(substate)) throw new Error(`Invalid project: malformed substate in template "${template.label}".`);
            requireName(substate.name, "template substate");
            if (!isRecord(substate.values)) throw new Error(`Invalid project: values for template substate "${substate.name}" are malformed.`);
        }
    }

    const nodeIds = new Set();
    const allGraphIds = new Set();
    for (const node of data.graph.nodes) {
        if (!isRecord(node) || typeof node.id !== "string" || !node.id.trim()) {
            throw new Error("Invalid project: a graph node has no valid ID.");
        }
        if (allGraphIds.has(node.id)) throw new Error(`Invalid project: duplicate graph ID "${node.id}".`);
        allGraphIds.add(node.id);
        nodeIds.add(node.id);
        if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) throw new Error(`Invalid project: position for node ${node.id} is invalid.`);
        if (node.type === "state" && !stateNames.has(node.name)) throw new Error(`Invalid project: node ${node.id} references an unknown state.`);
        if (node.type === "trigger" && !triggerNames.has(node.name)) throw new Error(`Invalid project: node ${node.id} references an unknown trigger.`);
        if (node.type !== "state" && node.type !== "trigger") throw new Error(`Invalid project: node ${node.id} has an unknown type.`);
        if (node.notSide !== null && node.notSide !== undefined && node.notSide !== "left" && node.notSide !== "right") {
            throw new Error(`Invalid project: NOT side for node ${node.id} is invalid.`);
        }
        if (node.type !== "trigger" && node.notSide) throw new Error("Invalid project: only trigger nodes can be inverted.");
    }

    for (const block of data.graph.notBlocks) {
        if (!isRecord(block) || typeof block.id !== "string" || !block.id.trim()) throw new Error("Invalid project: a NOT block has no valid ID.");
        if (allGraphIds.has(block.id)) throw new Error(`Invalid project: duplicate graph ID "${block.id}".`);
        allGraphIds.add(block.id);
        if (!Number.isFinite(block.x) || !Number.isFinite(block.y)) throw new Error(`Invalid project: position for NOT block ${block.id} is invalid.`);
    }

    for (const arrow of data.graph.arrows) {
        if (!isRecord(arrow) || typeof arrow.id !== "string" || !arrow.id.trim()) throw new Error("Invalid project: an arrow has no valid ID.");
        if (allGraphIds.has(arrow.id)) throw new Error(`Invalid project: duplicate graph ID "${arrow.id}".`);
        allGraphIds.add(arrow.id);
        if (!nodeIds.has(arrow.startNodeId) || !nodeIds.has(arrow.endNodeId)) {
            throw new Error(`Invalid project: arrow ${arrow.id} references a missing node.`);
        }
        if (!Array.isArray(arrow.waypoints) || arrow.waypoints.some(point =>
            !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)
        )) throw new Error(`Invalid project: waypoints for arrow ${arrow.id} are invalid.`);
    }
    return true;
}

function clearCurrentProject() {
    for (const object of [...graphObjects.values()]) {
        if (object instanceof Node) object.remove();
    }
    for (const object of [...graphObjects.values()]) {
        if (object instanceof Arrow) object.remove();
        else if (object instanceof NotBlock) object.remove();
    }
    graphObjects.clear();
    selection.clear();
    Node.draftNodeId = null;

    for (const state of StateData.states.values()) state.el.remove();
    for (const trigger of TriggerData.triggers.values()) trigger.el.remove();
    for (const subsystem of SubsystemData.subsystems.values()) subsystem.el.remove();
    StateData.states.clear();
    TriggerData.triggers.clear();
    SubsystemData.subsystems.clear();

    svg.querySelectorAll(".edge-group, .waypoint").forEach(element => element.remove());
}

function restoreProjectData(data) {
    historySuspended = true;
    try {
        clearCurrentProject();

        SubsystemData.templates = [
            ...SubsystemData.BUILTIN_TEMPLATES,
            ...jsonClone(data.customTemplates || [])
        ];
        SubsystemData.saveCustomTemplatesToStorage();
        SubsystemData.renderTemplateSelect(0);

        for (const record of data.subsystems) {
            const subsystem = new SubsystemData(
                record.name,
                jsonClone(record.attrs),
                false,
                record.unitBasis || "rot"
            );
            for (const substate of record.substates) {
                subsystem.addSubstate(substate.name, jsonClone(substate.values));
            }
        }

        for (const record of data.states) {
            const state = new StateData(record.name);
            state.substates = new Map(record.substates);
            state.renderSubsystemRows();
        }

        for (const record of data.triggers) {
            new TriggerData(record.name, jsonClone(record.attrs));
        }

        const restoredNodes = new Map();
        for (const record of data.graph.nodes) {
            const entity = record.type === "state"
                ? StateData.states.get(record.name)
                : TriggerData.triggers.get(record.name);
            const node = new Node(entity, [record.x, record.y], record.id);
            if (record.notSide) node.setNot(record.notSide);
            restoredNodes.set(node.id, node);
        }

        for (const record of data.graph.notBlocks) {
            new NotBlock([record.x, record.y], record.id);
        }

        for (const record of data.graph.arrows) {
            const arrow = new Arrow(
                record.startNodeId,
                jsonClone(record.waypoints),
                record.endNodeId,
                record.id
            );
            arrow.drawArrow();
        }

        StateData.refreshAll();
        TriggerData.refreshAllSubsystemLinks();
    } finally {
        historySuspended = false;
    }
}

function applyProjectDocument(project, fallbackName = "Imported Project") {
    validateProjectDocument(project);
    const backup = serializeProjectData();
    beginHistoryAction();
    try {
        restoreProjectData(project.data);
    } catch (error) {
        try {
            restoreProjectData(backup);
        } catch (rollbackError) {
            console.error("Project rollback failed:", rollbackError);
        }
        pendingHistorySnapshot = null;
        throw error;
    }
    currentProjectName = String(project.projectName || fallbackName).trim().slice(0, 80) || fallbackName;
    document.getElementById("projectName").value = currentProjectName;
    finishHistoryAction();
    updateHistoryControls();
}

function getStoredProjects() {
    try {
        const value = JSON.parse(localStorage.getItem(PROJECT_STORAGE_KEY) || "{}");
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch {
        return {};
    }
}

function refreshSavedProjects(selectedName = "") {
    const select = document.getElementById("savedProjectSelect");
    if (!select) return;
    const projects = getStoredProjects();
    select.replaceChildren();
    const names = Object.keys(projects).sort((a, b) => a.localeCompare(b));
    if (names.length === 0) {
        select.append(new Option("No saved projects", ""));
        return;
    }
    select.append(new Option("Select a saved project", ""));
    for (const name of names) select.append(new Option(name, name));
    select.value = names.includes(selectedName) ? selectedName : "";
}

function saveProject() {
    const input = document.getElementById("projectName");
    const name = input.value.trim().slice(0, 80);
    if (!name) {
        showBanner("Enter a project name before saving.");
        input.focus();
        return;
    }
    const projects = getStoredProjects();
    projects[name] = createProjectDocument(name);
    try {
        localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(projects));
        currentProjectName = name;
        refreshSavedProjects(name);
        showBanner(`Saved project "${name}" in this browser.`, true);
    } catch (error) {
        showBanner("Could not save this project. Browser storage may be full or unavailable.");
        console.error(error);
    }
}

function loadSelectedProject() {
    const name = document.getElementById("savedProjectSelect").value;
    if (!name) {
        showBanner("Select a saved project to load.");
        return;
    }
    const project = getStoredProjects()[name];
    if (!project) {
        refreshSavedProjects();
        showBanner("That saved project could not be found.");
        return;
    }
    try {
        applyProjectDocument(project, name);
        refreshSavedProjects(name);
        showBanner(`Loaded project "${name}".`, true);
    } catch (error) {
        showBanner(error.message || "Could not load that project.");
    }
}

function deleteSelectedProject() {
    const select = document.getElementById("savedProjectSelect");
    const name = select.value;
    if (!name) {
        showBanner("Select a saved project to delete.");
        return;
    }
    if (!window.confirm(`Delete the saved project "${name}" from this browser?`)) return;
    const projects = getStoredProjects();
    delete projects[name];
    try {
        localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(projects));
        refreshSavedProjects();
        showBanner(`Deleted saved project "${name}".`, true);
    } catch (error) {
        showBanner("Could not update browser storage.");
        console.error(error);
    }
}

function exportProjectFile() {
    const name = document.getElementById("projectName").value.trim() || currentProjectName;
    const project = createProjectDocument(name);
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = project.projectName.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "staticvoid-project";
    link.href = url;
    link.download = `${safeName}.svproj.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBanner("Project file exported.", true);
}

async function importProjectFile(file) {
    try {
        const contents = await file.text();
        const project = JSON.parse(contents);
        const fallbackName = file.name.replace(/\.svproj(?:\.json)?$|\.json$/i, "") || "Imported Project";
        applyProjectDocument(project, fallbackName);
        refreshSavedProjects();
        showBanner(`Imported project "${currentProjectName}". Save it to keep a browser copy.`, true);
    } catch (error) {
        showBanner(error instanceof SyntaxError ? "The selected file is not valid JSON." : (error.message || "Could not import the project file."));
    }
}

function serializeHistoryState() {
    return JSON.stringify({
        data: serializeProjectData(),
        projectName: currentProjectName,
        projectNameInput: document.getElementById("projectName")?.value ?? currentProjectName
    });
}

function updateHistoryControls() {
    const undo = document.getElementById("undoBtn");
    const redo = document.getElementById("redoBtn");
    if (undo) undo.disabled = undoStack.length === 0;
    if (redo) redo.disabled = redoStack.length === 0;
}

function beginHistoryAction() {
    if (historySuspended) return;
    if (pendingHistorySnapshot === null) {
        pendingHistorySnapshot = serializeHistoryState();
    }
}

function finishHistoryAction() {
    if (historyTimer !== null) {
        clearTimeout(historyTimer);
        historyTimer = null;
    }
    if (historySuspended || pendingHistorySnapshot === null) return;
    const before = pendingHistorySnapshot;
    pendingHistorySnapshot = null;
    const after = serializeHistoryState();
    if (before !== after) {
        undoStack.push(before);
        if (undoStack.length > MAX_HISTORY_ENTRIES) undoStack.shift();
        redoStack = [];
        updateHistoryControls();
    }
}

function scheduleHistoryFinish(delay = 0) {
    if (historySuspended || pendingHistorySnapshot === null) return;
    if (historyTimer !== null) clearTimeout(historyTimer);
    historyTimer = setTimeout(finishHistoryAction, delay);
}

function applyHistorySnapshot(snapshot) {
    const state = JSON.parse(snapshot);
    restoreProjectData(state.data);
    currentProjectName = state.projectName || "Untitled Project";
    document.getElementById("projectName").value = state.projectNameInput ?? currentProjectName;
    updateHistoryControls();
}

function undoProject() {
    finishHistoryAction();
    if (undoStack.length === 0) return;
    const current = serializeHistoryState();
    const previous = undoStack.pop();
    redoStack.push(current);
    applyHistorySnapshot(previous);
    showBanner("Undo complete.", true);
}

function redoProject() {
    finishHistoryAction();
    if (redoStack.length === 0) return;
    const current = serializeHistoryState();
    const next = redoStack.pop();
    undoStack.push(current);
    if (undoStack.length > MAX_HISTORY_ENTRIES) undoStack.shift();
    applyHistorySnapshot(next);
    showBanner("Redo complete.", true);
}

function shouldTrackHistoryEvent(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return false;
    if (target.closest(".project-controls, .history-controls, .zoom-controls, #statusBanner, .dialogue")) return false;
    return true;
}

function initializeProjectHistory() {
    const fileInput = document.getElementById("projectImportFile");
    fileInput.addEventListener("change", () => {
        const file = fileInput.files?.[0];
        if (file) importProjectFile(file);
        fileInput.value = "";
    });

    document.addEventListener("input", event => {
        if (!shouldTrackHistoryEvent(event)) return;
        beginHistoryAction();
        scheduleHistoryFinish(450);
    }, true);

    document.addEventListener("change", event => {
        if (!shouldTrackHistoryEvent(event)) return;
        beginHistoryAction();
        scheduleHistoryFinish(0);
    }, true);

    document.addEventListener("click", event => {
        if (!shouldTrackHistoryEvent(event)) return;
        beginHistoryAction();
        scheduleHistoryFinish(0);
    }, true);

    document.addEventListener("dblclick", event => {
        if (!shouldTrackHistoryEvent(event)) return;
        beginHistoryAction();
        scheduleHistoryFinish(0);
    }, true);

    document.addEventListener("contextmenu", event => {
        if (!shouldTrackHistoryEvent(event)) return;
        beginHistoryAction();
        scheduleHistoryFinish(0);
    }, true);

    document.addEventListener("pointerdown", event => {
        if (!(event.target instanceof Element) || !event.target.closest(".node, .not-tile, .waypoint")) return;
        beginHistoryAction();
    }, true);

    document.addEventListener("pointerup", () => scheduleHistoryFinish(0), true);
    document.addEventListener("pointercancel", () => scheduleHistoryFinish(0), true);

    document.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && shouldTrackHistoryEvent(event)) {
            beginHistoryAction();
            scheduleHistoryFinish(0);
        }
    }, true);

    document.addEventListener("keydown", event => {
        const modifier = event.ctrlKey || event.metaKey;
        if (!modifier || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key !== "z" && key !== "y") return;
        if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
        if (key === "y" || (key === "z" && event.shiftKey)) redoProject();
        else undoProject();
    });

    refreshSavedProjects();
    updateHistoryControls();
}

initializeProjectHistory();

function exportJava() {
    showExport();

    const subsystems = Array.from(SubsystemData.subsystems.values()).map((subsystem) => ({
        name: toScreaming(subsystem.name),
        unitBasis: subsystem.unitBasis || "rot",
        properties: Object.entries(subsystem.attrs).map(([prop, meta]) => ({
            name: prop,
            type: meta.inputType,
            unit: meta.inputType === "mode_value" ? "dynamic_control_mode" : (meta.unit || null)
        })),
        substates: subsystem.substates.map((substate) => {
            const modePropKey = Object.keys(subsystem.attrs).find(
                k => subsystem.attrs[k].inputType === "control_mode"
            );
            const activeMode = modePropKey ? (substate.values[modePropKey] || "VOLTAGE") : "VOLTAGE";

            return {
                name: toScreaming(substate.name),
                values: Object.entries(substate.values).map(([property, value]) => {
                    const propMeta = subsystem.attrs[property];
                    let resolvedUnit = propMeta?.unit || null;
                    if (propMeta?.inputType === "mode_value") {
                        resolvedUnit = getControlModeUnit(activeMode, subsystem.unitBasis) || null;
                    }
                    return {
                        property,
                        value: value === "" ? null : (isNaN(Number(value)) ? value : Number(value)),
                        unit: resolvedUnit
                    };
                })
            };
        })
    }));

    const states = Array.from(StateData.states.values()).map((state) => ({
        name: toScreaming(state.name),
        substates: Array.from(state.substates.entries()).map(([subName, substateName]) => ({
            subsystem: toScreaming(subName),
            substate: toScreaming(substateName)
        }))
    }));

    const triggers = Array.from(TriggerData.triggers.values()).map((trigger) => ({
        name: toScreaming(trigger.name),
        attributes: Object.fromEntries(
            Object.entries(trigger.attrs).map(([k, meta]) => [
                k,
                {
                    value: meta.inputType === "subsystem_select"
                        ? toScreaming(meta.value ?? "")
                        : (meta.value ?? meta.default ?? ""),
                    unit: meta.unit || null
                }
            ])
        )
    }));

    const nodes = [];
    const transitions = [];
    for (const obj of graphObjects.values()) {
        if (obj instanceof Node) {
            const nodeEntry = {
                id: obj.id,
                type: obj.data.type,
                name: toScreaming(obj.data.name)
            };
            if (obj.data.type === "trigger") {
                nodeEntry.inverted = obj.isInverted;
            }
            nodes.push(nodeEntry);
        } else if (obj instanceof Arrow) {
            transitions.push({
                from: obj.startNodeId,
                to: obj.endNodeId
            });
        }
    }

    document.getElementById("export").innerText = JSON.stringify(
        { subsystems, states, triggers, graph: { nodes, transitions } },
        null,
        2
    );
}

function copyExportJson() {
    const text = document.getElementById("export").innerText;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    document.body.removeChild(textarea);
    const btn = document.getElementById("copyExportBtn");
    btn.innerText = "COPIED!";
    setTimeout(() => { btn.innerText = "COPY JSON"; }, 1500);
}

function hideExport() {
    document.querySelector(".dialogue").classList.add("hidden");
}

function showExport() {
    document.querySelector(".dialogue").classList.remove("hidden");
}

/* Fade out glass overlay linearly from 100px (1.0) to 200px (0.0) */
const GLASS_FADE_START = 100;
const GLASS_FADE_END = 200;

function updateGlassOpacity(el) {
    const height = el.offsetHeight;
    let opacity = 1;
    if (height >= GLASS_FADE_END) {
        opacity = 0;
    } else if (height > GLASS_FADE_START) {
        opacity = 1 - (height - GLASS_FADE_START) / (GLASS_FADE_END - GLASS_FADE_START);
    }
    el.style.setProperty("--glass-opacity", opacity.toFixed(3));
}

const glassResizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
        updateGlassOpacity(entry.target);
    }
});

const GLASS_SELECTOR = ".glass, .prop-manager, .tpl-creator-details";
function observeGlassElement(el) {
    if (!(el instanceof Element)) return;
    if (el.matches(GLASS_SELECTOR)) {
        glassResizeObserver.observe(el);
        updateGlassOpacity(el);
    }
    el.querySelectorAll(GLASS_SELECTOR).forEach((child) => {
        glassResizeObserver.observe(child);
        updateGlassOpacity(child);
    });
}

observeGlassElement(document.body);

const glassMutationObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
            observeGlassElement(node);
        }
    }
});
glassMutationObserver.observe(document.body, { childList: true, subtree: true });


(function () {
    const STORAGE_KEY = 'monophonic-ui-style';
    const DEFAULT_STYLE = 'original'; // set to 'flat' to make the new style the default
    const VALID_STYLES = ['original', 'flat'];

    const root = document.documentElement;

    function readSavedStyle() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (VALID_STYLES.includes(saved)) return saved;
        } catch (error) {
            // Storage can be unavailable (private mode, blocked cookies); use the default.
        }
        return DEFAULT_STYLE;
    }

    function saveStyle(style) {
        try {
            localStorage.setItem(STORAGE_KEY, style);
        } catch (error) {
            // Not being able to remember the choice is fine.
        }
    }

    // Apply immediately (this script runs in <head>) so there is no flash of the wrong style.
    root.dataset.style = readSavedStyle();

    document.addEventListener('DOMContentLoaded', function () {
        const toggle = document.getElementById('style-toggle');

        // Checked = flat style, unchecked = original style.
        toggle.checked = root.dataset.style !== 'flat';

        toggle.addEventListener('change', function () {
            const style = !toggle.checked ? 'flat' : 'original';
            root.dataset.style = style;
            saveStyle(style);
        });
    });
})();