# Simulate the robot on a field

The **Simulation** tab puts your robot on a field, at first that of 2023 (Charged Up). Everything moves by forces, as on a real field. The arm has weight, the wheels slip, the battery sags, and the rollers of the intake hold a cone only by friction. You can play a whole match with the state machines of your project, or connect your own robot code.

![juan has placed a cone in autonomous](../pictures/simulation.jpg)

## Drive it

1. The project needs a [swerve drive](swerve-drive.md) with its gear ratios, or the robot stands still.
2. Open **Simulation** and press **Start**, then **Enable**.
3. Drive with a gamepad, or with **W A S D** and turn with **Q** and **E**. Hold the left **Shift** to move slowly.

It drives as your exported code does. The speed grows with the square of the stick, so half a stick is a quarter of the speed. How fast a full stick is comes from **Speed at 12 V** and **Max turn rate** of the swerve drive.

The 3D view can be [turned and moved](robot-model.md#move-the-view), also while the robot drives. **Show** chooses whether it shows the whole field, looks from the place of the drivers, or follows the robot.

To use other keys, open **Change keys**, click the key of an action and press the new one. If another action already has that key, the two swap. **Escape** cancels, and **Reset keys** brings the first ones back. The keys are kept in this browser and are named as on a US keyboard.

**Put back** puts the robot and all cones and cubes back. **Robot mass**, where the robot starts and what it **starts with** are kept in this browser, not in the project. For the red alliance, it starts at the mirrored place. Changes to the project count from the next **Start**, and the side panel says so while the old one still runs.

## Choose the field

**Field** at the top of the side panel has the fields of 2023 to 2026. Press **Stop** first if the simulation runs. The choice is kept in this browser.

| Field | What is there |
| --- | --- |
| Charged Up (2023) | The whole game: cones and cubes, human players, charge stations that tilt, and the score |
| Crescendo (2024), Reefscape (2025), Rebuilt (2026) | Only the field for driving: its walls, everything that stands on it, and its AprilTags |

On the last three, there are no pieces, human players or points yet. **Start match** runs the clock of that year, so you can try an autonomous there. Nothing of these fields moves: chains and cages do not swing.

The bumps of 2026 lift the robot, and a trench is too low for a tall one. Without a 3D robot, there are only bumpers 5 cm above the floor, so a robot that is too slow gets stuck on top of a bump.

The [Paths tab](paths.md#the-field-counts-for-your-robot-too) has a field of its own, which your exported code uses too. If it is another one, the side panel says so, because robot code then sends the red alliance to wrong places. **Use … there too** sets the Paths tab to the field of the simulation. Then export the code again.

## Your state machines run

As long as no robot code is connected, the editor runs the state machines of the project itself. It uses the gains and limits of your motors, so a wrong `kP` is wrong here too. The machine starts in its default state each time the robot is enabled, as in your code. The line below the view says in which state each machine is, for how long, and what it waits for.

A **Timer elapsed** counts from when the robot enters the state. But the robot leaves a state only [when it is finished](state-machines.md#when-a-state-is-finished), so a timer that is over while the arm still moves does nothing until the arm is there. The line then says for example "MAIN: PLACE for 1.4 s, waits for ARM".

- **In autonomous** and **In teleop** choose the machine on top, if there are several.
- The keys **1** to **8** are the buttons A, B, X and Y, the bumpers and the triggers of the gamepad.
- The gamepad moves what no state machine uses: the drive, and the intake with the left trigger (in) and the right one (out).
- A state can send the drive to a point or along a path. For a path, open your [robot project](robot-project.md) first, because the paths are in its folder.
- Custom triggers and substates do nothing here, because only your robot code knows them.

To test only the robot, set **Without robot code** to **Only drive with the gamepad**.

A subsystem moves only if its simulation card on the **Subsystems** tab is filled in. What cannot be simulated is listed under **Not simulated**.

## Play a match

**Start match** puts everything back and runs 15 seconds of autonomous, a short pause, and teleop until 2:30 are over. The robot is enabled and disabled by itself. Without a match, the score counts too, as in teleop.

The score is above the view: your alliance on the left, and below it what the points are for. It counts cones and cubes on the grid, links, leaving the community, parking and the charge station. A piece counts when it lies still on its node and no longer on the robot.

The **human players** put pieces on the two shelves and into the chute:

- **Put on empty shelves** chooses what they put there by themselves.
- The buttons below it give one piece. The key **H** gives one into the chute.
- They have 23 cones and 18 cubes.

## The intake

The intake is a subsystem whose simulation card says **Roller**. Its rollers are soft and turn with their motor. What they touch is pulled along by friction, and that is all that holds it. So a cone slips out if the rollers are too far apart, turn the wrong way or are too weak.

Before you press **Start**, say where its rollers are:

1. Load your [3D robot](robot-model.md).
2. Under **Intake**, press **Add rollers from the 3D view** and click a roller. Rollers of the same shape on the same part come along. Their size and direction are read from the model.
3. Do that again for other rollers. They are orange in the 3D view, and the arrows show which way they turn to pull a piece in. If one is wrong, open it in the list and check **Turns the other way**.
4. **Voltage that pulls in** is positive or negative, as on your robot.
5. **Sensor that sees the piece** is a digital input or CANrange, if the robot has one.

![The rollers of juan's intake](../pictures/simulation-intake.jpg)

The rollers are saved with the project. Without a choice, there are two upright ones in front of the bumpers, so that every robot can pick something up. **Change these rollers** lets you type where they are.

Your robot code sees a piece in two ways:

- The rollers cannot turn further, so the **current rises**. **Current spike** fires by itself.
- The **sensor** is a beam between the rollers. A digital input turns on, or off if it is set to inverted. A CANrange measures 2 cm. So **Beam break** and **Object near** fire by themselves.

For exported triggers, the robot library needs a version whose `tunableInSim()` knows this simulation. With an older one, use the [switches on the dashboard](java-export.md#game-pieces-and-targets-in-the-simulation). Other sensors are switched by hand under **Sensors**, because the simulation does not know where they are.

{% hint style="info" %}
How high the current gets depends on your gains. If a **Current spike** never fires, look at the amperes below the view while the rollers hold a piece.
{% endhint %}

## Cameras and AprilTags

The cameras of your robot, the `VISION` sensors on the [Hardware tab](../reference/hardware.md#cameras), see the AprilTags of the field. Enter where each camera is on the robot, or it is not simulated. A green line goes from a camera to each tag that it sees, and the line below the view says which ones these are. The field and the pieces hide tags, but parts of your own robot do not.

With your robot code, the cameras work as on the real field. The code gets results with noise and a delay from the simulator of Limelight or PhotonVision, and corrects the position of the drive with them. The last line below the view says how far off that position is. This needs a robot library whose cameras know this simulation. The simulated cameras are a Limelight 4, and for PhotonVision one with 1280 × 800 pixels, whatever you have.

**Target seen** fires by itself, with and without robot code.

{% hint style="info" %}
In the simulation, the robot code uses the tags of the field that is simulated. On the real robot, they are those of this season.
{% endhint %}

## What the robot can hit

Every part of your 3D robot has a collider, a simple shape around it. So the arm stops at the floor, pushes cones over and gets stuck behind a pole. **Show colliders** draws the shapes of the robot, the field and the pieces.

![The colliders of juan and the grid](../pictures/simulation-colliders.jpg)

For this, link each subsystem to [its part](robot-model.md#load-it). Without a 3D robot, there are only the bumpers and the intake.

## Connect your robot code

The code runs on your computer, in WPILib's simulation. The editor sends it what the motors, encoders, gyro, battery, gamepad and sensors do, and gets the voltages of the motors back.

1. In `build.gradle` of the robot project, add this line below `wpi.sim.addDriverstation()`:

   ```
   wpi.sim.addWebsocketsServer().defaultEnabled = true
   ```

2. Update the robot library to a version that has `OutsideWorld`, and [export the Java](java-export.md) again.
3. Start **WPILib: Simulate Robot Code** in VS Code.
4. If the Sim GUI opens, choose **DS** > **Turn off DS** there. Otherwise it overwrites the gamepad.
5. Press **Start** on the **Simulation** tab. It finds the code by itself, also if the code starts later. The editor then no longer runs the state machines.

The line below the view says how often the code answers. About every 4 ms is good. If your computer is busy, the answers come later, and the robot then drives a little worse than the real one would.

Subsystems and the drive are matched by their names, so they have to be the same in the editor and in the code. Only one browser tab can be connected at a time.

## What is not exact

- The weight and damping of the charge stations, the thickness of a cone and how soft the rollers are are guesses. So is the height of the robot's center of mass.
- The weight of the arm comes from the simulation cards, not from the 3D robot.
- Parts of the robot do not hit each other, and nothing stops a wrist whose cables would.
- The parts of a [linkage](robot-model.md#linkages) push pieces, but nothing pushes them back.
- There are no other robots, fouls or ranking points.

The 3D models of the fields come from AdvantageScope, see [the drawings of the fields](paths.md#the-drawings-of-the-fields).
