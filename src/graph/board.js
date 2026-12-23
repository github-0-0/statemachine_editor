export const scale = 20;
export const board = document.getElementById('board');
export const svg = document.getElementById('edges');
export const SVG_NS = "http://www.w3.org/2000/svg";
export const graphObjects = new Map();
export let nextGraphObjectId = 0;

export function registerGraphObject(object, prefix, requestedId = null) {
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

export function cloneTemplate(id) {
    const tpl = document.getElementById(id);
    if (!tpl) {
        throw new Error(`Missing HTML template: #${id}`);
    }
    return tpl.content.cloneNode(true);
}
export function snap(point) {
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
