// Continuous elevators: no ratio ties the stages together. One rope pulls the last stage, and every stage sits as low as
// the hardstops allow. So the last stage slides first, and at the end of its travel it lifts the one that it sits on.
//
// The CAD says this by what is missing: stages that slide along the same line, without a relation. The hardstops are the
// limits of their mates. Pure: no graphics here.
import type { Vector } from "../core/types.ts";
import type { Linkage, Part } from "./types.ts";

// One stage, measured upward. `way` is -1 if its joint counts downward.
interface Stage {
    readonly name: string;
    readonly way: 1 | -1;
    readonly lowest: number;
    readonly highest: number;
}

const PARALLEL = 0.9999; // the cosine of the largest angle between two stages, about 0.8 degrees
const dot = (a: Vector, b: Vector) => a.reduce((sum, n, index) => sum + n * b[index], 0);

// Slides on its own. Whatever a relation or a linkage moves is not free to be lifted.
const isFree = ({ joint, leader, followers, linkage }: Part) => joint.motion === "linear" && !leader && !followers.length && !linkage;

// Up is Y in the view. A stage that lies flat extends toward its farther limit.
function upwardWay({ joint: { axis, limits } }: Part): 1 | -1 {
    const height = axis![1];
    if (Math.abs(height) > 0.01) return height > 0 ? 1 : -1;
    return limits && -limits[0] > limits[1] ? -1 : 1;
}

function stageOf(part: Part, way: 1 | -1): Stage {
    const [min, max] = part.joint.limits ?? [-Infinity, Infinity];
    const [lowest, highest] = way === 1 ? [min, max] : [-max, -min];
    return { name: part.joint.name, way, lowest, highest };
}

// A stage and all that it lifts, from the top down.
function stagesBelow(top: Part, parts: ReadonlyMap<string, Part>): Stage[] {
    const way = upwardWay(top);
    const stages = [stageOf(top, way)];
    for (let at = top; isFree(at) && stages.at(-1)!.highest < Infinity;) {
        const next = parts.get(at.joint.parent!);
        if (!next || !isFree(next)) break;
        const along = dot(next.joint.axis!, top.joint.axis!);
        if (Math.abs(along) < PARALLEL) break;
        stages.push(stageOf(next, along > 0 ? way : way === 1 ? -1 : 1));
        at = next;
    }
    return stages;
}

const sum = (numbers: readonly number[]) => numbers.reduce((total, n) => total + n, 0);

// How far each stage is out in its own joint if the top one is `height` above its place in the exported pose.
function spread(stages: readonly Stage[], height: number) {
    const values = new Map<string, number>();
    let left = height;
    for (const [index, { name, way, lowest, highest }] of [...stages.entries()].reverse()) {
        const above = sum(stages.slice(0, index).map((stage) => stage.highest));
        // Without a hardstop below, a stage rests where it was exported.
        const floor = index && lowest === -Infinity ? 0 : lowest;
        const own = Math.max(floor, Math.min(highest, left - above));
        values.set(name, own * way + 0); // adding 0 avoids -0
        left -= own;
    }
    return values;
}

function limitsOf(stages: readonly Stage[]): readonly [min: number, max: number] | null {
    const lowest = sum(stages.map((stage, index) => (index && stage.lowest === -Infinity ? 0 : stage.lowest)));
    const highest = sum(stages.map((stage) => stage.highest));
    if (lowest === -Infinity && highest === Infinity) return null;
    return stages[0].way === 1 ? [lowest, highest] : [-highest, -lowest];
}

// Finds the stages that lift each other. The value of a driving stage is its whole distance, with the stages below it.
export function findContinuousElevators(parts: ReadonlyMap<string, Part>): Linkage[] {
    const below = new Map([...parts].filter(([, part]) => isFree(part)).map(([name, part]) => [name, stagesBelow(part, parts)]));
    const bottoms = new Set([...below.values()].filter((stages) => stages.length > 1).map((stages) => stages.at(-1)!.name));
    return [...bottoms].map((bottom) => {
        const names = [...below].filter(([, stages]) => stages.at(-1)!.name === bottom).map(([name]) => name);
        return {
            parts: new Map(names.map((name) => [name, parts.get(name)!])),
            // Stages above the driving one stay where they are on it.
            pose: (driver, value) => {
                const stages = below.get(driver)!;
                return new Map([...names.map((name) => [name, 0] as const), ...spread(stages, value * stages[0].way)]);
            },
            limitsOf: (driver) => limitsOf(below.get(driver)!),
            liftedBy: (driver) => below.get(driver)!.slice(1).map(({ name }) => name),
        };
    });
}
