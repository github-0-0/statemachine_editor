// What the robot library needs to simulate a subsystem: the constants of MechanismConfigs.java that no other setting has.
// The gear ratio and the number and model of the motors come from the motors themselves.
import { defaultParams, type Param, type Template } from "./registry.ts";
import { isSwerve } from "./swerve.ts";
import * as store from "./store.ts";
import type { Finding, MechanismType, Motor, Params, Simulation, Subsystem } from "./types.ts";

interface Mechanism extends Template {
    readonly range?: readonly [min: string, max: string]; // the params with the two ends of its travel
}

// These have no usual value. 0 is still to be entered.
const MUST_BE_ENTERED = { min: 0 };
const INERTIA: Param = ["momentOfInertia", "Moment of inertia (lb·in²)", "number", 0, MUST_BE_ENTERED];

// The units are fixed, so that another unit basis does not change what a number means.
export const MECHANISMS: Readonly<Record<MechanismType, Mechanism>> = {
    elevator: { label: "Elevator", range: ["minHeight", "maxHeight"], params: [
        ["sprocketRadius", "Sprocket radius (in)", "number", 0, MUST_BE_ENTERED],
        ["minHeight", "Min height (in)", "number", 0], ["maxHeight", "Max height (in)", "number", 0],
        ["carriageMass", "Carriage mass (lb)", "number", 0, MUST_BE_ENTERED]] },
    arm: { label: "Arm", range: ["minAngle", "maxAngle"], hint: "At 0 degrees, the arm is horizontal.", params: [
        ["minAngle", "Min angle (deg)", "number", 0], ["maxAngle", "Max angle (deg)", "number", 0],
        ["cogDistance", "Pivot to center of gravity (in)", "number", 0, MUST_BE_ENTERED], INERTIA] },
    roller: { label: "Roller", params: [INERTIA] },
};

export const isMechanism = (type: unknown): type is MechanismType => typeof type === "string" && Object.hasOwn(MECHANISMS, type);

// Another mechanism keeps the values that both have.
export function simulationOf(mechanism: MechanismType, previous?: Simulation): Simulation {
    return { mechanism, params: defaultParams(MECHANISMS[mechanism], previous && MECHANISMS[previous.mechanism], previous?.params) };
}

// Changes some of the constants, if the subsystem still has this mechanism.
export const editConstants = (id: string, mechanism: MechanismType, changes: Params) =>
    store.edit(id, ({ simulation }: Subsystem): Partial<Subsystem> =>
        (simulation?.mechanism === mechanism ? { simulation: { mechanism, params: { ...simulation.params, ...changes } } } : {}));

export interface SimulatedMotors {
    readonly leader: Motor;
    readonly count: number;
    readonly gearRatio: number;
    readonly hasOtherModels: boolean;
}

// The motors of a subsystem as its simulation sees them, or undefined without a leader.
export function simulatedMotors({ motorId, followers = [] }: Subsystem): SimulatedMotors | undefined {
    const leader = store.getAs("motor", motorId);
    if (!leader) return undefined;
    const others = followers.map((follower) => store.getAs("motor", follower.motorId)).filter((motor) => motor !== undefined);
    return {
        leader, count: 1 + others.length, gearRatio: Number(leader.config?.["Feedback.SensorToMechanismRatio"] ?? 1),
        hasOtherModels: others.some(({ model }) => model !== leader.model),
    };
}

// The settings that a simulation cannot work without. Both ends of the travel are missing while they are the same.
export function missingConstants({ mechanism, params }: Simulation): Param[] {
    const { params: schema, range } = MECHANISMS[mechanism];
    const hasNoTravel = range && params[range[0]] === params[range[1]];
    return schema.filter(([key, , , , limits]) => (limits === MUST_BE_ENTERED ? !params[key] : hasNoTravel && range.includes(key)));
}

function rangeProblem(id: string, name: string, mechanism: MechanismType, params: Params): Finding[] {
    const { range } = MECHANISMS[mechanism];
    if (!range || params[range[0]] <= params[range[1]]) return [];
    return [{ text: `${name} is simulated with a minimum above its maximum`, entityId: id, path: ["simulation", range[0]] }];
}

// WPILib refuses to simulate a gear ratio below 0.
function gearProblem(subsystem: Subsystem): Finding[] {
    const motors = simulatedMotors(subsystem);
    if (!motors || motors.gearRatio > 0) return [];
    return [{ text: `${subsystem.name} cannot be simulated with the negative gear ratio of ${motors.leader.name}`, entityId: motors.leader.id, path: [] }];
}

export function simulationProblems(): Finding[] {
    return store.list("subsystem").filter((subsystem) => !isSwerve(subsystem)).flatMap((subsystem) => {
        const { id, name, simulation } = subsystem;
        return simulation ? [...rangeProblem(id, name, simulation.mechanism, simulation.params), ...gearProblem(subsystem)] : [];
    });
}
