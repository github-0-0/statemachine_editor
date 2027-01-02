// The shapes of the data of a project, in the store, on the boards and in a project file. Types only, no code.
// All of it is frozen, so everything is readonly. validate.ts makes sure that a loaded file has these shapes.

/* ---- Geometry ---- */
export type Point = readonly [x: number, y: number];
export type Size = readonly [width: number, height: number];
export type Vector = readonly [x: number, y: number, z: number];

export interface Box {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/* ---- Triggers and substates ---- */
export type ParamValue = string | number | boolean;
export type Params = Readonly<Record<string, ParamValue>>;

export interface FromTemplate {
    readonly source: "template";
    readonly templateId: string;
    readonly params: Params;
    readonly symbol?: undefined;
    readonly description?: string;
}

export interface CustomCode {
    readonly source: "custom";
    readonly templateId?: undefined;
    readonly params?: undefined;
    readonly symbol?: string;
    readonly description?: string;
}

export type Substate = { readonly id: string; readonly name: string } & (FromTemplate | CustomCode);

/* ---- Entities ---- */
// Subsystem ID to substate ID, or machine ID to state ID.
export type Assignments = Readonly<Record<string, string>>;

export interface State {
    readonly id: string;
    readonly kind: "state";
    readonly name: string;
    readonly machineId: string;
    readonly assignments?: Assignments;
    readonly notAwaited?: readonly string[];
}

export type Trigger = {
    readonly id: string;
    readonly kind: "trigger";
    readonly name: string;
    readonly machineId: string;
} & (FromTemplate | CustomCode);

// TalonFX settings that differ from the default, keyed like "Slot0.kP".
export type ConfigValue = string | number | boolean;
export type MotorConfig = Readonly<Record<string, ConfigValue>>;

export type MotorModel = "X60" | "X44";
export type MotorColor = "blue" | "orange" | "green" | "pink" | "sky" | "yellow" | "purple" | "gray";

export interface Motor {
    readonly id: string;
    readonly kind: "motor";
    readonly name: string;
    readonly model: MotorModel;
    readonly color: MotorColor; // where the motor appears on the page
    readonly port: number;
    readonly canBus?: string;
    readonly config?: MotorConfig;
}

export type DeviceType = "DIO_DIGITAL_INPUT" | "CANRANGE" | "CANANDCOLOR" | "CANCODER" | "PIGEON2" | "PIGEON3" | "VISION";

export interface Sensor {
    readonly id: string;
    readonly kind: "sensor";
    readonly name: string;
    readonly deviceType: DeviceType;
    readonly port: number;
    readonly canBus?: string;
    readonly inverted?: boolean;
    readonly camera?: Params; // only a camera has it, see CAMERA_SETTINGS in cameras.ts
}

export interface Follower {
    readonly id: string;
    readonly motorId: string; // "" is still to be chosen
    readonly motorAlignment: "Aligned" | "Opposed";
}

export type UnitBasis = "m" | "cm" | "in" | "rot" | "rot_rpm" | "deg";
export type Motion = "linear" | "rotational";
export type AxisName = "x" | "y" | "z";

// How a joint moves in the 3D preview.
export interface Visualization {
    readonly motion?: Motion;
    readonly axis?: AxisName;
    readonly scale?: number;
    readonly offset?: number;
    readonly jointName?: string;
}

export type Corner = "frontLeft" | "frontRight" | "backLeft" | "backRight";

// One wheel of a swerve drive. An ID that is "" is still to be chosen.
export interface SwerveModule {
    readonly driveMotorId: string;
    readonly steerMotorId: string;
    readonly encoderId: string;
    readonly params: Params; // see MODULE_SETTINGS in swerve.ts
}

// A field on which the robot plays: that of a season, or one of the user's own. Its picture stays in the browser.
export interface OwnField {
    readonly id: string;
    readonly name: string;
    readonly length: number; // meters
    readonly width: number;
}
export type ChosenField = { readonly season: number } | OwnField;

export interface Swerve {
    readonly gyroId: string;
    readonly params: Params; // see SWERVE_SETTINGS in swerve.ts
    readonly modules: Readonly<Record<Corner, SwerveModule>>;
    readonly tunerFile?: string; // the text of the TunerConstants.java that was loaded last. The Java export is built on it
    readonly loadedPaths?: readonly string[]; // the paths that got a substate, see path-substates.ts
    readonly field?: ChosenField; // that of 2026 if it is missing
}

export type MechanismType = "elevator" | "arm" | "roller";

// What a simulated robot needs to know about a subsystem, besides its motors.
export interface Simulation {
    readonly mechanism: MechanismType;
    readonly params: Params; // see MECHANISMS in simulation.ts
}

// One roller of an intake. In robot coordinates and meters, with every joint of the robot model at rest.
export interface IntakeRoller {
    readonly part: string | null; // the part of the robot model that it is on, or null for the frame
    readonly position: Vector; // its middle
    readonly axis: Vector; // of length 1
    readonly radius: number;
    readonly width: number; // along its axis
    readonly isReversed?: boolean; // whether it turns the other way than the editor would choose, see spinsOf()
}
// The rollers that take in game pieces. What is missing is not chosen yet, see fullIntake().
export interface Intake {
    readonly rollers?: readonly IntakeRoller[];
    readonly inward?: 1 | -1; // the sign of the voltage that pulls a piece in
    readonly sensorId?: string; // the sensor that sees a piece, or "" for none
}

export interface Subsystem {
    readonly id: string;
    readonly kind: "subsystem";
    readonly name: string;
    readonly classId?: string;
    readonly motorId?: string; // the leader
    readonly followers?: readonly Follower[];
    readonly unitBasis?: UnitBasis;
    // How close to its setpoint it must be to count as there, in the unit basis. Missing until it is entered.
    readonly positionTolerance?: number;
    readonly velocityTolerance?: number;
    readonly substates?: readonly Substate[];
    readonly visualization?: Visualization;
    readonly simulation?: Simulation;
    readonly intake?: Intake;
    readonly swerve?: Swerve; // only a swerve drive has it, instead of a leader and followers
}

export interface Machine {
    readonly id: string;
    readonly kind: "machine";
    readonly name: string;
}

export interface EntityByKind {
    state: State;
    trigger: Trigger;
    motor: Motor;
    subsystem: Subsystem;
    sensor: Sensor;
    machine: Machine;
}
export type Kind = keyof EntityByKind;
export type Entity = EntityByKind[Kind];

/* ---- Boards ---- */
export type Side = "left" | "right";

export interface NodeData {
    readonly id: string;
    readonly itemId: string;
    readonly position: Point;
    readonly notSide: Side | null;
}

export interface ArrowData {
    readonly id: string;
    readonly startNodeId: string;
    readonly endNodeId: string;
    readonly waypoints: readonly Point[];
}

export interface NotBlockData {
    readonly id: string;
    readonly position: Point;
    readonly machineId: string;
}

export interface Boards {
    readonly nodes: readonly NodeData[];
    readonly arrows: readonly ArrowData[];
    readonly notBlocks: readonly NotBlockData[];
}

/* ---- Project ---- */
export interface ProjectContents extends Boards {
    readonly items: readonly Entity[];
}

export interface Project extends ProjectContents {
    readonly format?: string; // early drafts have neither this nor a version
    readonly version?: number;
}

// What a file contains, before validate.ts has checked it, or in a shape from an older version.
export type Unchecked = any;

/* ---- Problems ---- */
// Something that is wrong or missing: the entity to open for it, and the path to the field in that entity's editor.
export interface Finding {
    readonly text: string;
    readonly entityId: string;
    readonly path: readonly string[];
    readonly nodeId?: string; // if it is about one place on the board
}
