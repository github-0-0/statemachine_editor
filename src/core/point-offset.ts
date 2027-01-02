// Moves and turns several points of the swerve drive together.
import { placeAt, wrapAngle } from "./path-file.ts";
import { GO_TO_POINT, drives } from "./path-substates.ts";
import * as store from "./store.ts";
import type { Params, Subsystem } from "./types.ts";

export interface PointOffset {
    // "robot": as the robot faces at each point. "field": along X and Y of the field, the same for all.
    readonly along: "robot" | "field";
    readonly forward: number; // meters, or along X
    readonly left: number; // meters, or along Y
    readonly turn: number; // degrees counterclockwise, about the middle of the robot
}
export const NO_OFFSET: PointOffset = { along: "robot", forward: 0, left: 0, turn: 0 };

const toMillimeters = (value: number) => Math.round(value * 1000) / 1000;

// The params of a point after the offset. The robot moves first and then turns.
export function offsetParams(params: Params, { along, forward, left, turn }: PointOffset): Params {
    const heading = Number(params.heading);
    const direction = along === "robot" ? heading : 0;
    const ahead = placeAt({ x: Number(params.x), y: Number(params.y) }, direction, forward);
    const { x, y } = placeAt(ahead, direction + 90, left);
    return { ...params, x: toMillimeters(x), y: toMillimeters(y), heading: turn ? toMillimeters(wrapAngle(heading + turn)) : heading };
}

// Offsets the points with these IDs of their substates, as one change.
export function offsetPoints(ids: ReadonlySet<string>, offset: PointOffset) {
    for (const { id } of drives()) {
        store.edit(id, ({ substates = [] }: Subsystem) => ({
            substates: substates.map((substate) => (ids.has(substate.id) && substate.templateId === GO_TO_POINT
                ? { ...substate, params: offsetParams(substate.params, offset) } : substate)),
        }));
    }
}
