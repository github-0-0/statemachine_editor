// The imports of a Java file. Asking for a class gives its short name and imports it.
const LIB = "org.redtierobotics.lib";
const PHOENIX = "com.ctre.phoenix6";

// The package of each class that the export uses, or the class that it is a part of.
const PACKAGES = {
    [PHOENIX]: ["CANBus"],
    [`${PHOENIX}.configs`]: ["CurrentLimitsConfigs", "FeedbackConfigs", "MotionMagicConfigs", "MotorOutputConfigs", "Slot0Configs", "TalonFXConfiguration"],
    [`${PHOENIX}.hardware`]: ["CANrange"],
    [`${PHOENIX}.signals`]: ["GainSchedBehaviorValue", "GravityTypeValue", "InvertedValue", "MotorAlignmentValue", "NeutralModeValue", "StaticFeedforwardSignValue"],
    [`${PHOENIX}.swerve.SwerveModuleConstants`]: ["ClosedLoopOutputType", "SteerFeedbackType", "SteerMotorArrangement"],
    [`${LIB}.config`]: ["MotorConfig", "SubstateConfig", "SubsystemConfig", "SwerveConfig", "UnitBasis"],
    [`${LIB}.config.MechanismConfigs`]: ["ArmConfig", "ElevatorConfig", "RollerConfig"],
    [`${LIB}.config.MotorConfig`]: ["MotorModel"],
    [`${LIB}.control.ControlConstants`]: ["PidvConstants", "ProfiledPidvConstants"],
    [`${LIB}.io.IMotor`]: ["ControlMode"],
    [`${LIB}.subsystem`]: ["Joint", "TalonFxSubsystem"],
    [`${LIB}.subsystem.statemachine`]: ["SmDecision", "SmTrigger", "State", "StateMachine", "Substates", "Superstate"],
    [`${LIB}.subsystem.swerve.SwerveDriveSubsystem`]: ["TeleopDrive"],
    [`${LIB}.vision`]: ["LimelightCamera", "PhotonVisionCamera"],
    "java.util": ["Arrays", "Map", "Set"],
    "java.util.function": ["BooleanSupplier"],
    "java.util.stream": ["Stream"],
    "org.wpilib.math.geometry": ["Pose2d", "Pose3d", "Rotation2d", "Rotation3d", "Translation3d"],
    "org.wpilib.math.trajectory": ["TrapezoidProfile"],
    "org.wpilib.telemetry": ["Telemetry"],
    "org.wpilib.units.measure": ["AngularAcceleration", "AngularVelocity", "LinearVelocity"],
    "org.wpilib.driverstation": ["XboxController"],
    "org.wpilib.hardware.discrete": ["DigitalInput"],
} as const;
const UNITS = "org.wpilib.units.Units";

export type JavaClass = (typeof PACKAGES)[keyof typeof PACKAGES][number];
export type Unit = "Amps" | "Degrees" | "DegreesPerSecond" | "DegreesPerSecondPerSecond" | "Inches" | "Meters" | "MetersPerSecond"
    | "MetersPerSecondPerSecond" | "PoundSquareInches" | "Pounds" | "RadiansPerSecond" | "RadiansPerSecondPerSecond" | "Rotations"
    | "RotationsPerSecond" | "RotationsPerSecondPerSecond" | "Seconds";

const packageOf = new Map<string, string>(Object.entries(PACKAGES).flatMap(([name, classes]) => classes.map((className) => [className, name])));

// What the generated classes cannot be called.
export const CLASS_NAMES: readonly string[] = [...packageOf.keys(), "RobotCode", "SwerveDrive", "Boolean", "Math", "Object", "Override", "String"];

export function createImports() {
    const classes = new Set<string>();
    const units = new Set<string>();
    return {
        use(name: JavaClass) {
            classes.add(`import ${packageOf.get(name)}.${name}`);
            return name;
        },
        // A class that the export writes itself, by its full name.
        useOwn(fullName: string) {
            classes.add(`import ${fullName}`);
            return fullName.slice(fullName.lastIndexOf(".") + 1);
        },
        // An amount with a unit, such as Inches.of(2).
        amount(unit: Unit, value: string) {
            units.add(`import static ${UNITS}.${unit}`);
            return `${unit}.of(${value})`;
        },
        // A unit by itself, to read an amount in it.
        unit(unit: Unit) {
            units.add(`import static ${UNITS}.${unit}`);
            return unit;
        },
        // In the order of google-java-format, which the robot project uses.
        toString: () => [units, classes].filter((lines) => lines.size).map((lines) => [...lines].sort().map((line) => `${line};`).join("\n")).join("\n\n"),
    };
}
export type Imports = ReturnType<typeof createImports>;
