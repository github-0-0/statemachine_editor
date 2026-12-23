// TalonFxSubsystem substate templates. "unit" describes the setpoint, if there is one.
export const SUBSTATE_TEMPLATES = {
    "talonfx.neutral": { label: "Neutral" },
    "talonfx.duty_cycle": { label: "Duty cycle", unit: "-1 to 1" },
    "talonfx.voltage": { label: "Voltage", unit: "V" },
    "talonfx.velocity_voltage": { label: "Velocity (voltage)", unit: "velocity" },
    "talonfx.position_motion_magic": { label: "Position (Motion Magic)", unit: "position" },
    custom: { label: "Custom code" },
};

// Each param is [key, label, type, default]. "sensor" and "subsystem" hold an entity ID.
export const TRIGGER_TEMPLATES = {
    button: { label: "Controller button", params: [
        ["controllerPort", "Controller port", "number", 0], ["buttonName", "Button", "text", "a"],
        ["debounceSec", "Debounce (s)", "number", 0]] },
    beam_break: { label: "Beam break", params: [
        ["sensorId", "Sensor", "sensor", ""], ["inverted", "Sensor inverted", "boolean", false]] },
    at_setpoint: { label: "At setpoint", params: [
        ["subsystemId", "Subsystem", "subsystem", ""], ["tolerance", "Tolerance", "number", 0],
        ["holdTimeSec", "Hold (s)", "number", 0]] },
    current_spike: { label: "Current spike", params: [
        ["subsystemId", "Subsystem", "subsystem", ""], ["thresholdAmps", "Threshold (A)", "number", 40],
        ["debounceSec", "Debounce (s)", "number", 0]] },
    timer_elapsed: { label: "Timer elapsed", params: [["durationSec", "Duration (s)", "number", 1]] },
    vision_aligned: { label: "Vision aligned", params: [
        ["sensorId", "Camera", "sensor", ""], ["maxDistM", "Max distance (m)", "number", 3],
        ["yawTolDeg", "Yaw tolerance (deg)", "number", 2]] },
};
