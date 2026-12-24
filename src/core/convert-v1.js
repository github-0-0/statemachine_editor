// Converts saves from the old editor (t.js, version 1) to the current format.
// Pure: the same save always gives the same result, and the input is never changed.
// Returns { project, notes }. The notes list everything the user should check.
import { FORMAT, VERSION } from "./validate.js";
import { isPort, maxPort } from "./devices.js";
import { SUBSTATE_TEMPLATES, TRIGGER_TEMPLATES, defaultParams, isParamValue } from "./registry.js";

const OLD_FORMATS = ["monophonic-project", "staticvoid-project"];

// Phoenix 6 has no exponential velocity control, so VELOCITY_EXPONENTIAL has no template.
const MODES = {
    NEUTRAL: "talonfx.neutral",
    DUTY_CYCLE: "talonfx.duty_cycle",
    VOLTAGE: "talonfx.voltage",
    TORQUE_CURRENT_FOC: "talonfx.torque_current_foc",
    VELOCITY_VOLTAGE: "talonfx.velocity_voltage",
    VELOCITY_TORQUE_CURRENT_FOC: "talonfx.velocity_torque_current_foc",
    VELOCITY_TRAPEZOIDAL: "talonfx.velocity_motion_magic",
    VELOCITY_TRAPEZOIDAL_FOC: "talonfx.velocity_motion_magic_torque_current_foc",
    POSITION_VOLTAGE: "talonfx.position_voltage",
    POSITION_TORQUE_CURRENT_FOC: "talonfx.position_torque_current_foc",
    POSITION_TRAPEZOIDAL: "talonfx.position_motion_magic",
    POSITION_TRAPEZOIDAL_FOC: "talonfx.position_motion_magic_torque_current_foc",
    POSITION_EXPONENTIAL: "talonfx.position_motion_magic_expo",
    POSITION_EXPONENTIAL_FOC: "talonfx.position_motion_magic_expo_torque_current_foc",
};

// Old triggers did not record their template, so it is recognised by its properties:
// old property name to [parameter, unit]. The first `needs` properties must be present.
const TRIGGERS = [
    { templateId: "button", needs: 1, properties: { Button: ["buttonName", ""], Debounce: ["debounceSec", "s"] } },
    { templateId: "beam_break", needs: 1, properties: { "DIO Port": ["sensorId", "ID"] } },
    { templateId: "at_setpoint", needs: 2, properties: {
        Subsystem: ["subsystemId", ""], Tolerance: ["tolerance", null], "Hold Time": ["holdTimeSec", "s"] } },
    { templateId: "current_spike", needs: 1, properties: {
        Threshold: ["thresholdAmps", "A"], Debounce: ["debounceSec", "s"], Subsystem: ["subsystemId", ""] } },
    { templateId: "vision_aligned", needs: 2, properties: { "Max Dist": ["maxDistM", "m"], "Yaw Tol": ["yawTolDeg", "deg"] } },
    { templateId: "timer_elapsed", needs: 1, properties: { Duration: ["durationSec", "s"] } },
];

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const cleanName = (value) => String(value ?? "").trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toUpperCase();
const valueOf = (meta) => String(meta.value ?? meta.default ?? "").trim();
const describe = (name, value, unit) => `${name}: ${value}${unit ? ` ${unit}` : ""}`;

function check(ok, problem) {
    if (!ok) throw new Error(`Invalid old project: ${problem}`);
}

function checkNamed(list, label) {
    check(Array.isArray(list), `${label} list`);
    for (const entry of list) check(isRecord(entry) && cleanName(entry.name), `${label} without a name`);
    check(new Set(list.map((entry) => cleanName(entry.name))).size === list.length, `duplicate ${label}`);
}

function checkAttributes({ name, attrs }) {
    check(isRecord(attrs) && Object.values(attrs).every(isRecord), `properties of ${name}`);
}

export const isVersion1 = (project) => OLD_FORMATS.includes(project?.format) && project.version === 1;

function convertSubstate({ name, values }, attrs, id, owner, notes) {
    const label = `${owner} ${cleanName(name)}`;
    const find = (type) => Object.keys(attrs).find((key) => attrs[key].inputType === type);
    const modeKey = find("control_mode");
    const valueKey = find("mode_value");
    // The old editor used VOLTAGE when no mode was chosen.
    const mode = modeKey || valueKey ? String(values[modeKey] || "VOLTAGE") : null;
    const templateId = Object.hasOwn(MODES, mode) ? MODES[mode] : null;
    const setpoint = String(values[valueKey] ?? "").trim();

    // Properties the template has no field for go into the notes.
    const extras = Object.keys(attrs)
        .filter((key) => key !== modeKey && key !== valueKey && String(values[key] ?? "").trim() !== "")
        .map((key) => describe(key, values[key], attrs[key].unit));
    const base = { id, name: cleanName(name) };

    if (!templateId) {
        if (mode) extras.unshift(`Control mode: ${mode}`);
        if (setpoint) extras.push(describe(valueKey, setpoint));
        notes.push(`${label} is now custom code. ${mode ? `Phoenix 6 has no ${mode} control` : "It had no control mode"}.${extras.length ? " Its old values are in its notes." : ""}`);
        return { ...base, source: "custom", symbol: "", description: extras.join(", ") };
    }

    if (extras.length) notes.push(`${label} has extra values in its notes: ${extras.join(", ")}.`);
    const template = SUBSTATE_TEMPLATES[templateId];
    const params = defaultParams(template);
    const param = template.params.find(([key]) => key === "setpoint");
    if (param && setpoint === "") {
        notes.push(`${label} had no value, so its setpoint is 0.`);
    } else if (param && isParamValue(param, Number(setpoint))) {
        params.setpoint = Number(setpoint);
    } else if (param) {
        extras.push(describe(valueKey, setpoint));
        notes.push(`${label} had the value ${setpoint}, which is not valid here. Its setpoint is 0 and the old value is in its notes.`);
    }
    return { ...base, source: "template", templateId, params, ...(extras.length && { description: extras.join(", ") }) };
}

function convertSubstates(record, id, owner, notes) {
    checkAttributes(record);
    checkNamed(record.substates, `substate of ${owner}`);
    return record.substates.map((substate, index) => {
        check(isRecord(substate.values), `values of ${owner} ${substate.name}`);
        return convertSubstate(substate, record.attrs, `${id}-substate-${index + 1}`, owner, notes);
    });
}

// `links` turns a subsystem name or DIO port into an entity ID.
function convertTrigger({ attrs }, name, links, notes) {
    const match = TRIGGERS.find(({ needs, properties }) =>
        Object.entries(properties).every(([key, [, unit]], index) => {
            if (!attrs[key]) return index >= needs;
            return unit === null || (attrs[key].unit ?? "") === unit;
        }));
    const extras = [];
    const keep = (key) => {
        if (valueOf(attrs[key]) !== "") extras.push(describe(key, valueOf(attrs[key]), attrs[key].unit));
    };

    if (!match) {
        Object.keys(attrs).forEach(keep);
        notes.push(`Trigger ${name} is now custom code.${extras.length ? " Its old properties are in its notes." : ""}`);
        return { source: "custom", symbol: "", description: extras.join(", ") };
    }

    const template = TRIGGER_TEMPLATES[match.templateId];
    const params = defaultParams(template);
    for (const key of Object.keys(attrs)) {
        const [paramKey] = Object.hasOwn(match.properties, key) ? match.properties[key] : [];
        if (!paramKey) {
            keep(key);
            if (valueOf(attrs[key]) !== "") notes.push(`Trigger ${name}: ${key} has no field here. Its value is in the notes.`);
            continue;
        }
        const param = template.params.find(([k]) => k === paramKey);
        const text = valueOf(attrs[key]);
        let value = text;
        if (paramKey === "sensorId") value = links.dioSensor(text, name);
        else if (paramKey === "subsystemId") value = links.subsystem(text);
        else if (param[2] === "number") value = text === "" ? param[3] : Number(text);
        if (value !== undefined && isParamValue(param, value)) {
            params[paramKey] = value;
        } else if (text !== "") {
            keep(key);
            notes.push(`Trigger ${name}: ${key} was ${text}, which is not valid here. The old value is in its notes.`);
        }
    }
    const { unit } = attrs.Tolerance ?? {};
    if (params.tolerance !== undefined && unit && unit !== links.positionUnit(params.subsystemId)) {
        notes.push(`Trigger ${name}: the tolerance was in ${unit}. Check it against the subsystem's unit.`);
    }
    for (const [key, label, type] of template.params) {
        if ((type === "sensor" || type === "subsystem") && !params[key]) notes.push(`Trigger ${name}: choose a ${label.toLowerCase()}.`);
    }
    return { source: "template", templateId: match.templateId, params, ...(extras.length && { description: extras.join(", ") }) };
}

export function convertVersion1(old) {
    check(isVersion1(old) && isRecord(old.data), "project data");
    const { states, triggers, subsystems, customTemplates = [], graph } = old.data;
    checkNamed(states, "state");
    checkNamed(triggers, "trigger");
    checkNamed(subsystems, "subsystem");
    check(Array.isArray(customTemplates) && customTemplates.every(isRecord), "template list");
    check(isRecord(graph) && [graph.nodes, graph.notBlocks, graph.arrows]
        .every((list) => Array.isArray(list) && list.every(isRecord)), "graph");

    const notes = [];
    const newSubsystems = subsystems.map((record, index) => {
        const id = `subsystem-${index + 1}`;
        const name = cleanName(record.name);
        return {
            id, kind: "subsystem", name, classId: "TalonFxSubsystem", port: Math.min(index, maxPort()),
            unitBasis: record.unitBasis ?? "rot", substates: convertSubstates(record, id, name, notes),
        };
    });
    if (newSubsystems.length) {
        notes.unshift("Old saves have no motor CAN IDs. Each subsystem got a placeholder: set the real leader CAN IDs in Hardware & Subsystems.");
    }
    const subsystemNamed = new Map(newSubsystems.map((s) => [s.name, s]));

    // States and triggers share one set of names now.
    const names = new Set();
    const uniqueName = (name) => {
        let result = name;
        for (let n = 2; names.has(result); n++) result = `${name} ${n}`;
        names.add(result);
        return result;
    };

    const stateNamed = new Map();
    const newStates = states.map((record, index) => {
        const name = uniqueName(cleanName(record.name));
        check(Array.isArray(record.substates) && record.substates.every(Array.isArray), `substates of ${name}`);
        const assignments = {};
        for (const [subsystemName, substateName] of record.substates) {
            const subsystem = subsystemNamed.get(cleanName(subsystemName));
            const substate = subsystem?.substates.find((s) => s.name === cleanName(substateName));
            if (substate) assignments[subsystem.id] = substate.id;
            else notes.push(`${name} used ${subsystemName} ${substateName}, which is not in the save. That assignment was left out.`);
        }
        const state = { id: `state-${index + 1}`, kind: "state", name, assignments };
        stateNamed.set(cleanName(record.name), state);
        return state;
    });

    const sensors = [];
    const links = {
        subsystem: (name) => subsystemNamed.get(cleanName(name))?.id,
        positionUnit(id) {
            const unitBasis = newSubsystems.find((s) => s.id === id)?.unitBasis ?? "rot";
            return unitBasis === "rot_rpm" ? "rot" : unitBasis;
        },
        dioSensor(text, triggerName) {
            const port = Number(text);
            const deviceType = "DIO_DIGITAL_INPUT";
            if (text === "" || !isPort(port, deviceType)) return undefined;
            let sensor = sensors.find((s) => s.port === port);
            if (!sensor) {
                sensor = { id: `sensor-${sensors.length + 1}`, kind: "sensor", name: `DIO ${port}`, deviceType, port };
                sensors.push(sensor);
                notes.push(`Added sensor DIO ${port} for trigger ${triggerName}.`);
            }
            return sensor.id;
        },
    };
    const triggerNamed = new Map();
    const newTriggers = triggers.map((record, index) => {
        checkAttributes(record);
        const oldName = cleanName(record.name);
        const name = uniqueName(oldName);
        if (name !== oldName) notes.push(`Trigger ${oldName} is now ${name}, because that name was taken.`);
        const trigger = { id: `trigger-${index + 1}`, kind: "trigger", name, ...convertTrigger(record, name, links, notes) };
        triggerNamed.set(oldName, trigger);
        return trigger;
    });

    // The old board could show one trigger several times. Each node now needs its own.
    const used = new Set();
    const copies = [];
    const nodes = graph.nodes.map(({ id, type, name, x, y, notSide }) => {
        let item = (type === "state" ? stateNamed : triggerNamed).get(cleanName(name));
        check(item, `node ${id} has no ${type}`);
        if (used.has(item.id)) {
            check(type === "trigger", `state ${item.name} is on the board twice`);
            const copy = { ...item, id: `trigger-${triggers.length + copies.length + 1}`, name: uniqueName(item.name) };
            notes.push(`${item.name} was on the board more than once. The extra node is now its own trigger, ${copy.name}.`);
            copies.push(copy);
            item = copy;
        }
        used.add(item.id);
        return { id, itemId: item.id, position: [x, y], notSide: notSide ?? null };
    });

    const seen = new Set();
    const arrows = [];
    for (const { id, startNodeId, endNodeId, waypoints } of graph.arrows) {
        const ends = JSON.stringify([startNodeId, endNodeId]);
        if (seen.has(ends)) {
            const nameOf = (nodeId) => {
                const itemId = nodes.find((n) => n.id === nodeId)?.itemId;
                return [...newStates, ...newTriggers, ...copies].find((item) => item.id === itemId)?.name;
            };
            notes.push(`There were two arrows from ${nameOf(startNodeId)} to ${nameOf(endNodeId)}. Only the first was kept.`);
            continue;
        }
        seen.add(ends);
        arrows.push({ id, startNodeId, endNodeId, waypoints: structuredClone(waypoints) });
    }

    const templates = customTemplates.map((record, index) => {
        const id = `template-${index + 1}`;
        const name = String(record.label ?? record.defaultName ?? "").trim();
        check(name, "template without a name");
        return {
            id, name, defaultName: cleanName(record.defaultName) || cleanName(name), unitBasis: record.unitBasis ?? "rot",
            substates: convertSubstates(record, id, `Template ${name}:`, notes),
        };
    });

    const project = {
        format: FORMAT, version: VERSION,
        items: [...newStates, ...newTriggers, ...copies, ...newSubsystems, ...sensors],
        templates, nodes, arrows,
        notBlocks: graph.notBlocks.map(({ id, x, y }) => ({ id, position: [x, y] })),
    };
    return { project, notes };
}
