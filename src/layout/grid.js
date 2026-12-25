// The first half of "Organize": gives each node a row and a column. Pure: no board here.
// Arrows lead down one row at a time, so states and triggers alternate. A path stays in one column as long as it can,
// which makes its arrows vertical. Nodes are { id, kind }, and arrows { id, from, to }.

const groupBy = (list, keyOf) => {
    const groups = new Map();
    for (const item of list) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
    return groups;
};

// Leaves out the arrows that lead back to a node on the way to them. Also returns the IDs in an order in which all other
// arrows lead forward.
function withoutLoops(nodes, arrows, startId) {
    const leaving = groupBy(arrows, ({ from }) => from);
    const targets = new Set(arrows.map(({ to }) => to));
    const progress = new Map(); // "open" while the search is below a node, then "done"
    const forward = [];
    const order = [];
    function visit(id) {
        progress.set(id, "open");
        for (const arrow of leaving.get(id) ?? []) {
            if (progress.get(arrow.to) === "open") continue;
            forward.push(arrow);
            if (!progress.has(arrow.to)) visit(arrow.to);
        }
        progress.set(id, "done");
        order.unshift(id);
    }
    const rank = ({ id, kind }) => (id === startId ? 0 : !targets.has(id) ? 1 : kind === "state" ? 2 : 3);
    for (const { id } of [...nodes].sort((a, b) => rank(a) - rank(b))) if (!progress.has(id)) visit(id);
    return { forward, order };
}

// Each node goes one row below the lowest node that leads to it.
function findRows(order, forward) {
    const entering = groupBy(forward, ({ to }) => to);
    const leaving = groupBy(forward, ({ from }) => from);
    const before = (id) => (entering.get(id) ?? []).map(({ from }) => from);
    const after = (id) => (leaving.get(id) ?? []).map(({ to }) => to);
    const rows = new Map();
    for (const id of order) rows.set(id, Math.max(-1, ...before(id).map((other) => rows.get(other))) + 1);

    // What only leads into a path from the side goes down to where it joins.
    const isLoose = new Map();
    for (const id of order) isLoose.set(id, before(id).every((other) => isLoose.get(other) && after(other).length === 1));
    for (const id of [...order].reverse()) {
        if (isLoose.get(id) && after(id).length) rows.set(id, Math.min(...after(id).map((other) => rows.get(other))) - 1);
    }
    return rows;
}

// Groups of nodes that are connected with each other. The one with the start is first, then the largest.
function findGroups(nodes, arrows, startId) {
    const groupOf = new Map(nodes.map((node) => [node.id, [node]]));
    for (const { from, to } of arrows) {
        const [group, other] = [groupOf.get(from), groupOf.get(to)];
        if (group === other) continue;
        group.push(...other);
        for (const { id } of other) groupOf.set(id, group);
    }
    const hasStart = (group) => group.some(({ id }) => id === startId);
    return [...new Set(groupOf.values())].sort((a, b) => hasStart(b) - hasStart(a) || b.length - a.length);
}

// Splits a group into paths that go straight down: { ids, first, last } with the first and last row. The longest comes first.
function findPaths(ids, forward, rows) {
    const leaving = groupBy(forward.filter(({ from, to }) => rows.get(to) === rows.get(from) + 1), ({ from }) => from);
    const depths = new Map(); // how many rows go on below a node
    for (const id of [...ids].sort((a, b) => rows.get(b) - rows.get(a))) {
        depths.set(id, Math.max(-1, ...(leaving.get(id) ?? []).map(({ to }) => depths.get(to) ?? -1)) + 1);
    }
    const left = new Set([...ids].sort((a, b) => rows.get(a) - rows.get(b) || depths.get(b) - depths.get(a)));
    const paths = [];
    for (const start of left) {
        const path = [];
        for (let id = start; id !== undefined;) {
            path.push(id);
            left.delete(id);
            const next = (leaving.get(id) ?? []).map(({ to }) => to).filter((to) => left.has(to));
            id = next.sort((a, b) => depths.get(b) - depths.get(a))[0];
        }
        paths.push({ ids: path, first: rows.get(start), last: rows.get(path.at(-1)) });
    }
    return paths;
}

// How far these columns are from what we want: vertical arrows, few crossings and little width.
function costOf(columns, arrows, rows) {
    const columnOf = new Map(columns.flatMap((paths, column) => paths.flatMap(({ ids }) => ids.map((id) => [id, column]))));
    let cost = columns.length / 2;
    const inGap = new Map(); // the arrows from one row to the next, by row
    for (const { from, to } of arrows) {
        const [start, end] = [columnOf.get(from), columnOf.get(to)];
        if (start === undefined || end === undefined) continue; // not placed yet
        cost += Math.abs(end - start) + (start === end ? 0 : 1);
        const row = rows.get(from);
        if (rows.get(to) !== row + 1) continue;
        const others = inGap.get(row) ?? [];
        cost += 3 * others.filter(([otherStart, otherEnd]) => (start - otherStart) * (end - otherEnd) < 0).length;
        inGap.set(row, [...others, [start, end]]);
    }
    return cost;
}

// The columns with this path added where it costs least: in a new column, or in one with room for it.
function addPath(columns, path, arrows, rows) {
    const hasRoom = (paths) => paths.every(({ first, last }) => last + 1 < path.first || path.last + 1 < first);
    let best = null;
    const consider = (candidate) => {
        const cost = costOf(candidate, arrows, rows);
        if (!best || cost < best.cost) best = { columns: candidate, cost };
    };
    for (let at = columns.length; at >= 0; at--) {
        if (at < columns.length && hasRoom(columns[at])) consider(columns.with(at, [...columns[at], path]));
        consider(columns.toSpliced(at, 0, [path]));
    }
    return best;
}

const MAX_ROUNDS = 4;

function findColumns(paths, arrows, rows) {
    let best = { columns: [], cost: Infinity };
    for (const path of paths) best = addPath(best.columns, path, arrows, rows);
    // The first paths were placed without knowing the later ones, so each gets another chance.
    for (let round = 0; round < MAX_ROUNDS; round++) {
        const { cost } = best;
        for (const path of paths) {
            const others = best.columns.map((column) => column.filter((other) => other !== path)).filter((column) => column.length);
            const next = addPath(others, path, arrows, rows);
            if (next.cost < best.cost) best = next;
        }
        if (best.cost === cost) break;
    }
    return best.columns;
}

// Nodes without arrows go into columns of their own, a state and a trigger in turn.
function listLoose(nodes) {
    const [states, others] = [nodes.filter(({ kind }) => kind === "state"), nodes.filter(({ kind }) => kind !== "state")];
    return Array.from({ length: Math.max(states.length, others.length) }, (_, i) => [states[i], others[i]]).flat().filter(Boolean);
}

const MIN_LOOSE_ROWS = 8;

// The { row, column } of each node by ID. What needs more than `maxRows` goes on at the top, further to the right.
export function placeInGrid(nodes, arrows, startId, maxRows) {
    const { forward, order } = withoutLoops(nodes, arrows, startId);
    const rows = findRows(order, forward);
    const isConnected = new Set(arrows.flatMap(({ from, to }) => [from, to]));
    const places = new Map();
    let firstColumn = 0;
    for (const group of findGroups(nodes.filter(({ id }) => isConnected.has(id)), arrows, startId)) {
        const top = Math.min(...group.map(({ id }) => rows.get(id)));
        const partOf = ({ id }) => Math.floor((rows.get(id) - top) / maxRows);
        for (const [part, members] of [...groupBy(group, partOf)].sort(([a], [b]) => a - b)) {
            const ids = new Set(members.map(({ id }) => id));
            const inPart = (list) => list.filter(({ from, to }) => ids.has(from) && ids.has(to));
            const columns = findColumns(findPaths(ids, inPart(forward), rows), inPart(arrows), rows);
            columns.forEach((paths, column) => paths.flatMap((path) => path.ids).forEach((id) =>
                places.set(id, { row: rows.get(id) - top - part * maxRows, column: firstColumn + column })));
            firstColumn += columns.length;
        }
    }
    const height = Math.min(maxRows, Math.max(MIN_LOOSE_ROWS, ...[...places.values()].map(({ row }) => row + 1)));
    listLoose(nodes.filter(({ id }) => !isConnected.has(id))).forEach(({ id }, index) =>
        places.set(id, { row: index % height, column: firstColumn + Math.floor(index / height) }));
    return places;
}
