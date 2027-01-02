// Crescendo, the game of 2024. So far, it is only a field to drive on. The chains of the stage do not swing.
import { drivingOnly } from "../driving-only.ts";
import type { TagRow } from "../tag-list.ts";

// From 2024-crescendo.json of WPILib.
const TAGS: readonly TagRow[] = [
    [1, 15.079, 0.245, 1.356, 120], [2, 16.185, 0.883, 1.356, 120], [3, 16.579, 4.982, 1.451, 180],
    [4, 16.579, 5.547, 1.451, 180], [5, 14.701, 8.203, 1.356, -90], [6, 1.841, 8.203, 1.356, -90],
    [7, -0.038, 5.547, 1.451, 0], [8, -0.038, 4.982, 1.451, 0], [9, 0.356, 0.883, 1.356, 60],
    [10, 1.461, 0.245, 1.356, 60], [11, 11.904, 3.712, 1.321, -60], [12, 11.904, 4.497, 1.321, 60],
    [13, 11.22, 4.104, 1.321, 180], [14, 5.321, 4.104, 1.321, 0], [15, 4.641, 4.497, 1.321, 120],
    [16, 4.641, 3.712, 1.321, -120],
];

export const CRESCENDO = drivingOnly({
    year: 2024, name: "Crescendo", tags: TAGS, times: { auto: 15, pause: 3, teleop: 135, endgame: 20 },
    model: new URL("../../../vendor/advantagescope/field24.glb", import.meta.url).href,
});
