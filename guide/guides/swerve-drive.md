# Add a swerve drive

A swerve drive is a subsystem with 8 motors, 4 CANcoders and a Pigeon. Its substates drive the whole robot: with a controller, along a path of PathPlanner, or to a point on the field.

## Load it from Tuner X

1. On the **Subsystems** tab, choose **Swerve drive** in the dropdown and press **+ Add Subsystem**. Without a name, it is called DRIVETRAIN.
2. Press **Load CTRE file** and choose the `TunerConstants.java` that the swerve generator of Tuner X wrote. In a robot project, it is in the folder `generated`.

![A swerve drive after loading its file](../pictures/swerve-drive.jpg)

The motors and sensors now have cards on the **Hardware** tab, with their CAN IDs, bus, gains and current limits. A file for Phoenix 27 also says which Kraken and which Pigeon they are. A motor or sensor that you had added at the same CAN ID before is used, unless another subsystem has it.

The file and its class can have another name, and gains can be calculated from other constants in the same file, such as those from SysId. If a value cannot be worked out, a message names it, and you enter it yourself.

You can load the file again after a change in Tuner X. The names of the motors and sensors stay.

{% hint style="info" %}
Not read are settings of the Pigeon and values for simulation. Phoenix uses the slip current as the stator current limit of the drive motors, so another limit for them in the file has no effect, and is not read either. Files from 2024 have to be generated again.
{% endhint %}

## Set it up by hand

Choose the motors and sensors from the dropdowns, or press **Add missing devices** to add all that are not chosen yet. Then set their CAN IDs on the **Hardware** tab, and enter the gear ratios and the speed at 12 V. For the [Java export](#what-the-java-has), you need the file as well.

**Forward** and **Left** are the place of a wheel, measured from the middle of the robot.

## What it can do

| Template | Asks for |
|---|---|
| Drive with a controller | Controller port, field-centric or not, and speed |
| Follow path | A [path of PathPlanner](paths.md), from your robot project or by its name, and whether the robot starts there |
| Go to point | X, Y and heading [on the field](paths.md#go-to-a-point) |
| Lock wheels (X) | Nothing. The wheels form an X, so that the robot is hard to push |
| Idle | Nothing. The motors get no output |
| Custom code | Your own code, by its Java symbol |

Points are measured from the corner of the blue alliance, as in PathPlanner. With **Mirror for the red alliance**, a path or point is mirrored when you play for red.

## Use it in TELEOP and AUTO

Use the drive in the [state machines on top](state-machines.md), next to the machine that moves the rest of the robot:

- **TELEOP** has states in which the drivetrain is in DRIVE. On juan, DEFAULT and SCORE choose it. In between, the drivetrain is **Unchanged**, so the driver can always drive.
- **AUTO** has a state for each path. Connect each one straight to the next. The robot goes on when the path has been followed to its end.

They take turns, so they can share the drive. juan's MAIN moves only the arm and the intake. If the machine below them uses it, they cannot.

## Where the robot is

To go to a point, the robot must know where it is on the field. Tell it in robot code, before the state machine starts: `juan.drivetrain.drivetrain.resetPose(pose)`. Phoenix 27 measures this position from the corner of the **red** alliance.

For paths, there is **The robot starts here**. Tick it on the first path of each auto routine, and leave it off on the others. In PathPlanner, the heading of the robot at that place is the **starting state** of the path.

In TELEOP, field-centric driving uses the same heading. To set it by hand, turn the robot away from your drivers and call `juan.drivetrain.drivetrain.seedFieldCentric()` in robot code, for example when a button is pressed.

## How it moves

These are on the card **How it moves**, below the wheels, and hold for all its substates:

| Setting | Meaning |
|---|---|
| Max turn rate, max turn acceleration | How fast the robot turns. Its full speed is the speed at 12 V |
| Max acceleration | Handed to your robot library, which does not use it yet |
| Point kP, kI, kD | How strongly the robot corrects its place when it goes to a point. **Point turn** is the same for its heading |
| Path kP, kI, kD | The same along a path |
| Point tolerance, heading tolerance | How close to a point counts as there. **Go to point** is finished only then |

The robot goes to a point in a straight line, at up to full speed. It does not avoid obstacles. If it drives past the point, lower **Point kP** or raise **Point kD**.

## What the Java has

The export copies the `TunerConstants.java` that you loaded into `mechanisms`, and builds the drive from its constants. What you changed in the editor since then, such as a CAN ID or a gain, is set on top of them, and the copy stays as Tuner X wrote it. So the export needs this file, also for a drive that you set up by hand. If your project had its drive before, press **Load CTRE file** once more.

The [Java export](java-export.md) builds on `SwerveDriveSubsystem` of the robot library, so the robot project needs a library that has this class, with WPILib 2027 beta 1 and Phoenix 27. It takes a **Pigeon 3** as its gyro, and no Pigeon 2.

The library cannot do these yet. If a state uses one, the export says so, and the robot stands still there with its wheels in an X:

- **Follow path**, because the library cannot load paths until PathPlanner is there for WPILib 2027 beta. A state with a path is never finished, so the state machine waits in it.
- **Drive with a controller** that is not field-centric, or slower than full speed.

{% hint style="warning" %}
Try the drive with the wheels off the ground first, then slowly on the floor. Check that every wheel turns the right way before you follow a path.
{% endhint %}

{% hint style="info" %}
Of the settings of the 8 motors, the Java has the gains, direction and current limits. Phoenix sets the others itself.
{% endhint %}
