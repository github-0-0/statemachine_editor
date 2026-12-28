# Export Java

The editor can write your project as Java for the robot library: one file for each subsystem, and one class with the state machines and triggers.

In Chrome and Edge, the editor can also [save straight into your robot project](robot-project.md).

1. In **Saves & Export**, press **Export Java**.
2. If something is missing, it is listed below the button. Press a line to go there, then export again.
3. Unpack the `.zip` into `src/main/java/org/redtierobotics/generated/` of your robot project. If you exported this project before, delete its old folder there first.

A project called ROBOT 2027 with the subsystems ARM and ROLLER becomes:

```
generated/
  robot2027/
    Robot2027.java       the state machines and triggers
    mechanisms/
      Arm.java           motors, settings and substates of ARM
      Roller.java
```

{% hint style="warning" %}
Do not change these files by hand. The next export replaces them.
{% endhint %}

## Use it in the robot code

The class with the state machines is called like your project. This is for ROBOT 2027 with the state machine TELEOP on top:

```java
private final Robot2027 robot = new Robot2027();

public void teleopInit() {
    robot.teleop.start();
}

public void teleopPeriodic() {
    robot.teleop.periodic();
    robot.teleop.log();
}
```

Only the machine for the current mode runs. It also runs the machines below it.

Without a machine on top, robot code chooses the target, such as `robot.main.setTarget(robot.mainScoreL4)`.

## Your own code

For custom triggers and substates, the class has an interface `RobotCode` with one method for each symbol. Pass an object that has these methods: `new Robot2027(new MyRobotCode())`. Java reports the ones that are missing.

## What it needs

- A **mechanism** with its constants on the simulation card of each subsystem.
- A **position tolerance** or **velocity tolerance** for subsystems that a **Finished**, **Arrived** or **At setpoint** trigger, or an arrow straight from state to state, waits for.
- A substate for every subsystem in **DEFAULT**, because the robot starts there.

## Which path wins

If several ways out of a state are possible at the same moment, those with a decision come first. Then it is the one that was drawn first.

## What it cannot do yet

These are left out, and everything else is written. The editor lists them after the export, and so does the top of the Java file:

- **Swerve drives.** The robot does not drive. States that also move other subsystems still do that. A **Finished**, **Arrived** or arrow straight to the next state that waits for a path or point never becomes true, so the state machine waits there.
- **Vision aligned** and **Color seen.** Paths with these triggers are never taken, also with a NOT.

{% hint style="warning" %}
A state machine can stop at such a place and wait. Look at the list before you run the robot.
{% endhint %}

Gain slots other than 0 are not possible yet either. Those must be changed before the export.
