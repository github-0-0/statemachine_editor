// Reefscape, the game of 2025. So far, it is only a field to drive on. The cages do not swing. Tags 4, 5, 14 and 15 look down from the barge.
import { drivingOnly } from "../driving-only.ts";
import type { TagRow } from "../tag-list.ts";

// From 2025-reefscape-welded.json of WPILib.
const TAGS: readonly TagRow[] = [
    [1, 16.698, 0.654, 1.486, 126], [2, 16.698, 7.395, 1.486, -126], [3, 11.562, 8.055, 1.302, -90],
    [4, 9.277, 6.137, 1.868, 0, -30], [5, 9.277, 1.914, 1.868, 0, -30], [6, 13.475, 3.305, 0.308, -60],
    [7, 13.891, 4.025, 0.308, 0], [8, 13.475, 4.744, 0.308, 60], [9, 12.644, 4.744, 0.308, 120],
    [10, 12.228, 4.025, 0.308, 180], [11, 12.644, 3.305, 0.308, -120], [12, 0.852, 0.654, 1.486, 54],
    [13, 0.852, 7.395, 1.486, -54], [14, 8.273, 6.137, 1.868, 180, -30], [15, 8.273, 1.914, 1.868, 180, -30],
    [16, 5.989, -0.005, 1.302, 90], [17, 4.075, 3.305, 0.308, -120], [18, 3.659, 4.025, 0.308, 180],
    [19, 4.075, 4.744, 0.308, 120], [20, 4.906, 4.744, 0.308, 60], [21, 5.322, 4.025, 0.308, 0],
    [22, 4.906, 3.305, 0.308, -60],
];

export const REEFSCAPE = drivingOnly({
    year: 2025, name: "Reefscape", tags: TAGS, times: { auto: 15, pause: 3, teleop: 135, endgame: 20 },
    model: new URL("../../../vendor/advantagescope/field25.glb", import.meta.url).href,
});
