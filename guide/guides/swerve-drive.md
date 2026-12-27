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
| Follow path | A [path of PathPlanner](paths.md), from your robot project or by its name |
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
