# Simulate the robot on a field

The **Simulation** tab puts your robot on the 2023 field (Charged Up). Motors, battery, wheels and collisions are simulated. You can drive it at once, or run your own robot code in this world.

{% hint style="warning" %}
This is a first version. The robot can push cones and cubes, but not pick them up or score yet.
{% endhint %}

## Drive it

1. The project needs a [swerve drive](swerve-drive.md) with its gear ratios, or the robot stands still.
2. Open **Simulation** and press **Start**, then **Enable**.
3. Drive with a gamepad, or with **W A S D** and turn with **Q** and **E**.

**Put back** puts the robot, cones and cubes back. A subsystem moves only if its simulation card on the **Subsystems** tab is filled in, and only with robot code. What cannot be simulated is listed under **Not simulated**.

**Robot mass** and where it starts are kept in this browser, not in the project. For the red alliance, it starts at the mirrored place. Changes to the project count from the next **Start**.

## Connect your robot code

The code runs on your computer, in WPILib's simulation. The editor sends it what the motors, encoders, gyro, battery, gamepad and sensors do, and gets the voltages of the motors back.

1. In `build.gradle` of the robot project, add this line below `wpi.sim.addDriverstation()`:

   ```
   wpi.sim.addWebsocketsServer().defaultEnabled = true
   ```

2. Update the robot library to a version that has `OutsideWorld`, and [export the Java](java-export.md) again.
3. Start **WPILib: Simulate Robot Code** in VS Code.
4. If the Sim GUI opens, choose **DS** > **Turn off DS** there. Otherwise it overwrites the gamepad.
5. Press **Start** on the **Simulation** tab. It finds the code by itself, also if the code starts later.

Subsystems and the drive are matched by their names, so they have to be the same in the editor and in the code. Only one browser tab can be connected at a time.

Under **Sensors** you switch digital inputs and CANranges by hand, because the simulation does not know where they are on the robot.

## What is not exact

- The weight and damping of the charge stations are guesses, as is the height of the robot's center of mass.
- Only the wheels touch the ramps of a charge station, not the frame.
- Paths and points use the size of the 2026 field, which is 6 cm wider.
