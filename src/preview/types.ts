// The shapes that the files of the 3D preview share. Types only, no code.
import type { Box3, Group, Material, Matrix4, Mesh, Object3D, Vector3 } from "three";
import type { AxisName, Motion, Vector } from "../core/types.ts";

// A part that a relation in the CAD moves together with another one.
export interface Follow {
    readonly name: string; // the part that leads. It follows none itself.
    readonly ratio: number; // how far this part moves in its own joint for each meter that the other one does
}

// How a part of a robot model moves. In the model's coordinates, with every joint at rest.
export interface RobotJoint {
    readonly name: string;
    readonly node?: string; // the part's name in the .glb, only in a robot-model.json
    readonly parent?: string | null; // the name of the part that it sits on, only in a robot folder
    readonly isStage?: boolean; // whether it slides out together with its parent
    readonly follows?: Follow | null; // only from a mates.json
    readonly motion: Motion | null; // this and `axis` are null if there is no joint in the CAD
    readonly axis: Vector | null; // of length 1
    readonly pivot: Vector | null; // null if nobody knows it
    readonly limits: readonly [min: number, max: number] | null; // in meters or radians. An open end is infinite.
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
    pose: Pose;
}
