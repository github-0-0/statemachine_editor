# Export Java

The editor can write your project as Java for the robot library: one file for each subsystem, and one class with the state machines and triggers.

In Chrome and Edge, the editor can also [save straight into your robot project](robot-project.md).

1. In **Saves & Export**, press **Export Java**.
2. If something is missing, it is listed below the button. Press a line to go there, then export again.
3. Unpack the `.zip` into `src/main/java/org/redtierobotics/generated/` of your robot project. If you exported this project before, delete its old folder there first.

The project juan becomes:

```
generated/
  juan/
    Juan.java              the state machines and triggers
    mechanisms/
      Pivot.java           motors, settings and substates of PIVOT
      Extension.java
      Wrist.java
      Intake.java
      Drivetrain.java      the swerve drive
      SwerveDrive.java
      TunerConstants.java  the file from Tuner X
```

{% hint style="warning" %}
Do not change these files by hand. The next export replaces them.
{% endhint %}

## Use it in the robot code

The class with the state machines is called like your project. This is for juan, with the state machines TELEOP and AUTO 1 on top:

```java
private final Juan juan = new Juan();

@Override
public void autonomousStart() {
    juan.auto1.start();
}

@Override
public void autonomousPeriodic() {
    juan.auto1.periodic();
    juan.auto1.log();
}

@Override
public void teleopStart() {
    juan.teleop.start();
}

@Override
public void teleopPeriodic() {
    juan.teleop.periodic();
    juan.teleop.log();
}
```

Only the machine for the current mode runs. It also runs the machines below it, here MAIN.

Without a machine on top, robot code chooses the target, such as `juan.main.setTarget(juan.mainHigh)`.

## See it in AdvantageScope

If the project has a [3D robot](robot-model.md) from a robot folder, and its subsystems are linked to parts there, the exported class can publish where these parts are. Call its `logComponents()` in every loop, after `log()`:

```java
public void robotPeriodic() {
    juan.logComponents();
}
```

The class has this method only if a subsystem moves a part of a 3D robot.

1. In AdvantageScope, choose **Use Custom Assets Folder** in the app's menu, and open the folder `assets` of your robot project, not the robot's own folder in it. Then choose your robot in a **3D Field** tab. Use the folder that the editor saved, because AdvantageScope cannot show every `.zip` from FRCShaper.
2. Add the pose of the drive as the robot, such as `DRIVETRAIN/Pose` for juan.
3. Drag the list `Components` onto the robot. It has all parts in the right order.

Your robot library needs `TalonFxSubsystem.visualize()` and `logComponents()` for this.

## Game pieces and targets in the simulation

The simulation of WPILib has no game pieces and no camera pictures. So there, a switch replaces each **Beam break**, **Object near**, **Current spike** and **Target seen**. Turn it on in the dashboard to act as if the sensor saw something. It is called `SimTriggers/`, then the state machine and the trigger, such as `Tunables/SimTriggers/MAIN/PIECE DETECTED` for juan, and is off at the start. The real robot still uses its sensors.

While the [Simulation tab](simulation.md) is connected, there are cones and cubes. Then the triggers for them fire by themselves too. **Target seen** still needs its switch.

Your robot library needs `SmTrigger.tunableInSim()` for this.

## Your own code

For custom triggers and substates, the class has an interface `RobotCode` with one method for each symbol. Pass an object that has these methods: `new Juan(new MyRobotCode())`. Java reports the ones that are missing.

## What it needs

- A **mechanism** with its constants on the simulation card of each subsystem.
- A **position tolerance** or **velocity tolerance** for each subsystem that a state moves to a position or speed, because the robot waits until it is there. **Must be finished** in the inspector of a state says which ones count.
- For a **swerve drive**, its `TunerConstants.java` for Phoenix 27, a Pigeon 3 and a robot library with `SwerveDriveSubsystem`. See [What the Java has](swerve-drive.md#what-the-java-has).
- A substate for every subsystem in **DEFAULT**, because the robot starts there.
- For **cameras**, Limelight's library LimelightLib and a robot library with `LimelightCamera`. PhotonVision [has to wait](../reference/hardware.md#cameras) for its library. See [Cameras](../reference/hardware.md#cameras).

## Which path wins

If several ways out of a state are possible at the same moment, those with a decision come first. Then it is the one that was drawn first.

## What it cannot do yet

These are left out, and everything else is written. The editor lists them after the export, and so does the top of the Java file:

- **Some substates of a swerve drive**, such as following a path. The robot [stands still in them](swerve-drive.md#what-the-java-has).
- **Color seen.** Paths with this trigger are never taken, also with a NOT.
- **Cameras of PhotonVision**, until its library is out. Paths that wait for one are never taken either.

{% hint style="warning" %}
A state machine can stop at such a place and wait. Look at the list before you run the robot.
{% endhint %}

These parts stand still in AdvantageScope, which changes nothing on the robot: linkages such as a 4-bar, continuous elevators, and parts that turn and have an offset in **3D Preview**.

Gain slots other than 0 are not possible yet either. Those must be changed before the export.
