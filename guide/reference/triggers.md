# Triggers

Press **+ Trigger** at the top left and choose a preset. Then select it on the board to change its settings.

| Preset | True when | Settings |
|---|---|---|
| Controller button | The button is pressed | Controller port, button, debounce |
| Beam break | The sensor sees something | Sensor (`DIO_DIGITAL_INPUT` or `CANRANGE`), sensor inverted |
| Object near | The sensor sees something closer than the distance | Sensor (`CANRANGE`), maximum distance, debounce |
| Color seen | The sensor sees this color | Sensor (`CANANDCOLOR`), color, hue tolerance, debounce |
| At setpoint | The subsystem has reached its setpoint | Subsystem, tolerance, hold time |
| Current spike | The motor draws more current than the threshold | Subsystem, threshold, debounce |
| Timer elapsed | The time is over | Duration |
| Target seen | The camera sees a target | Camera, debounce |
| Drive aligned | The [swerve drive](../guides/swerve-drive.md) is at the point and faces the right way, whatever it does at the time | Point, point tolerance, heading tolerance, debounce |
| Arrived | The [machine below](../guides/state-machines.md) has reached the chosen state | State machine |
| Decision | The way to the target leads [through it](../guides/decisions.md) | None |

A `CANRANGE` works as a beam break too: it sees something that is closer than the distance set in the sensor itself. Use **Object near** to choose the distance here.

**Color seen** compares the hue that the sensor measures with the hue of the color: red 0°, orange 30°, yellow 60°, green 120°, blue 220° or purple 280°. The tolerance says how far off it may be.

**Beam break** on a DIO port sees something while the input is on (`true`). Many sensors work the other way round: check **Inverted** on the sensor's card or **Sensor inverted** in the trigger for those, but not both.

**Current spike** needs no sensor. juan sees a game piece this way: when its rollers hold one, their motor draws more than 20 amps. Without a **debounce**, the short spike when a motor starts can count too.

**At setpoint** with a tolerance of 0 uses the tolerance of the subsystem.

**Drive aligned** uses the points of the **Paths** tab. It also works while a driver steers. In older projects it replaces **Vision aligned**, so choose a point there.

**Debounce** and **hold** are times in seconds. The signal must stay that long before it counts.

The robot leaves a state only when it [is finished](../guides/state-machines.md#when-a-state-is-finished), whatever the trigger. Older projects can have a trigger **Finished** for this. It still works, but you no longer need it.

## Your own code

For anything else, press **+ Trigger** and choose **Custom code**. Then set its **Symbol** in the inspector. That is the name it has in your robot code, such as `atSpeed`. The [Java export](../guides/java-export.md) asks for a method with this name.

## NOT

NOT waits until the trigger is not true. Right-click the trigger and choose **Add NOT** or **Remove NOT**, or check **Inverted (NOT)** in the inspector.

## Triggers in a row

When two triggers follow each other, such as L2 → ALIGNED, the robot goes on only if both are true.
