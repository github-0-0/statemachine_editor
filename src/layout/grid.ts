// The first half of "Organize": gives each node a row and a column. Pure: no board here.
// Arrows lead down one row at a time, so states and the triggers between them take turns. A path stays in one column as
// long as it can, which makes its arrows vertical.

export interface GridNode {
    readonly id: string;
    readonly kind: "state" | "trigger" | "not";
}
// `from` and `to` are the IDs of nodes.
export interface GridArrow {
    readonly id: string;
    readonly from: string;
    readonly to: string;
}
export interface Cell {
    readonly row: number;
    readonly column: number;
}
type Rows = ReadonlyMap<string, number>;
// Some nodes that go straight down, with the first and last row.
interface Path {
    readonly ids: readonly string[];
    readonly first: number;
    readonly last: number;
}
// The paths in each column.
type Columns = readonly (readonly Path[])[];

const groupBy = <T, K>(list: readonly T[], keyOf: (item: T) => K) => {
    const groups = new Map<K, T[]>();
    for (const item of list) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
    return groups;
};

// Leaves out the arrows that lead back to a node on the way to them. Also returns the IDs in an order in which all other
// arrows lead forward.
function withoutLoops(nodes: readonly GridNode[], arrows: readonly GridArrow[], startId: string | undefined) {
    const leaving = groupBy(arrows, ({ from }) => from);
    const targets = new Set(arrows.map(({ to }) => to));
    const progress = new Map<string, "open" | "done">(); // "open" while the search is below a node
    const forward: GridArrow[] = [];
    const order: string[] = [];
    function visit(id: string) {
        progress.set(id, "open");
        for (const arrow of leaving.get(id) ?? []) {
            if (progress.get(arrow.to) === "open") continue;
            forward.push(arrow);
            if (!progress.has(arrow.to)) visit(arrow.to);
        }
        progress.set(id, "done");
        order.unshift(id);
    }
    const rank = ({ id, kind }: GridNode) => (id === startId ? 0 : !targets.has(id) ? 1 : kind === "state" ? 2 : 3);
    for (const { id } of [...nodes].sort((a, b) => rank(a) - rank(b))) if (!progress.has(id)) visit(id);
    return { forward, order };
}

// Each node goes one row below the lowest node that leads to it.
function findRows(order: readonly string[], forward: readonly GridArrow[]): Rows {
    const entering = groupBy(forward, ({ to }) => to);
    const leaving = groupBy(forward, ({ from }) => from);
    const before = (id: string) => (entering.get(id) ?? []).map(({ from }) => from);
    const after = (id: string) => (leaving.get(id) ?? []).map(({ to }) => to);
    const rows = new Map<string, number>();
    for (const id of order) rows.set(id, Math.max(-1, ...before(id).map((other) => rows.get(other)!)) + 1);

    // What only leads into a path from the side goes down to where it joins.
    const isLoose = new Map<string, boolean>();
    for (const id of order) isLoose.set(id, before(id).every((other) => isLoose.get(other) && after(other).length === 1));
    for (const id of [...order].reverse()) {
        if (isLoose.get(id) && after(id).length) rows.set(id, Math.min(...after(id).map((other) => rows.get(other)!)) - 1);
    }
    return rows;
}

// Groups of nodes that are connected with each other. The one with the start is first, then the largest.
function findGroups(nodes: readonly GridNode[], arrows: readonly GridArrow[], startId: string | undefined) {
    const groupOf = new Map(nodes.map((node) => [node.id, [node]]));
    for (const { from, to } of arrows) {
        const [group, other] = [groupOf.get(from)!, groupOf.get(to)!];
        if (group === other) continue;
        group.push(...other);
        for (const { id } of other) groupOf.set(id, group);
    }
    const hasStart = (group: readonly GridNode[]) => Number(group.some(({ id }) => id === startId));
    return [...new Set(groupOf.values())].sort((a, b) => hasStart(b) - hasStart(a) || b.length - a.length);
}

// Splits a group into paths. The longest comes first.
function findPaths(ids: ReadonlySet<string>, forward: readonly GridArrow[], rows: Rows): Path[] {
    const leaving = groupBy(forward.filter(({ from, to }) => rows.get(to) === rows.get(from)! + 1), ({ from }) => from);
    const depths = new Map<string, number>(); // how many rows go on below a node
    for (const id of [...ids].sort((a, b) => rows.get(b)! - rows.get(a)!)) {
        depths.set(id, Math.max(-1, ...(leaving.get(id) ?? []).map(({ to }) => depths.get(to) ?? -1)) + 1);
    }
    const left = new Set([...ids].sort((a, b) => rows.get(a)! - rows.get(b)! || depths.get(b)! - depths.get(a)!));
    const paths: Path[] = [];
    for (const start of left) {
        const path: string[] = [];
        for (let id: string | undefined = start; id !== undefined;) {
            path.push(id);
            left.delete(id);
            const next: string[] = (leaving.get(id) ?? []).map(({ to }) => to).filter((to) => left.has(to));
            id = next.sort((a, b) => depths.get(b)! - depths.get(a)!)[0];
        }
        paths.push({ ids: path, first: rows.get(start)!, last: rows.get(path.at(-1)!)! });
    }
    return paths;
}

// How far these columns are from what we want: vertical arrows, few crossings and little width.
function costOf(columns: Columns, arrows: readonly GridArrow[], rows: Rows) {
    const columnOf = new Map(columns.flatMap((paths, column) => paths.flatMap(({ ids }) => ids.map((id) => [id, column] as const))));
    let cost = columns.length / 2;
    const inGap = new Map<number, [start: number, end: number][]>(); // the arrows from one row to the next, by row
    for (const { from, to } of arrows) {
        const [start, end] = [columnOf.get(from), columnOf.get(to)];
        if (start === undefined || end === undefined) continue; // not placed yet
        cost += Math.abs(end - start) + (start === end ? 0 : 1);
        const row = rows.get(from)!;
        if (rows.get(to) !== row + 1) continue;
        const others = inGap.get(row) ?? [];
        cost += 3 * others.filter(([otherStart, otherEnd]) => (start - otherStart) * (end - otherEnd) < 0).length;
        inGap.set(row, [...others, [start, end]]);
    }
    return cost;
}

// The columns with this path added where it costs least: in a new column, or in one with room for it.
function addPath(columns: Columns, path: Path, arrows: readonly GridArrow[], rows: Rows) {
    const hasRoom = (paths: readonly Path[]) => paths.every(({ first, last }) => last + 1 < path.first || path.last + 1 < first);
    let best: { columns: Columns; cost: number } = { columns: [], cost: Infinity };
    const consider = (candidate: Columns) => {
        const cost = costOf(candidate, arrows, rows);
        if (cost < best.cost) best = { columns: candidate, cost };
    };
    for (let at = columns.length; at >= 0; at--) {
        if (at < columns.length && hasRoom(columns[at])) consider(columns.with(at, [...columns[at], path]));
        consider(columns.toSpliced(at, 0, [path]));
    }
    return best;
}

const MAX_ROUNDS = 4;

function findColumns(paths: readonly Path[], arrows: readonly GridArrow[], rows: Rows) {
    let best: { columns: Columns; cost: number } = { columns: [], cost: Infinity };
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
function listLoose(nodes: readonly GridNode[]) {
    const [states, others] = [nodes.filter(({ kind }) => kind === "state"), nodes.filter(({ kind }) => kind !== "state")];
    return Array.from({ length: Math.max(states.length, others.length) }, (_, i) => [states[i], others[i]]).flat()
        .filter((node) => node !== undefined);
}

const MIN_LOOSE_ROWS = 8;

// The place of each node by ID. What needs more than `maxRows` goes on at the top, further to the right.
export function placeInGrid(nodes: readonly GridNode[], arrows: readonly GridArrow[], startId: string | undefined, maxRows: number) {
    const { forward, order } = withoutLoops(nodes, arrows, startId);
    const rows = findRows(order, forward);
    const isConnected = new Set(arrows.flatMap(({ from, to }) => [from, to]));
    const places = new Map<string, Cell>();
    let firstColumn = 0;
    for (const group of findGroups(nodes.filter(({ id }) => isConnected.has(id)), arrows, startId)) {
        const top = Math.min(...group.map(({ id }) => rows.get(id)!));
        const partOf = ({ id }: GridNode) => Math.floor((rows.get(id)! - top) / maxRows);
        for (const [part, members] of [...groupBy(group, partOf)].sort(([a], [b]) => a - b)) {
            const ids = new Set(members.map(({ id }) => id));
            const inPart = (list: readonly GridArrow[]) => list.filter(({ from, to }) => ids.has(from) && ids.has(to));
            const columns = findColumns(findPaths(ids, inPart(forward), rows), inPart(arrows), rows);
            columns.forEach((paths, column) => paths.flatMap((path) => path.ids).forEach((id) =>
                places.set(id, { row: rows.get(id)! - top - part * maxRows, column: firstColumn + column })));
            firstColumn += columns.length;
        }
    }
    const height = Math.min(maxRows, Math.max(MIN_LOOSE_ROWS, ...[...places.values()].map(({ row }) => row + 1)));
    listLoose(nodes.filter(({ id }) => !isConnected.has(id))).forEach(({ id }, index) =>
        places.set(id, { row: index % height, column: firstColumn + Math.floor(index / height) }));
    return places;
}
