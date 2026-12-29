// The ways from state to state on a board, through any number of triggers. Pure.
import type { Boards, NodeData } from "../types.ts";

export interface Step {
    readonly triggerId: string;
    readonly isInverted: boolean; // with a NOT
}
export interface Path {
    readonly from: string; // the IDs of states
    readonly to: string;
    readonly steps: readonly Step[]; // all must be true at once. None if it only waits until `from` is finished
}

// In the order in which their first arrows were drawn. `isState` tells states from triggers by their ID.
export function pathsOn({ nodes, arrows }: Boards, isState: (itemId: string) => boolean): Path[] {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const after = (node: NodeData) => arrows.filter(({ startNodeId }) => startNodeId === node.id).map(({ endNodeId }) => byId.get(endNodeId)!);

    function* pathsFrom(from: string, node: NodeData, passed: readonly NodeData[]): Generator<Path> {
        for (const next of after(node)) {
            if (isState(next.itemId)) {
                yield { from, to: next.itemId, steps: passed.map(({ itemId, notSide }) => ({ triggerId: itemId, isInverted: notSide !== null })) };
            } else if (!passed.includes(next)) { // going round in a circle adds nothing
                yield* pathsFrom(from, next, [...passed, next]);
            }
        }
    }
    return nodes.filter(({ itemId }) => isState(itemId)).flatMap((node) => [...pathsFrom(node.itemId, node, [])]);
}
