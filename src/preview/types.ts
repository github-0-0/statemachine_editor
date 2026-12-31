// The shapes that the files of the 3D preview share. Types only, no code.
import type { Box3, Group, Material, Matrix4, Mesh, Object3D, Vector3 } from "three";
import type { AxisName, Motion, Vector } from "../core/types.ts";

// A part that a relation in the CAD moves together with another one.
export interface Follow {
    readonly name: string; // the part that leads. It follows none itself.
    readonly ratio: number; // how far this part moves in its own joint for each meter that the other one does
}

// A mate that connects two parts which something else holds already, so they form a loop. Null is the frame.
// In the coordinates of the joints, with every joint at rest.
export interface Loop {
    readonly parts: readonly [a: string | null, b: string | null];
    readonly point: Vector;
    readonly lockedSlides: readonly Vector[]; // the directions in which the parts cannot slide along each other
    readonly lockedTurns: readonly Vector[]; // the axes about which they cannot turn
}

// Parts of which one moves the others. See linkages.ts, and continuous.ts for elevators.
export interface Linkage {
    readonly parts: ReadonlyMap<string, Part>; // by name. Any of them can drive it.
    // Where all of them are if one is at a value.
    readonly pose: (driver: string, value: number) => ReadonlyMap<string, number>;
    readonly limitsOf: (driver: string) => readonly [min: number, max: number] | null;
    readonly liftedBy?: (driver: string) => readonly string[]; // only in an elevator: the stages below that one
}

// What a part weighs, without the parts that sit on it. In the coordinates of the joint that has it.
export interface PartMass {
    readonly kilograms: number; // 0 if none of its parts in the CAD has a mass
    readonly center: Vector;
    readonly inertia: readonly [Vector, Vector, Vector]; // about the center, in kg·m²
    readonly unweighed: readonly string[]; // its parts in the CAD that have no mass
}

// How a part of a robot model moves. In the model's coordinates, with every joint at rest.
export interface RobotJoint {
    readonly name: string;
    readonly node?: string; // the part's name in the .glb, only in a robot-model.json
    readonly parent?: string | null; // the name of the part that it sits on, only in a robot folder
    readonly isStage?: boolean; // whether it slides out together with its parent
    readonly follows?: Follow | null; // only from a mates.json
    readonly linkedWith?: readonly string[]; // the other parts of its linkage, once the model is loaded
    readonly lifts?: readonly string[]; // only in a continuous elevator: the stages that it lifts at its hardstop
    readonly motion: Motion | null; // this and `axis` are null if there is no joint in the CAD
    readonly axis: Vector | null; // of length 1
    readonly pivot: Vector | null; // null if nobody knows it
    readonly limits: readonly [min: number, max: number] | null; // in meters or radians. An open end is infinite.
    readonly mass?: PartMass | null; // only from a mates.json whose exporter weighed the parts
}

// What the user changed about the parts of a robot folder, by their names. See attachments.ts.
export interface PartChange {
    readonly parent: string | null;
    readonly isStage?: boolean;
}
export type PartChanges = Readonly<Record<string, PartChange>>;

// What placePart() needs.
export interface Part {
    readonly node: Object3D;
    joint: RobotJoint;
    readonly fromParent: Matrix4;
    readonly rest: Matrix4;
    leader: Part | null; // the part that this one moves together with
    ratio: number; // how far it moves for each meter of its leader
    readonly followers: Part[];
    linkage: Linkage | null;
}

// What a joint moves by itself. `outer` is the one that it is attached to, and `part` is null for what never moves.
export interface Section {
    readonly part: Part | null;
    outer: Section | null;
    readonly box: Box3;
    corners: Vector3[]; // of the box, with every joint at rest
}

export interface ColoredMesh {
    readonly mesh: Mesh;
    readonly material: Material; // its own one
}

export interface Robot {
    readonly root: Group;
    readonly meshes: readonly ColoredMesh[];
    readonly resources: ReadonlySet<Disposable3D>;
    loops: readonly Loop[];
    linkages: readonly Linkage[];
    version: number; // grows when the joints change
    joints: readonly RobotJoint[];
    parts: ReadonlyMap<string, Part>; // by the names of the joints
    box: Box3; // the space that the model needs, including its joints' travel
    sections: readonly Section[];
    // Only for a robot folder: what the joints move, in the same order, and the middle of each.
    nodes?: readonly Object3D[];
    middles?: readonly Vector[];
}
export interface Disposable3D {
    dispose(): void;
}

// Where a joint is, or why that is not known.
export interface Pose {
    readonly type: "rest" | "position" | "spin" | "unknown" | "unlinked";
    readonly text: string;
    readonly motion: Motion;
    readonly axis: AxisName | Vector;
    readonly value: number; // in meters or radians
    readonly speed: number; // in radians per second
    readonly limited?: boolean; // whether it would go past its limit
}

// One subsystem in the preview.
export interface ShownJoint {
    readonly id: string;
    readonly name: string;
    substate: string | undefined;
    readonly shape: "slide" | "wheel" | "arm";
    readonly joint: string | null; // the name of the robot model's joint that it moves
    readonly part?: string | null; // the part that it is linked to, which can be a stage that follows that joint
    pose: Pose;
}
