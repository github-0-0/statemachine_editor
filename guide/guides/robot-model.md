# Use your own 3D robot

The 3D preview starts with simple shapes. You can show your own robot instead, such as juan:

![juan in the state HIGH, with its settings](../pictures/robot-model.jpg)

{% hint style="warning" %}
The 3D preview is unfinished. Gears and other relations between turning parts do not work yet. This changes nothing about your state machine.
{% endhint %}

## Export it with FRCShaper

Export the robot from Onshape with FRCShaper. You get a `.zip` with the robot, its moving parts and how they move.

- **Give each moving part a joint** in Onshape: a revolute mate if it turns, a slider if it slides. The export then knows where it turns and in which direction.
- **For an elevator or a telescope,** set limits on the sliders. If its stages always move together (cascade), also add a linear relation between them. Without a relation it is continuous: the last stage slides first, and lifts the one below it when it reaches its upper limit.
- **For a linkage,** such as a 4-bar intake, add a revolute mate at every pivot. Check that it moves when you drag it in Onshape. The part that is mounted to the robot must be the one that stays still in the export.
- **A part that is only fastened** can still be moved. You choose how in the editor. It turns around its own middle, which is right for rollers, but not for arms.

Newer exports have a `mates.json` in the `.zip`, with the directions, limits and relations from your CAD. Older ones do not, so export and load your robot again to get them.

If you export with the Robot exporter mod for FRCShaper, version 0.5.0 or newer, the `.zip` also has the mass and inertia of each part. They can [fill in the simulation](../reference/hardware.md#simulation) of your subsystems. For that, give every part a material in Onshape.

Any other AdvantageScope robot folder works too. Its parts are then only numbered.

## Load it

1. In **3D Preview**, press **Load robot** and choose the `.zip`. Save the project to keep the robot.
2. Under **What each subsystem moves**, choose a **Part** for each subsystem. While you use its settings, its part is red, also when it is inside the robot.
3. If the export has no joint there, choose the **Motion** and the **Axis**.
4. Choose a **State** to see its pose. If a part moves the wrong way, use **Scale** with a minus, such as `-1`. If it starts in the wrong place, change the **Offset**.

A part that sits on another one moves along with it. The list says so, such as *moves with Arm*. If stages slide together in your CAD, choose any of them as the **Part**, and the others follow. The setpoint is how far the chosen stage gets in total. So choose the last stage if your setpoint is the height of the carriage. In a continuous elevator, always choose the last one.

## Move the view

- **Drag** to turn it.
- **Drag with the right mouse button**, or with **Shift**, to move it. On a touch screen, use two fingers. It stays there when you choose another state.
- **Scroll** to zoom in the tabs **3D Preview** and **Simulation**.
- **Double-click** to put the view back.

## See it on the field

If a state machine runs a [swerve drive](swerve-drive.md), its states show the robot on the field:

- **Go to point** puts it at the point.
- **Follow path** drives it along the path, again and again. For this, open your [robot project](robot-project.md), because the paths are in its folder. The speed is about right, but constraint zones are left out.
- With any other substate, nobody knows where the robot is. It then stands in front of the blue wall, and the line below the view says so.

Under **Show** in the **3D Preview** tab, choose **Whole field**, **Robot on the field** or **Robot only**. If there is no **Show**, the open machine does not run the drive. Open the one above it, such as TELEOP.

The field is that of the **Paths** tab, seen by the blue alliance. Without a 3D robot, a box with bumpers stands for yours. Its size comes from the settings of PathPlanner.

## Example: juan

juan's arm is a telescope on a pivot, with the intake at its end. These are its links:

| Subsystem | Part | What moves |
|---|---|---|
| PIVOT | Stage 0 | The whole arm turns |
| EXTENSION | Stage 2 | Stage 1 slides along by half the distance |
| WRIST | End Effector | The intake turns |
| INTAKE | None | Its rollers are not a part of their own in the export |

EXTENSION is linked to Stage 2, the last one, so its setpoint of 44.3 inches for HIGH is how far the whole arm slides out. All scales are 1 and all offsets 0, because the joints of the CAD are used.

## Linkages

In a linkage, link one subsystem to the part that the motor turns. The others follow, and the preview stops where the linkage locks.

## If the robot comes apart

The export can have the wrong part on top, even if the CAD is right. For example, the last stage of an arm hangs on the end effector, and both stay in the air when the arm turns. Correct it under **What each part sits on**:

1. For each part that stays behind, choose what it is **Attached to**. Its joint stays: if you attach the end effector to the last stage, the wrist turns the end effector.
2. For an elevator or a telescope with several stages, and no relation in the CAD, choose **Slide out further, as the next stage** for the later ones. One subsystem then moves all of them, by the same distance each. Here too, the setpoint is how far the chosen stage gets in total.

The parts of a telescope could look like this:

| Part | Attached to | When it slides |
|---|---|---|
| Stage 0 | The frame | |
| Stage 1 | Stage 0 | |
| Stage 2 | Stage 1 | Slide out further, as the next stage |
| End effector | Stage 2 | |

This is kept in your browser, and used again when you load a new export of the same robot. An exported project has it too.

## Without FRCShaper

You can also load two files together: one `.glb` with the whole robot, and a `robot-model.json` that says which parts move, and how. This one moves an elevator and an arm:

```json
{
  "format": "monophonic-robot-model",
  "version": 1,
  "joints": [
    { "name": "elevator", "node": "Elevator_Carriage", "motion": "linear", "axis": [0, 1, 0], "limits": [0, 1.2] },
    { "name": "arm", "node": "Arm", "motion": "rotational", "axis": [0, 0, 1], "pivot": [0, 0.8, 0], "limits": [-90, 90] }
  ]
}
```

| Key | Meaning |
|---|---|
| `name` | Your name for the joint |
| `node` | The name of the part in the `.glb`, with the same capitals |
| `motion` | `linear` slides, `rotational` turns |
| `axis` | The direction it slides in, or turns around |
| `pivot` | A point on the axis, in meters. Only for `rotational` |
| `limits` | The lowest and highest position, in meters or degrees. You can leave it out |

## If it looks wrong

- **A part turns around the wrong point:** with FRCShaper, give it a revolute mate and export again. In a `robot-model.json`, the pivot must be in meters, measured in the exported file.
- **A single `.glb` lies on its side:** export it with Y up.
- **The file is refused:** everything must be inside the `.glb` files, without Draco, Meshopt or KTX2 compression.

{% hint style="info" %}
The robot is saved with the project, and is in the file when you export it. So send that file only to people who may have your CAD.
{% endhint %}
