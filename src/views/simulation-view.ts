// The card on the Subsystems tab with the constants to simulate a subsystem.
import { MOTOR_MODELS } from "../core/motors.ts";
import { MECHANISMS, isMechanism, simulatedMotors, simulationOf } from "../core/simulation.ts";
import * as store from "../core/store.ts";
import type { ParamValue, Subsystem } from "../core/types.ts";
import { element, field, select, type SelectOption } from "../ui/controls.ts";
import { keyed } from "../ui/redraw.ts";
import { paramControl } from "./param-fields.ts";

const OPTIONS: readonly SelectOption[] = [["", "No simulation"], ...Object.entries(MECHANISMS).map(([type, { label }]) => [type, label] as const)];

const hint = (text: string) => element("p", text, "inspector-hint");

function motorsHint(subsystem: Subsystem) {
    const motors = simulatedMotors(subsystem);
    if (!motors) return hint("Choose a leader too. Its model and gear ratio are used.");
    const { leader, count, gearRatio, hasOtherModels } = motors;
    const model = MOTOR_MODELS[leader.model];
    return hint(`Also used, from the motors: ${count} × ${model}, gear ratio ${gearRatio}.${hasOtherModels ? ` All motors count as a ${model}.` : ""}`);
}

function constantFields({ id, simulation }: Subsystem) {
    if (!simulation) return [];
    const { mechanism, params } = simulation;
    const save = (key: string, value: ParamValue) => store.edit(id, ({ simulation: current }: Subsystem): Partial<Subsystem> =>
        (current?.mechanism === mechanism ? { simulation: { mechanism, params: { ...current.params, [key]: value } } } : {}));
    return MECHANISMS[mechanism].params.map((param) => {
        const [key, label] = param;
        return keyed(key, field(label, paramControl(param, params, (value) => save(key, value))));
    });
}

export function simulationCard(subsystem: Subsystem) {
    const { id, name, simulation } = subsystem;
    const card = keyed("simulation", element("div", "", "subsystem glass no-active"));
    const choose = (type: string) => store.edit(id, ({ simulation: current }: Subsystem): Partial<Subsystem> =>
        ({ simulation: isMechanism(type) ? simulationOf(type, current) : undefined }));
    card.append(
        element("h3", `${name} simulation`),
        keyed("mechanism", field("Mechanism", select(OPTIONS, simulation?.mechanism, choose))),
        ...constantFields(subsystem),
    );
    if (!simulation) return card;
    const note = MECHANISMS[simulation.mechanism].hint;
    card.append(...(note ? [hint(note)] : []), motorsHint(subsystem));
    return card;
}
