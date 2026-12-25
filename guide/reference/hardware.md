# Subsystems and sensors

## Motors

| Field | Meaning |
|---|---|
| Leader CAN ID | The ID of the main motor, from 0 to 62 |
| Leader CAN bus | `rio`, or the name of your CANivore |
| Unit basis | The unit for positions and speeds: `m`, `cm`, `in`, `rot`, `rot_rpm` or `deg` |

**+ Add follower** adds a motor that copies the leader. Set **Direction** to **Opposed** if it faces the other way.

## Substate templates

| Template | Asks for |
|---|---|
| Neutral | Nothing. The motor coasts or brakes, as set in MotorOutput |
| Duty cycle | A part of full power, from -1 to 1 |
| Voltage | A voltage |
| Torque current (FOC) | A current |
| Velocity | A speed |
| Position | A position |
| Custom code | Your own code, by its Java symbol |

Velocity and position come in several kinds, such as **Motion Magic**. They differ in how the motor gets there.

## TalonFX settings

Gains, limits of Motion Magic, gear ratio and motor direction. ↺ sets one field back to its default. **Copy config** and **Paste config** take all settings to another subsystem.

## Sensors

| Type | Settings |
|---|---|
| `DIO_DIGITAL_INPUT` | DIO port, inverted |
| `VISION` | None yet |
| The others | CAN ID and CAN bus |
