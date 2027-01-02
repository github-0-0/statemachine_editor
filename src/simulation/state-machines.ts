// Runs the state machines of a project as the classes StateMachine and SmTrigger of the robot library do. Pure.
import type { Check, MachineCode, StateCode, TransitionCode } from "./project-code.ts";

// What the machines can see and do outside.
export interface Surroundings {
    isPressed(button: string): boolean;
    isTripped(sensorId: string): boolean;
    hasTarget(sensorId: string): boolean; // whether this camera sees an AprilTag
    isNear(subsystemId: string, tolerance: number | null): boolean; // to what it was told to reach
    amperes(subsystemId: string): number;
    isDone(subsystemId: string, substateId: string): boolean;
    enter(subsystemId: string, substateId: string): void;
}

// Of a machine that was started.
export interface MachineState {
    readonly stateId: string;
    readonly seconds: number; // since it was entered
    readonly awaited: readonly string[]; // the subsystems and machines that must still get there before any way out opens
}

interface Running {
    readonly code: MachineCode;
    state: StateCode | null; // null until it is started
    target: StateCode | null;
    enteredAt: number;
    readonly openDecisions: Set<string>;
    readonly trueSince: Map<Check, number>; // for those that must be true for some time
}

export function createStateMachines(machines: readonly MachineCode[], around: Surroundings) {
    const running = new Map(machines.map((code): [string, Running] =>
        [code.id, { code, state: null, target: null, enteredAt: 0, openDecisions: new Set(), trueSince: new Map() }]));
    let now = 0; // seconds

    const stateIn = ({ code }: Running, id: string) => code.states.find((state) => state.id === id) ?? null;
    const waysOut = ({ code }: Running, state: StateCode) => code.transitions.filter(({ from }) => from === state.id);

    /* ---- The way to the target ---- */
    // The transitions of the shortest way, or null without one. As the library does, this looks at states in the order of
    // their names.
    function wayTo(machine: Running, from: StateCode | null, target: StateCode): TransitionCode[] | null {
        if (!from) return null;
        const cameBy = new Map<StateCode, TransitionCode | null>([[from, null]]);
        const open = [from];
        for (let state = open.shift(); state; state = open.shift()) {
            if (state === target) break;
            const next = waysOut(machine, state).map((transition) => ({ transition, to: stateIn(machine, transition.to)! }))
                .sort((a, b) => (a.to.name < b.to.name ? -1 : 1));
            for (const { transition, to } of next) {
                if (cameBy.has(to)) continue;
                cameBy.set(to, transition);
                open.push(to);
            }
        }
        if (!cameBy.has(target)) return null;
        const way: TransitionCode[] = [];
        for (let by = cameBy.get(target); by; by = cameBy.get(stateIn(machine, by.from)!)) way.unshift(by);
        return way;
    }

    // Opens only the decisions of the next step.
    function openDecisions(machine: Running) {
        machine.openDecisions.clear();
        const [next] = (machine.target && wayTo(machine, machine.state, machine.target)) ?? [];
        for (const { condition, isInverted } of next?.ways.flat() ?? []) if (condition.type === "decision" && !isInverted) machine.openDecisions.add(condition.id);
    }

    /* ---- Going from state to state ---- */
    const defaultOf = ({ code }: Running) => code.states.find(({ isDefault }) => isDefault) ?? null;

    function enter(machine: Running, next: StateCode, isStart: boolean) {
        Object.assign(machine, { state: next, enteredAt: now });
        machine.trueSince.clear();
        openDecisions(machine);
        for (const [id, substateId] of Object.entries(next.substates)) around.enter(id, substateId);
        for (const [id, stateId] of Object.entries(next.machines)) setTarget(running.get(id)!, stateId, isStart);
    }

    // A machine on top that starts does not know where this one was left. If there is no way to the target from there, it
    // stays until the next one. Elsewhere, the robot code would stop with an error, and here it stays too.
    function setTarget(machine: Running, stateId: string, isStart: boolean) {
        const target = stateIn(machine, stateId);
        if (!target) return;
        if (!wayTo(machine, machine.state ?? defaultOf(machine), target)) {
            if (isStart) machine.target = null;
            return openDecisions(machine);
        }
        machine.target = target;
        openDecisions(machine);
        if (!machine.state) start(machine);
    }
    function start(machine: Running) {
        const first = defaultOf(machine);
        if (first) enter(machine, first, true);
    }

    /* ---- Triggers ---- */
    // What this state told to go somewhere and is not there yet.
    function awaitedBy(state: StateCode): string[] {
        return state.awaited.filter((id) => {
            const below = running.get(id);
            if (!below) return !around.isDone(id, state.substates[id]);
            if (state.isDefault && !below.target) return false; // it may never get there
            return below.state?.id !== state.machines[id] || !isFinished(below.state);
        });
    }
    const isFinished = (state: StateCode) => awaitedBy(state).length === 0;

    function isTrue(machine: Running, { condition }: Check): boolean {
        switch (condition.type) {
            case "button": return around.isPressed(condition.button);
            case "sensor": return around.isTripped(condition.sensorId) !== condition.isInverted;
            case "target": return around.hasTarget(condition.sensorId);
            case "near": return around.isNear(condition.subsystemId, condition.tolerance);
            case "current": return around.amperes(condition.subsystemId) > condition.amps;
            case "timer": return now - machine.enteredAt >= condition.seconds;
            case "finished": return isFinished(machine.state!);
            case "arrived": {
                const { state = null, target = null } = running.get(condition.machineId) ?? {};
                return state !== null && state === target && isFinished(state);
            }
            case "decision": return machine.openDecisions.has(condition.id);
            case "never": return false;
        }
    }

    function read(machine: Running, check: Check): boolean {
        const { trueSince } = machine;
        const isNow = isTrue(machine, check);
        if (!isNow) trueSince.delete(check);
        else if (!trueSince.has(check)) trueSince.set(check, now);
        return (isNow && now - trueSince.get(check)! >= check.hold) !== check.isInverted;
    }

    // All are read, also after one that is false, because each remembers since when it is true.
    const isOpen = (machine: Running, { ways }: TransitionCode) =>
        ways.map((way) => way.map((check) => read(machine, check)).every(Boolean)).some(Boolean) && isFinished(machine.state!);

    function step(machine: Running) {
        if (!machine.state) return;
        const next = waysOut(machine, machine.state).find((transition) => isOpen(machine, transition));
        if (next) enter(machine, stateIn(machine, next.to)!, false);
        const below = new Set(machine.code.states.flatMap((state) => Object.keys(state.machines)));
        for (const id of below) step(running.get(id)!);
    }

    return {
        start(machineId: string) {
            const machine = running.get(machineId);
            if (machine) start(machine);
        },
        // One loop of the robot code for this machine and all below it.
        step(machineId: string, seconds: number) {
            now += seconds;
            const machine = running.get(machineId);
            if (machine) step(machine);
        },
        // By the ids of the machines.
        states: (): Record<string, MachineState> => Object.fromEntries([...running].flatMap(([id, { state, enteredAt }]) =>
            (state ? [[id, { stateId: state.id, seconds: now - enteredAt, awaited: awaitedBy(state) }]] : []))),
    };
}
export type StateMachines = ReturnType<typeof createStateMachines>;
