// The TalonFXConfiguration subset from the plan. Each field is [name, default, enum options].
export const TALON_FX_CONFIG_SCHEMA = {
    MotorOutput: [
        ["Inverted", "CounterClockwise_Positive", ["CounterClockwise_Positive", "Clockwise_Positive"]],
        ["NeutralMode", "Coast", ["Coast", "Brake"]],
    ],
    Feedback: [["SensorToMechanismRatio", 1]],
    MotionMagic: [
        ["MotionMagicCruiseVelocity", 0], ["MotionMagicAcceleration", 0], ["MotionMagicJerk", 0],
        ["MotionMagicExpo_kV", 0.12], ["MotionMagicExpo_kA", 0.1],
    ],
    Slot0: [
        ["kP", 0], ["kI", 0], ["kD", 0], ["kS", 0], ["kV", 0], ["kA", 0], ["kG", 0],
        ["GravityType", "Elevator_Static", ["Elevator_Static", "Arm_Cosine"]],
        ["StaticFeedforwardSign", "UseVelocitySign", ["UseVelocitySign", "UseClosedLoopSign"]],
        ["GravityArmPositionOffset", 0],
        ["GainSchedBehavior", "Inactive", ["Inactive", "ZeroOutput", "UseSlot0", "UseSlot1", "UseSlot2"]],
    ],
};
