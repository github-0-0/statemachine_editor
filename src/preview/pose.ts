// Works out where a substate puts a subsystem's joint. Pure: no graphics here.
// Joint values are meters (linear) or radians (rotational).
import { SUBSTATE_TEMPLATES } from "../core/registry.ts";
import type { Assignments, Motion, ParamValue, Substate, Subsystem, UnitBasis } from "../core/types.ts";
import { leadOf } from "./attachments.ts";
import type { Pose, RobotJoint, ShownJoint } from "./types.ts";

// A robot model, as far as poses need it, or null for the placeholder.
type Model = { readonly joints: readonly RobotJoint[] } | null;

const TURN = 2 * Math.PI;
// Unit basis to [motion, position unit, its size, velocity unit, its size per second].
const UNITS: Record<UnitBasis, readonly [Motion, string, number, string, number]> = {
    m: ["linear", "m", 1, "m/s", 1],
    cm: ["linear", "cm", 0.01, "cm/s", 0.01],
    in: ["linear", "in", 0.0254, "in/s", 0.0254],
    rot: ["rotational", "rot", TURN, "rot/s", TURN],
    rot_rpm: ["rotational", "rot", TURN, "rpm", TURN / 60],
    deg: ["rotational", "deg", TURN / 360, "deg/s", TURN / 360],
};

export const UNIT_BASES = Object.keys(UNITS) as UnitBasis[];

// The placeholder model's travel. A linked joint uses the robot model's limits instead.
const LINEAR_RANGE = [-0.5, 2] as const;
// Radians per second. A wheel drawn faster than this would look still or reversed.
export const MAX_SPIN = 9;
// Unit conversion leaves rounding errors, so a setpoint this close to a joint's limit is at it.
const TOLERANCE = 1e-6;

// The robot model joint that a subsystem moves. `model` is what parseRobotModel returns, if one is loaded.
interface Link {
    readonly joint: RobotJoint;
    readonly part: string; // what the user chose
    // For a stage that follows the joint: how far it gets for each meter of the joint. The setpoint and the limits are
    // the stage's whole distance then, as the height of an elevator is usually measured.
    readonly reach: number;
    readonly limits: RobotJoint["limits"];
}

function linkOf({ visualization }: Pick<Subsystem, "visualization">, model?: Model): Link | undefined {
    const part = model?.joints.find((joint) => joint.name === visualization?.jointName);
    if (!part) return undefined;
    const lead = leadOf(model!.joints, part);
    if (!lead) return { joint: part, part: part.name, reach: 1, limits: part.limits };
    const { leader, reach } = lead;
    const [low, high] = (leader.limits ?? [-Infinity, Infinity]).map((end) => end * reach);
    return { joint: leader, part: part.name, reach, limits: leader.limits && [Math.min(low, high), Math.max(low, high)] };
}

// How a subsystem moves. If the motion differs from its unit (say, a winch measured in
// rotations), `scale` gives meters or degrees per unit.
// A linked joint's motion and axis come from the robot model, where the axis is a vector. They are null if there is no
// joint in the CAD.
export function jointOf(subsystem: Pick<Subsystem, "unitBasis" | "visualization">, model?: Model) {
    const { unitBasis, visualization = {} } = subsystem;
    const link = linkOf(subsystem, model);
    const [natural, unit, size, velocityUnit, velocitySize] = UNITS[unitBasis!] ?? UNITS.rot;
    const motion = link?.joint.motion ?? visualization.motion ?? natural;
    const matches = motion === natural;
    const [, otherUnit, otherSize] = motion === "linear" ? UNITS.m : UNITS.deg;
    return {
        natural, motion, unit, velocityUnit,
        axis: link?.joint.axis ?? visualization.axis ?? (motion === "linear" ? "y" as const : "z" as const),
        scale: visualization.scale ?? 1,
        offset: visualization.offset ?? 0,
        jointUnit: matches ? unit : otherUnit,
        size: matches ? size : otherSize,
        // Radians per second for one velocity unit. Only used when the joint turns.
        spinSize: matches ? velocitySize : otherSize,
    };
}

function unlinked(subsystem: Subsystem, text: string): Pose {
    const { motion, axis } = jointOf(subsystem);
    return { type: "unlinked", text, motion, axis, value: 0, speed: 0 };
}

// `setpoint` replaces the substate's own while it is being typed. `restText` is shown without a substate.
export function poseOf(
    subsystem: Subsystem, substate: Substate | undefined, setpoint: ParamValue | undefined = substate?.params?.setpoint,
    model: Model = null, restText = "Unchanged",
): Pose {
    const link = linkOf(subsystem, model);
    if (model && !link) {
        const jointName = subsystem.visualization?.jointName;
        return unlinked(subsystem, jointName ? `Part "${jointName}" is not in the robot model` : "Not linked to a part");
    }
    const moved = link?.joint;
    if (moved?.isStage) return unlinked(subsystem, `Part "${moved.name}" slides out with ${moved.parent}`);
    if (moved?.follows) return unlinked(subsystem, `Part "${moved.name}" slides together with ${moved.follows.name}`);
    const joint = jointOf(subsystem, model);
    const limits = link ? link.limits : joint.motion === "linear" ? LINEAR_RANGE : null;
    const rest = joint.offset * joint.size;
    const at = (type: Pose["type"], text: string, { value = clamp(Number.isFinite(rest) ? rest : 0), ...extra }: Partial<Pose> = {}): Pose => ({
        type, text, motion: joint.motion, axis: joint.axis, value: value / (link?.reach ?? 1), speed: 0, ...extra,
    });
    function clamp(value: number) {
        return limits ? Math.min(limits[1], Math.max(limits[0], value)) : value;
    }
    // Very large numbers can multiply to infinity, which is no position.
    function reach(type: Pose["type"], text: string, wanted: number) {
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
        return reach("position", `${setpoint} ${joint.unit}`, (Number(setpoint) * joint.scale + joint.offset) * joint.size);
    }
    if (id.startsWith("talonfx.velocity")) {
        const text = `${setpoint} ${joint.velocityUnit}`;
        const speed = Number(setpoint) * joint.scale * joint.spinSize;
        if (joint.motion === "linear" || limits || !Number.isFinite(speed)) return at("unknown", `${text}, position unknown`);
        return at("spin", `${text}${Math.abs(speed) > MAX_SPIN ? ", shown slower" : ""}`, { speed });
    }
    const { label, params } = SUBSTATE_TEMPLATES[id];
    return at("unknown", `${label}${params.length ? ` ${setpoint}` : ""}, position unknown`);
}

const AT_POSITION: Substate = { id: "", name: "", source: "template", templateId: "talonfx.position_voltage", params: {} };

// Where a mechanism of the field simulation puts its joint. `angle` (radians) is how far its shaft has turned, and `travel`
// (meters) how far that moves an elevator.
export function simulatedValue(subsystem: Subsystem, { angle, travel }: { readonly angle: number; readonly travel: number | null }, model: Model) {
    const [natural, , size] = UNITS[subsystem.unitBasis!] ?? UNITS.rot;
    const position = (natural === "linear" ? travel ?? 0 : angle) / size;
    return poseOf(subsystem, AT_POSITION, position, model).value;
}

// One joint per subsystem, posed by the substates a state assigns.
// `joint` names the robot model joint it moves. The first subsystem linked to a joint gets it, with its whole linkage.
export function statePoses(subsystems: readonly Subsystem[], assignments: Assignments = {}, model: Model = null): ShownJoint[] {
    const owners = new Map<string, { readonly name: string; readonly part: string }>(); // by the names of the parts
    return subsystems.map((subsystem) => {
        const substateId = assignments[subsystem.id];
        const substate = subsystem.substates?.find((s) => s.id === substateId);
        const link = linkOf(subsystem, model);
        const owner = link && owners.get(link.joint.name);
        if (link && !owner) for (const part of [link.joint.name, ...link.joint.linkedWith ?? []]) owners.set(part, { name: subsystem.name, part: link.part });
        const pose = owner ? unlinked(subsystem, `Part "${link.part}" ${owner.part === link.part ? "is" : `moves with ${owner.part}, which is`} already used by ${owner.name}`)
            : poseOf(subsystem, substate, undefined, model, substateId ? "Deleted substate" : undefined);
        const isLinked = link && pose.type !== "unlinked";
        return {
            id: subsystem.id, name: subsystem.name, substate: substate?.name,
            shape: shapeFor(subsystem, pose.motion), joint: isLinked ? link.joint.name : null, part: isLinked ? link.part : null, pose,
        };
    });
}

// Subsystems that only ever spin are drawn as a wheel.
export const shapeOf = (subsystem: Subsystem) => shapeFor(subsystem, jointOf(subsystem).motion);

function shapeFor(subsystem: Subsystem, motion: Motion): ShownJoint["shape"] {
    if (motion === "linear") return "slide";
    const uses = (kind: string) => subsystem.substates?.some((s) => s.templateId?.startsWith(`talonfx.${kind}`));
    return uses("velocity") && !uses("position") ? "wheel" : "arm";
}
