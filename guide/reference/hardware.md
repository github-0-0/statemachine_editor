# Motors, sensors and subsystems

## Motors

The **Hardware** tab has a card for each motor.

| Field | Meaning |
|---|---|
| Model | Kraken X60 or X44. It changes the picture. A new motor gets the model of the last one |
| CAN ID | From 0 to 62 |
| CAN bus | `rio`, or the name of your CANivore. A new motor gets the bus of the last one |
| Settings | Direction and braking, gear ratio, limits of the motion, gains and current limits. See [below](#motor-settings) |

↺ sets one setting back to its default. **Copy config** and **Paste config** take all settings to another motor.
Each motor has a color. The **Subsystems** tab shows the motor in the same color. After eight motors, the colors repeat.
A card also says which subsystem uses the motor. Press that to open the subsystem.

### Motor settings

Most settings have a plainer name here than in Phoenix and Tuner X. Gains such as `kP`, `StaticFeedforwardSign` and the current limits are called the same.

| Here | In Phoenix | Unit |
|---|---|---|
| Positive direction | `Inverted` | |
| When neutral | `NeutralMode` | |
| Gear ratio | `SensorToMechanismRatio` | |
| Trapezoidal max velocity | `MotionMagicCruiseVelocity` | rot/s |
| Trapezoidal max acceleration | `MotionMagicAcceleration` | rot/s² |
| Trapezoidal max jerk | `MotionMagicJerk` | rot/s³ |
| Exponential kV, kA | `MotionMagicExpo_kV`, `MotionMagicExpo_kA` | V/(rot/s), V/(rot/s²) |
| Gravity type | `GravityType` | |
| Arm gravity offset | `GravityArmPositionOffset` | rot |

The rotations (rot) are those of the mechanism, after the gear ratio. The **Unit basis** of the subsystem does not change them.

A **!** on a card says that `kP`, or a motion limit that a substate uses, is still 0. See [Warnings](../guides/problems.md#warnings).

`StatorCurrentLimit` is for the current in the motor, `SupplyCurrentLimit` for the current from the battery.
`GainSchedBehavior` is not on the card. A project that has it keeps it, until you press **Reset group**.

## Sensors

They have cards on the **Hardware** tab too.

| Type | Settings |
|---|---|
| `DIO_DIGITAL_INPUT` | DIO port, inverted |
| `CANANDCOLOR` | CAN ID. This is the Redux Canandcolor, a color sensor on the CAN bus of the roboRIO |
| `VISION` | Limelight or PhotonVision, camera name, its place on the robot, corrects the drive's position. See [below](#cameras) |
| The others | CAN ID and CAN bus |

### Cameras

A `VISION` sensor is a camera that looks for AprilTags. **Software** says what reads it:

- **Limelight** for a Limelight, or for a USB camera plugged into Systemcore.
- **PhotonVision** for a camera that PhotonVision reads.

| Field | Meaning |
|---|---|
| Camera name | The name on the web page of the camera or of PhotonVision, such as `limelight`. USB cameras on Systemcore are called `limelightsc0` to `limelightsc3` |
| Forward, left, up | Where the camera is, from the middle of the robot on the floor |
| Roll, tilt, turn | How the camera is turned. All are 0 if it looks straight ahead |
| Corrects the drive's position | The robot uses the tags to know where it is on the field. This needs a [swerve drive](../guides/swerve-drive.md) |

If the place and the angles of a Limelight are all 0, those on its own web page count. PhotonVision does not know them, so enter them here.

## Subsystems

The **Subsystems** tab puts the motors to use.

| Field | Meaning |
|---|---|
| Leader | The main motor. If a motor has the name of a new subsystem, it is chosen already |
| Unit basis | The unit for positions and speeds: `m`, `cm`, `in`, `rot`, `rot_rpm` or `deg` |
| Position tolerance, velocity tolerance | How close it must be to its setpoint to count as finished |

**+ Add follower** adds a motor that copies the leader, and that uses the leader's settings. Set **Direction** to **Opposed** if it faces the other way.
**Edit** goes to the card of a motor.

These are juan's subsystems, besides its [swerve drive](../guides/swerve-drive.md):

| Subsystem | Motors | Gear ratio | Unit basis | Tolerance |
|---|---|---|---|---|
| PIVOT | 3 Kraken X60 | 67.5 | `deg` | 3° |
| EXTENSION | 3 Kraken X60 | 12.86 | `in` | 0.25 in |
| WRIST | 1 Kraken X44 | 30 | `deg` | 3° |
| INTAKE | 1 Kraken X44 | 1 | `rot` | 1 rot/s |

A [swerve drive](../guides/swerve-drive.md) is another kind of subsystem, with its own settings and substates.

### Simulation

A simulated robot moves without real hardware. For that, the **simulation** card of a subsystem asks for what the motors do not say. Choose a **Mechanism**, then enter its constants:

| Mechanism | For | Asks for |
|---|---|---|
| Elevator | Something that slides up and down | Sprocket radius, lowest and highest height, mass of what it carries |
| Arm | Something that turns about a pivot and has to hold its weight | Smallest and largest angle, distance from the pivot to the center of gravity, moment of inertia |
| Roller | Wheels and rollers that spin freely | Moment of inertia |

- The units are always those next to each field, whatever the **Unit basis** is.
- The gear ratio, and the model and number of motors, come from the motors. The card shows them.
- An arm is horizontal at 0 degrees. Its moment of inertia is the one about its pivot. CAD programs can calculate it.
- **Fill in from 3D robot** takes the mass, the center of gravity and the moment of inertia from your [3D robot](../guides/robot-model.md). Choose the **Part** of the subsystem in **3D Preview** first. Everything that sits on the part counts too, in the pose of the export. You still enter the radius and the ends of the travel yourself.

The [Simulation tab](../guides/simulation.md) and the exported robot code use these constants.

## Substate templates

| Template | Asks for |
|---|---|
| Neutral | Nothing. The motor coasts or brakes, as set in **When neutral** on its card |
| Duty cycle | A part of full power, from -1 to 1 |
| Voltage | A voltage |
| Current | A current |
| Position | A position |
| Velocity | A speed |
| Custom code | Your own code, by its Java symbol |

Position and velocity come in several kinds, named as in the robot library, such as **Position voltage trapezoidal**:

- **Voltage** or **current** is what the motor is controlled with. Current is `TorqueCurrentFOC` in Phoenix.
- **Trapezoidal** speeds up and slows down evenly, within the limits on the motor's card. It is Motion Magic in Phoenix.
- **Exponential** follows the motor's own curve, set by its exponential kV and kA. It is Motion Magic Expo in Phoenix.
- Without either, the motor goes straight for the target.
