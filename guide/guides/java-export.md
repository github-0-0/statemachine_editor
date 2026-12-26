# Export Java

The editor can write your project as one Java class for the robot library. It holds the motors, subsystems, state machines and triggers.

1. In **Saves & Export**, press **Export Java**.
2. If something is missing, it is listed below the button. Press a line to go there, then export again.
3. Put the file into `src/main/java/org/redtierobotics/generated/` of your robot project.

{% hint style="warning" %}
Do not change the file by hand. The next export replaces it.
{% endhint %}

## Use it in the robot code

The class is called like your project. This is for a project called ROBOT 2027 with the state machine TELEOP on top:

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
- A **position tolerance** or **velocity tolerance** for subsystems that a **Finished**, **Arrived** or **At setpoint** trigger waits for.
- A substate for every subsystem in **DEFAULT**, because the robot starts there.

## Which path wins

If several ways out of a state are possible at the same moment, those with a decision come first. Then it is the one that was drawn first.

## What it cannot do yet

- A swerve drive that a state uses
- The triggers **Vision aligned** and **Color seen**
- Gain slots other than 0
