// Each state machine has one state with this name, always on the board. The machine starts in it. It can be neither
// renamed nor deleted.
export const DEFAULT_STATE = "DEFAULT";
export const DEFAULT_STAYS = `${DEFAULT_STATE} stays as it is: each state machine starts in it.`;

export const isDefaultState = (entity) => entity?.kind === "state" && entity.name === DEFAULT_STATE;

const FIRST_PLACE = [100, 20]; // where placement.js puts the first state too
const SIZE = [120, 60];
const LAST_PLACE = [3000, 3800]; // still on the board
const GAP = 40;
const STEP = 40;

const widthOf = (name) => 40 + 14 * name.length; // rather too wide, because text cannot be measured here

function* allPlaces() {
    for (let x = FIRST_PLACE[0]; x <= LAST_PLACE[0]; x += STEP) for (let y = FIRST_PLACE[1]; y <= LAST_PLACE[1]; y += STEP) yield [x, y];
}

// A free place close to the top left corner of what is on the board.
function freePlace(boxes) {
    if (!boxes.length) return FIRST_PLACE;
    const smallest = (axis) => Math.min(...boxes.map(({ position }) => position[axis]));
    const corner = [smallest(0), smallest(1)];
    const isFree = ([x, y]) => boxes.every(({ position: [left, top], width }) =>
        x >= left + width + GAP || left >= x + SIZE[0] + GAP || y >= top + SIZE[1] + GAP || top >= y + SIZE[1] + GAP);
    const distance = ([x, y]) => Math.hypot(x - corner[0], y - corner[1]);
    return [...allPlaces()].filter(isFree).sort((a, b) => distance(a) - distance(b))[0] ?? FIRST_PLACE;
}

function freeId(id, project) {
    const taken = new Set([...project.items, ...project.nodes, ...project.arrows, ...project.notBlocks,
        ...project.items.flatMap(({ followers = [], substates = [] }) => [...followers, ...substates])].map((object) => object.id));
    while (taken.has(id)) id += "-2";
    return id;
}

function withDefaultState(project, { id: machineId, defaultStateId }) {
    const states = project.items.filter((item) => item.kind === "state" && item.machineId === machineId);
    let state = states.find(isDefaultState);
    let { items } = project;
    if (!state) {
        // Before, any state could be the default one. It keeps its arrows and substates, and gets the name.
        const chosen = states.find(({ id }) => id === defaultStateId);
        state = { ...(chosen ?? { id: freeId(`${machineId}-default`, project), kind: "state", machineId }), name: DEFAULT_STATE };
        // A new one goes before the other states.
        const place = states.length ? items.indexOf(states[0]) : items.length;
        items = chosen ? items.map((item) => (item === chosen ? state : item)) : items.toSpliced(place, 0, state);
    }
    if (project.nodes.some(({ itemId }) => itemId === state.id)) return { ...project, items };

    const byId = new Map(items.map((item) => [item.id, item]));
    const boxes = [
        ...project.nodes.map(({ itemId, position }) => ({ position, item: byId.get(itemId) }))
            .filter(({ item }) => item.machineId === machineId).map(({ item, position }) => ({ position, width: widthOf(item.name) })),
        ...project.notBlocks.filter((block) => block.machineId === machineId).map(({ position }) => ({ position, width: SIZE[1] })),
    ];
    const node = { id: freeId(`${state.id}-node`, project), itemId: state.id, position: freePlace(boxes), notSide: null };
    return { ...project, items, nodes: [node, ...project.nodes] };
}

// Gives each state machine of a project its default state, if it has none on the board yet.
export function withDefaultStates(project) {
    const machines = project.items.filter(({ kind }) => kind === "machine");
    const result = machines.reduce(withDefaultState, project);
    return { ...result, items: result.items.map(({ defaultStateId, ...item }) => item) };
}
