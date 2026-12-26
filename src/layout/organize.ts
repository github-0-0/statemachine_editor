// Works out a tidy board: paths go down, a state and a trigger in turn. Pure: no board here, so Node can test it.
import type { Size } from "../core/types.ts";
import { placeInGrid, type GridArrow } from "./grid.ts";
import { drawPlan, type LayoutNode, type Plan } from "./routes.ts";

const ROW_HEIGHT = 5; // squares, with the usual gap
const FEWEST_ROWS = 6;

// Sizes are in squares, see drawPlan(). `startId` is the node to begin with. Returns null if there is no room on a board
// of this size.
export function planLayout(nodes: readonly LayoutNode[], arrows: readonly GridArrow[], startId: string | undefined, [boardWidth, boardHeight]: Size): Plan | null {
    // An even number, so that states stay beside states where a long path goes on at the top.
    let maxRows = Math.floor(boardHeight / ROW_HEIGHT / 2) * 2;
    for (; maxRows >= FEWEST_ROWS; maxRows -= 2) {
        const plan = drawPlan(nodes, arrows, placeInGrid(nodes, arrows, startId, maxRows));
        if (plan.width > boardWidth) return null; // fewer rows would only make it wider
        if (plan.height <= boardHeight) return plan;
    }
    return null;
}
