// Works out where the robot is on a path after some time, to show it in the 3D preview. Pure.
// It follows the limits of the path, but knows nothing about the robot's motors, and leaves out constraint zones and
// "point towards" zones. So the time is about right, but not the one that PathPlanner works out.
import { placeOnPath, wrapAngle, type FieldPath, type Place } from "./path-file.ts";

export interface FieldPose extends Place {
    readonly heading: number; // in degrees counterclockwise, 0 points away from the blue alliance
}
export interface Drive {
    readonly seconds: number;
    readonly line: readonly Place[];
    readonly at: (seconds: number) => FieldPose;
}
interface Sample extends FieldPose {
    readonly speedLimit: number;
    readonly step: number; // meters since the sample before
}

const STEPS = 40; // for each waypoint
const SLOWEST = 0.01; // m/s, so that the robot never needs forever
const RADIANS = Math.PI / 180;

const mix = (from: number, to: number, part: number) => from + (to - from) * part;
const mixAngles = (from: number, to: number, part: number) => from + wrapAngle(to - from) * part;
const above = (value: number | undefined, fallback: number) => (value !== undefined && value > 0 ? value : fallback);

// The robot turns from one heading to the next the shorter way, starting and ending gently, as in PathPlannerLib.
function headingOn({ rotationTargets, idealStartingState, goalEndState, waypoints }: FieldPath, position: number) {
    const headings = [
        { at: 0, heading: idealStartingState.rotation },
        ...rotationTargets.map(({ waypointRelativePos, rotationDegrees }) => ({ at: waypointRelativePos, heading: rotationDegrees })),
        { at: waypoints.length - 1, heading: goalEndState.rotation },
    ];
    const next = Math.max(headings.findIndex(({ at }) => at >= position), 1);
    const [from, to] = [headings[next - 1], headings[next]];
    const part = to.at > from.at ? (position - from.at) / (to.at - from.at) : 1;
    return mixAngles(from.heading, to.heading, (1 - Math.cos(part * Math.PI)) / 2);
}

function samplesOf(path: FieldPath, acceleration: number): Sample[] {
    const { maxVelocity, maxAngularVelocity } = path.globalConstraints ?? {};
    const fastest = above(maxVelocity, 3);
    const turnRate = above(maxAngularVelocity, 540);
    const count = (path.waypoints.length - 1) * STEPS;
    const poses = Array.from({ length: count + 1 }, (_, i): FieldPose => ({ ...placeOnPath(path, i / STEPS), heading: headingOn(path, i / STEPS) }));
    const stepTo = (i: number) => (i > 0 && i <= count ? Math.hypot(poses[i].x - poses[i - 1].x, poses[i].y - poses[i - 1].y) : 0);
    const directionTo = (i: number) => Math.atan2(poses[i].y - poses[i - 1].y, poses[i].x - poses[i - 1].x) / RADIANS;
    return poses.map((pose, i) => {
        const step = stepTo(i);
        const nextStep = stepTo(i + 1);
        const bend = step && nextStep ? Math.abs(wrapAngle(directionTo(i + 1) - directionTo(i))) * RADIANS / ((step + nextStep) / 2) : 0;
        const turn = step ? Math.abs(wrapAngle(pose.heading - poses[i - 1].heading)) / step : 0; // degrees for each meter
        const speedLimit = Math.min(fastest, bend ? Math.sqrt(acceleration / bend) : Infinity, turn ? turnRate / turn : Infinity);
        return { ...pose, step, speedLimit };
    });
}

export function driveAlong(path: FieldPath): Drive {
    const acceleration = above(path.globalConstraints?.maxAcceleration, 3);
    const samples = samplesOf(path, acceleration);
    const last = samples.length - 1;

    // As fast as the limits allow, but only as fast as the robot can get from the start, and can still brake.
    const speeds = samples.map(({ speedLimit }) => speedLimit);
    speeds[0] = Math.min(speeds[0], path.idealStartingState.velocity);
    speeds[last] = Math.min(speeds[last], path.goalEndState.velocity);
    const reachable = (speed: number, step: number) => Math.sqrt(speed ** 2 + 2 * acceleration * step);
    for (let i = 1; i <= last; i++) speeds[i] = Math.min(speeds[i], reachable(speeds[i - 1], samples[i].step));
    for (let i = last; i > 0; i--) speeds[i - 1] = Math.min(speeds[i - 1], reachable(speeds[i], samples[i].step));

    const times = [0];
    for (let i = 1; i <= last; i++) times.push(times[i - 1] + samples[i].step / Math.max((speeds[i - 1] + speeds[i]) / 2, SLOWEST));
    const poseOf = ({ x, y, heading }: Sample): FieldPose => ({ x, y, heading: wrapAngle(heading) });
    return {
        seconds: times[last],
        line: samples.map(({ x, y }) => ({ x, y })),
        at(seconds) {
            const next = times.findIndex((time) => time >= seconds);
            if (next === 0) return poseOf(samples[0]);
            if (next < 0) return poseOf(samples[last]);
            const [from, to] = [samples[next - 1], samples[next]];
            const part = (seconds - times[next - 1]) / (times[next] - times[next - 1]);
            return { x: mix(from.x, to.x, part), y: mix(from.y, to.y, part), heading: wrapAngle(mixAngles(from.heading, to.heading, part)) };
        },
    };
}
