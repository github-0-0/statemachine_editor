# Triggers

Press **+ Trigger** at the top left and choose a preset. Then select it on the board to change its settings.

| Preset | True when | Settings |
|---|---|---|
| Controller button | The button is pressed | Controller port, button, debounce |
| Beam break | The sensor sees something | Sensor, sensor inverted |
| Object near | The sensor sees something closer than the distance | Sensor (`CANRANGE`), maximum distance, debounce |
| At setpoint | The subsystem has reached its setpoint | Subsystem, tolerance, hold time |
| Current spike | The motor draws more current than the threshold | Subsystem, threshold, debounce |
| Timer elapsed | The time is over | Duration |
| Vision aligned | The camera sees the target close and straight enough | Camera, maximum distance, yaw tolerance |
| Finished | The state before it has done what it asks for, such as following a path | None |
| Arrived | The [machine below](../guides/state-machines.md) has reached the chosen state | State machine |
| Decision | The way to the target leads [through it](../guides/decisions.md) | None |

**Debounce** and **hold** are times in seconds. The signal must stay that long before it counts.

## Your own code

For anything else, press **+ Trigger** and choose **Custom code**. Then set its **Symbol** in the inspector. That is the name it has in your robot code, such as `atSpeed`.

## NOT

NOT waits until the trigger is not true. Right-click the trigger and choose **Add NOT** or **Remove NOT**, or check **Inverted (NOT)** in the inspector.

## Triggers in a row

When two triggers follow each other, such as WANT L3 → CONFIRM, the robot goes on only if both are true.
