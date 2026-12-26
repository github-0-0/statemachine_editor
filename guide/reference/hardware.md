# Motors, sensors and subsystems

## Motors

The **Hardware** tab has a card for each motor.

| Field | Meaning |
|---|---|
| Model | Kraken X60 or X44. It changes the picture. A new motor gets the model of the last one |
| CAN ID | From 0 to 62 |
| CAN bus | `rio`, or the name of your CANivore. A new motor gets the bus of the last one |
| Settings | Gains, limits of Motion Magic, gear ratio, motor direction and current limits. The stator limit is for the current in the motor, the supply limit for the current from the battery |

↺ sets one setting back to its default. **Copy config** and **Paste config** take all settings to another motor.
Each motor has a color. The **Subsystems** tab shows the motor in the same color. After eight motors, the colors repeat.
A card also says which subsystem uses the motor. Press that to open the subsystem.

## Sensors

They have cards on the **Hardware** tab too.

| Type | Settings |
|---|---|
| `DIO_DIGITAL_INPUT` | DIO port, inverted |
| `CANANDCOLOR` | CAN ID. This is the Redux Canandcolor, a color sensor on the CAN bus of the roboRIO |
| `VISION` | None yet |
| The others | CAN ID and CAN bus |

## Subsystems

The **Subsystems** tab puts the motors to use.

| Field | Meaning |
|---|---|
| Leader | The main motor. If a motor has the name of a new subsystem, it is chosen already |
| Unit basis | The unit for positions and speeds: `m`, `cm`, `in`, `rot`, `rot_rpm` or `deg` |

**+ Add follower** adds a motor that copies the leader, and that uses the leader's settings. Set **Direction** to **Opposed** if it faces the other way.
**Edit** goes to the card of a motor.

A [swerve drive](../guides/swerve-drive.md) is another kind of subsystem, with its own settings and substates.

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
