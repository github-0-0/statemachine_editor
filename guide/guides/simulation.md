# Simulate the robot on a field

The **Simulation** tab puts your robot on the 2023 field (Charged Up). Motors, battery, wheels and collisions are simulated. You can drive it at once, or run your own robot code in this world.

{% hint style="warning" %}
This is a first version. The robot can pick up cones and cubes, but not score them yet.
{% endhint %}

## Drive it

1. The project needs a [swerve drive](swerve-drive.md) with its gear ratios, or the robot stands still.
2. Open **Simulation** and press **Start**, then **Enable**.
3. Drive with a gamepad, or with **W A S D** and turn with **Q** and **E**.

The 3D view can be [turned and moved](robot-model.md#move-the-view), also while the robot drives.

To use other keys, open **Change keys**, click the key of an action and press the new one. If another action already has that key, the two swap. **Escape** cancels, and **Reset keys** brings the first ones back. The keys are kept in this browser and are named as on a US keyboard.

**Put back** puts the robot, cones and cubes back. A subsystem moves only if its simulation card on the **Subsystems** tab is filled in. Without robot code, only the drive and the intake move. What cannot be simulated is listed under **Not simulated**.

**Robot mass** and where it starts are kept in this browser, not in the project. For the red alliance, it starts at the mirrored place. Changes to the project count from the next **Start**.

## Pick up cones and cubes

The intake is a subsystem whose simulation card says **Roller**. Under **Intake**, before you press **Start**, choose:

- **Roller**: the subsystem. At first it is the one with "intake" in its name, or else the first roller.
- **Click its place on the robot**: press it, then click the intake in the 3D view. That says on which part it is, and where. It needs a [3D robot](robot-model.md).
- **On the part**: a part that moves, such as the end of an arm, carries the intake and the piece with it. **Frame** does not move.
- **X**, **Y** and **Z** of the middle of the roller, in meters from the middle of the robot on the floor. They count with the 3D robot as it was exported, before its parts move.
- **Takes pieces from**: the side on which the pieces are, also with the 3D robot as it was exported.
- **Width** of the roller, and **Height** of the orange box. Half of it is above the roller and half below. If the intake takes pieces from above or below, this is its **Length** instead.
- **Depth**: how far the orange box sticks out from the roller.
- **Voltage that pulls in**: positive or negative.
- **Sensor that sees the piece**: a digital input or CANrange, if the robot has one.

The orange box in the 3D view shows where the middle of a cone or cube has to be. All but the choice of the roller is saved with the project. Without a choice, the intake is at the front bumpers.

Drive up to a cone or cube until it is in the orange box, and let the roller turn inward. Without robot code, the left trigger (at first key **7**) pulls in and the right one (at first key **8**) pushes out. The piece moves in as fast as the roller turns.

The intake takes a piece only while its motor pulls inward. If the roller stops before the piece is all the way in, the piece falls out. To push a piece out, let the roller turn the other way: the faster it turns, the farther the piece flies.

When it is all the way in, the intake holds it:

- The roller cannot turn further, so its motor stalls and the **current rises**, as on the real robot.
- The **sensor** sees the piece. A digital input turns on, or off if it is set to inverted. A CANrange measures 2 cm.

So the triggers **Current spike**, **Beam break** and **Object near** of your robot code fire by themselves. For exported triggers, the robot library needs a version whose `tunableInSim()` knows this simulation. With an older one, use the [switches on the dashboard](java-export.md#game-pieces-in-the-simulation).

{% hint style="info" %}
How high the current gets depends on your gains. If a **Current spike** never fires, look at the amperes below the view while the intake holds a piece.
{% endhint %}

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

Under **Sensors** you switch the other digital inputs and CANranges by hand, because the simulation does not know where they are on the robot.

## What is not exact

- The weight and damping of the charge stations are guesses, as is the height of the robot's center of mass.
- Only the wheels touch the ramps of a charge station, not the frame.
- The intake holds one piece. A held piece weighs nothing and touches nothing, and so do the arm and the other moving parts.
- Paths and points use the size of the 2026 field, which is 6 cm wider.
