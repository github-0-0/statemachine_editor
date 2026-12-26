// Works out where a substate puts a subsystem's joint. Pure: no graphics here.
// Joint values are meters (linear) or radians (rotational).
import { SUBSTATE_TEMPLATES } from "../core/registry.ts";

const TURN = 2 * Math.PI;
// Unit basis to [motion, position unit, its size, velocity unit, its size per second].
const UNITS = {
    m: ["linear", "m", 1, "m/s", 1],
    cm: ["linear", "cm", 0.01, "cm/s", 0.01],
    in: ["linear", "in", 0.0254, "in/s", 0.0254],
    rot: ["rotational", "rot", TURN, "rot/s", TURN],
    rot_rpm: ["rotational", "rot", TURN, "rpm", TURN / 60],
    deg: ["rotational", "deg", TURN / 360, "deg/s", TURN / 360],
};

export const UNIT_BASES = Object.keys(UNITS);

// The placeholder model's travel. A linked joint uses the robot model's limits instead.
const LINEAR_RANGE = [-0.5, 2];
// Radians per second. A wheel drawn faster than this would look still or reversed.
export const MAX_SPIN = 9;
// Unit conversion leaves rounding errors, so a setpoint this close to a joint's limit is at it.
const TOLERANCE = 1e-6;

// The robot model joint a subsystem is linked to. `model` is what parseRobotModel returns, if one is loaded.
const linkOf = ({ visualization }, model) => model?.joints.find((joint) => joint.name === visualization?.jointName);

// How a subsystem moves. If the motion differs from its unit (say, a winch measured in
// rotations), `scale` gives meters or degrees per unit.
// A linked joint's motion and axis come from the robot model, where the axis is a vector. They are null if there is no
// joint in the CAD.
export function jointOf(subsystem, model) {
    const { unitBasis, visualization = {} } = subsystem;
    const link = linkOf(subsystem, model);
    const [natural, unit, size, velocityUnit, velocitySize] = UNITS[unitBasis] ?? UNITS.rot;
    const motion = link?.motion ?? visualization.motion ?? natural;
    const matches = motion === natural;
    const [, otherUnit, otherSize] = motion === "linear" ? UNITS.m : UNITS.deg;
    return {
        natural, motion, unit, velocityUnit,
        axis: link?.axis ?? visualization.axis ?? (motion === "linear" ? "y" : "z"),
        scale: visualization.scale ?? 1,
        offset: visualization.offset ?? 0,
        jointUnit: matches ? unit : otherUnit,
        size: matches ? size : otherSize,
        // Radians per second for one velocity unit. Only used when the joint turns.
        spinSize: matches ? velocitySize : otherSize,
    };
}

function unlinked(subsystem, text) {
    const { motion, axis } = jointOf(subsystem);
    return { type: "unlinked", text, motion, axis, value: 0, speed: 0 };
}

// `setpoint` replaces the substate's own while it is being typed. `restText` is shown without a substate.
export function poseOf(subsystem, substate, setpoint = substate?.params?.setpoint, model = null, restText = "Unchanged") {
    const link = linkOf(subsystem, model);
    if (model && !link) {
        const jointName = subsystem.visualization?.jointName;
        return unlinked(subsystem, jointName ? `Part "${jointName}" is not in the robot model` : "Not linked to a part");
    }
    if (link?.isStage) return unlinked(subsystem, `Part "${link.name}" slides out with ${link.parent}`);
    const joint = jointOf(subsystem, model);
    const limits = link ? link.limits : joint.motion === "linear" ? LINEAR_RANGE : null;
    const rest = joint.offset * joint.size;
    const at = (type, text, extra) => ({
        type, text, motion: joint.motion, axis: joint.axis, value: clamp(Number.isFinite(rest) ? rest : 0), speed: 0, ...extra,
    });
    function clamp(value) {
        return limits ? Math.min(limits[1], Math.max(limits[0], value)) : value;
    }
    // Very large numbers can multiply to infinity, which is no position.
    function reach(type, text, wanted) {
        if (!Number.isFinite(wanted)) return at("unknown", `${text}, position unknown`);
        const value = clamp(wanted);
        const limited = link ? Math.abs(value - wanted) > TOLERANCE : value !== wanted;
        const warning = link ? ", past the joint's limit" : ", past the end of the placeholder's travel";
        return at(type, `${text}${limited ? warning : ""}`, { value, limited });
    }

    if (!substate) return reach("rest", restText, rest);
    if (substate.source === "custom") return at("unknown", "Custom code, position unknown");
    const id = substate.templateId;
    if (id.startsWith("talonfx.position")) {
        return reach("position", `${setpoint} ${joint.unit}`, (setpoint * joint.scale + joint.offset) * joint.size);
    }
    if (id.startsWith("talonfx.velocity")) {
        const text = `${setpoint} ${joint.velocityUnit}`;
        const speed = setpoint * joint.scale * joint.spinSize;
        if (joint.motion === "linear" || limits || !Number.isFinite(speed)) return at("unknown", `${text}, position unknown`);
        return at("spin", `${text}${Math.abs(speed) > MAX_SPIN ? ", shown slower" : ""}`, { speed });
    }
    const { label, params } = SUBSTATE_TEMPLATES[id];
    return at("unknown", `${label}${params.length ? ` ${setpoint}` : ""}, position unknown`);
}

// One joint per subsystem, posed by the substates a state assigns.
// `joint` names the robot model joint it moves. The first subsystem linked to a joint gets it.
export function statePoses(subsystems, assignments = {}, model = null) {
    const owners = new Map();
    return subsystems.map((subsystem) => {
        const substateId = assignments[subsystem.id];
        const substate = subsystem.substates?.find((s) => s.id === substateId);
        const link = linkOf(subsystem, model);
        const owner = link && owners.get(link.name);
        if (link && !owner) owners.set(link.name, subsystem);
        const pose = owner ? unlinked(subsystem, `Part "${link.name}" is already used by ${owner.name}`)
            : poseOf(subsystem, substate, undefined, model, substateId ? "Deleted substate" : undefined);
        return {
            id: subsystem.id, name: subsystem.name, substate: substate?.name,
            shape: shapeFor(subsystem, pose.motion), joint: link && pose.type !== "unlinked" ? link.name : null, pose,
        };
    });
}

// Subsystems that only ever spin are drawn as a wheel.
export const shapeOf = (subsystem) => shapeFor(subsystem, jointOf(subsystem).motion);

function shapeFor(subsystem, motion) {
    if (motion === "linear") return "slide";
    const uses = (kind) => subsystem.substates?.some((s) => s.templateId?.startsWith(`talonfx.${kind}`));
    return uses("velocity") && !uses("position") ? "wheel" : "arm";
}
