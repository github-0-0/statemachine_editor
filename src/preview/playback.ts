// Shows the field simulation at an even pace. Its states come in steps of different length, above all with robot code, and
// not when the screen wants to draw. So the view is a little late, and draws what was between two of them. Pure.
import type { Placed } from "../games/game.ts";
import { add, scaled } from "../simulation/vectors.ts";
import type { ShownCamera } from "../simulation/worker.ts";
import type { WorldState } from "../simulation/world.ts";

// What there is to draw at one time.
export interface Moment {
    readonly state: WorldState;
    readonly positions: ReadonlyMap<string, number>; // of the joints that the simulation moves, by the subsystem's ID
    readonly edges: Float32Array | null; // of all colliders, if they are shown
    readonly cameras: readonly ShownCamera[];
}

const DELAY = 0.04; // seconds that the view is late. Longer than the world usually takes for a step
const KEPT = 12; // moments. Nothing is drawn while the tab is hidden, but new ones still come
const PAUSE = 0.15; // seconds. If the world is so much off its usual time, it stood still
const FOLLOW = 0.05; // how much of a difference to the clock of the world counts with each moment

type Rotation = Placed["rotation"];

const between = (a: number, b: number, share: number) => a + (b - a) * share;

function rotationBetween(a: Rotation, b: Rotation, share: number): Rotation {
    const isOpposite = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0; // the same rotation, but the long way around
    const [x, y, z, w] = (["x", "y", "z", "w"] as const).map((key) => between(isOpposite ? -a[key] : a[key], b[key], share));
    const size = Math.hypot(x, y, z, w);
    return { x: x / size, y: y / size, z: z / size, w: w / size };
}

// With everything else as it is in `b`.
const placeBetween = <P extends Placed>(a: Placed, b: P, share: number): P => ({
    ...b, position: add(scaled(a.position, 1 - share), scaled(b.position, share)), rotation: rotationBetween(a.rotation, b.rotation, share),
});

function momentBetween(a: Moment, b: Moment, share: number): Moment {
    const pieces = new Map(a.state.pieces.map((piece) => [piece.id, piece]));
    return {
        ...b,
        state: {
            ...b.state,
            robot: placeBetween(a.state.robot, b.state.robot, share),
            pieces: b.state.pieces.map((piece) => placeBetween(pieces.get(piece.id) ?? piece, piece, share)),
            moving: b.state.moving.map((ofOne, i) => ofOne.map((place, part) => placeBetween(a.state.moving[i][part], place, share))),
        },
        positions: new Map([...b.positions].map(([id, position]) => [id, between(a.positions.get(id) ?? position, position, share)])),
    };
}

// `now` is always in seconds, of any clock.
export function createPlayback() {
    let moments: Moment[] = []; // the newest is the last
    let ahead: number | null = null; // how much the clock of the world is ahead of the other one

    const timeAt = (now: number) => now + (ahead ?? 0) - DELAY; // of the world that is drawn

    return {
        add(moment: Moment, now: number) {
            const isNewWorld = moment.state.seconds < (moments.at(-1)?.state.seconds ?? 0);
            moments = isNewWorld ? [moment] : [...moments.slice(1 - KEPT), moment];
            const difference = moment.state.seconds - now;
            const hasPaused = ahead === null || Math.abs(difference - ahead) > PAUSE;
            ahead = hasPaused ? difference : between(ahead!, difference, FOLLOW);
        },
        // What to draw now, or null if nothing came yet.
        at(now: number): Moment | null {
            const time = timeAt(now);
            const next = moments.findIndex(({ state }) => state.seconds > time);
            if (next === -1) return moments.at(-1) ?? null;
            if (next === 0) return moments[0];
            const [a, b] = [moments[next - 1], moments[next]];
            return momentBetween(a, b, (time - a.state.seconds) / (b.state.seconds - a.state.seconds));
        },
        // Whether it stands still until the next one comes.
        isOver: (now: number) => timeAt(now) >= (moments.at(-1)?.state.seconds ?? -Infinity),
        clear() {
            moments = [];
            ahead = null;
        },
    };
}
