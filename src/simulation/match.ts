// The clock of a match. Pure. Practice has no end.
import type { MatchTimes, Period } from "../games/game.ts";

const NEXT: Partial<Record<Period, Period>> = { auto: "pause", pause: "teleop", teleop: "over" };

export function createMatch(times: MatchTimes) {
    let period: Period = "practice";
    let left = Infinity; // seconds of this period
    const lengthOf = (next: Period) => (next === "auto" || next === "pause" || next === "teleop" ? times[next] : Infinity);
    const change = (next: Period) => {
        period = next;
        left = lengthOf(next);
    };
    return {
        start: () => change("auto"),
        practice: () => change("practice"),
        step(seconds: number) {
            left -= seconds;
            if (left <= 0) change(NEXT[period]!);
        },
        state: () => ({ period, left: Number.isFinite(left) ? left : null, isEndgame: period === "over" || (period === "teleop" && left <= times.endgame) }),
        // What the driver station says. In a match, only the clock enables the robot.
        control<Station extends { readonly isEnabled: boolean; readonly mode: string }>(station: Station): Station {
            if (period === "practice") return station;
            return { ...station, isEnabled: period === "auto" || period === "teleop", mode: period === "auto" || period === "pause" ? "autonomous" : "teleop" };
        },
    };
}
export type Match = ReturnType<typeof createMatch>;
