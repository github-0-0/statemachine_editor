# Add a swerve drive

A swerve drive is a subsystem with 8 motors, 4 CANcoders and a Pigeon 2. Its substates drive the whole robot: with a controller, along a path of PathPlanner, or to a point on the field.

## Load it from Tuner X

1. On the **Subsystems** tab, choose **Swerve drive** in the dropdown and press **+ Add Subsystem**. Without a name, it is called DRIVETRAIN.
2. Press **Load CTRE file** and choose the `TunerConstants.java` that the swerve generator of Tuner X wrote. In a robot project, it is in the folder `generated`.

![A swerve drive after loading its file](../pictures/swerve-drive.jpg)

The motors and sensors now have cards on the **Hardware** tab, with their CAN IDs, bus, gains and current limits. A motor or sensor that you had added at the same CAN ID before is used, unless another subsystem has it.

The file and its class can have another name, and gains can be calculated from other constants in the same file, such as those from SysId. If a value cannot be worked out, a message names it, and you enter it yourself.

You can load the file again after a change in Tuner X. The names of the motors and sensors stay.

{% hint style="info" %}
Not read are settings of the Pigeon 2 and values for simulation. Phoenix uses the slip current as the stator current limit of the drive motors, so another limit for them in the file has no effect, and is not read either. Files from 2024 have to be generated again.
{% endhint %}

## Set it up by hand

Choose the motors and sensors from the dropdowns, or press **Add missing devices** to add all that are not chosen yet. Then set their CAN IDs on the **Hardware** tab, and enter the gear ratios and the speed at 12 V.

**Forward** and **Left** are the place of a wheel, measured from the middle of the robot.

## What it can do

| Template | Asks for |
|---|---|
| Drive with a controller | Controller port, field-centric or not, speed, turn rate and deadband |
| Follow path | A [path of PathPlanner](paths.md), from your robot project or by its name, and whether the robot starts there |
| Go to point | X, Y and heading [on the field](paths.md#go-to-a-point), and how fast to go |
| Lock wheels (X) | Nothing. The wheels form an X, so that the robot is hard to push |
| Idle | Nothing. The motors get no output |
| Custom code | Your own code, by its Java symbol |

Points are measured from the corner of the blue alliance, as in PathPlanner. With **Mirror for the red alliance**, a path or point is mirrored when you play for red.

## Use it in TELEOP and AUTO

Use the drive in the [state machines on top](state-machines.md), next to the machine that moves the rest of the robot:

- **TELEOP** has a state in which the drivetrain is in DRIVE.
- **AUTO** has a state for each path. Lead from one to the next with the trigger **Finished**, which is true when the path has been followed to its end.

They take turns, so they can share the drive. If the machine below them uses it, they cannot.

## Where an auto starts

To follow a path, the robot must know where it is on the field. Tick **The robot starts here** on the first path of each auto routine, and leave it off on the others. When that path begins, the robot takes the start of the path as its position, so place it there before the match.

In PathPlanner, the heading of the robot at that place is the **starting state** of the path.

In TELEOP, field-centric driving uses the same heading. To set it by hand, turn the robot away from your drivers and call `robot.drivetrain.seedFieldCentric()` in robot code, for example when a button is pressed.

## How closely it follows

These are in the settings of the drive:

| Setting | Meaning |
|---|---|
| Path position gain, path rotation gain | How strongly the robot corrects when it is off its way |
| Point tolerance, heading tolerance | How close to a point counts as there. **Go to point** is finished only then |

## Prepare the robot project

The [Java export](java-export.md) builds the drive on CTRE's own `CommandSwerveDrivetrain`, from its [example with PathPlanner](https://github.com/CrossTheRoadElec/Phoenix6-Examples/tree/110f8c3/java/SwerveWithPathPlanner) for WPILib 2027 alpha 7, Phoenix 26.70.0-alpha-2 and PathPlannerLib 2027.0.0-alpha-4.1. Do this once in the robot project:

1. In `vendordeps`, delete `CommandsV3.json` and add [CommandsV2.json](https://github.com/CrossTheRoadElec/Phoenix6-Examples/blob/110f8c3/java/SwerveWithPathPlanner/vendordeps/CommandsV2.json). PathPlannerLib is built on Commands v2, and WPILib does not allow both. Your own code needs no commands.
2. Install PathPlannerLib with this link: `https://3015rangerrobotics.github.io/pathplannerlib/PathplannerLibSystemCoreAlpha.json`
3. Open the robot project in the PathPlanner app and enter the mass, wheels and motors of the robot in its settings. It saves them as `src/main/deploy/pathplanner/settings.json`.
4. Draw the paths there, or on the [Paths tab](paths.md). Their names are the ones that **Follow path** asks for.

The Java has only the paths that a state uses. If one of them or the settings are missing, the robot code stops when it starts, and a message says so.

{% hint style="warning" %}
Try the drive with the wheels off the ground first, then slowly on the floor. Check that every wheel turns the right way before you follow a path.
{% endhint %}

{% hint style="info" %}
Of the settings of the 8 motors, the Java has the gains, direction and current limits. Phoenix sets the others itself.
{% endhint %}
