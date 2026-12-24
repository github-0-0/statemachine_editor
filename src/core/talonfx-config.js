// The TalonFXConfiguration subset from the plan. Each field is [name, default, enum options or limits].
// Limits are the documented ones for Phoenix 6 26.3.1.
const GAIN = { min: 0 };
const SIGNED_GAIN = { min: -128, max: 127 };
const MOTION = { min: 0, max: 9999 };

export const TALON_FX_CONFIG_SCHEMA = {
    MotorOutput: [
        ["Inverted", "CounterClockwise_Positive", ["CounterClockwise_Positive", "Clockwise_Positive"]],
        ["NeutralMode", "Coast", ["Coast", "Brake"]],
    ],
    Feedback: [["SensorToMechanismRatio", 1, { min: -1000, max: 1000 }]],
    MotionMagic: [
        ["MotionMagicCruiseVelocity", 0, MOTION], ["MotionMagicAcceleration", 0, MOTION], ["MotionMagicJerk", 0, MOTION],
        ["MotionMagicExpo_kV", 0.12, { min: 0.001, max: 100 }], ["MotionMagicExpo_kA", 0.1, { min: 0.00001, max: 100 }],
    ],
    Slot0: [
        ["kP", 0, GAIN], ["kI", 0, GAIN], ["kD", 0, GAIN], ["kS", 0, SIGNED_GAIN],
        ["kV", 0, GAIN], ["kA", 0, GAIN], ["kG", 0, SIGNED_GAIN],
        ["GravityType", "Elevator_Static", ["Elevator_Static", "Arm_Cosine"]],
        ["StaticFeedforwardSign", "UseVelocitySign", ["UseVelocitySign", "UseClosedLoopSign"]],
        ["GravityArmPositionOffset", 0, { min: -0.25, max: 0.25 }],
        ["GainSchedBehavior", "Inactive", ["Inactive", "ZeroOutput", "UseSlot0", "UseSlot1", "UseSlot2"]],
    ],
};
