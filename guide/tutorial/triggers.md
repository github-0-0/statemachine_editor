# 3. Set the triggers

Each trigger must know what to wait for. PIECE DETECTED has an orange **!**, and the **Problems** tab shows a 1, because it does not know yet which subsystem to watch.

Click a trigger on the board or in the list on the left. Its settings appear in the inspector on the right.

| Trigger | Setting |
|---|---|
| INTAKE BTN | **Button:** Left bumper |
| PIECE DETECTED | **Subsystem:** INTAKE, **Threshold (A):** `20` |
| L1 BTN | **Button:** A |
| SCORE BTN | **Button:** Right trigger |
| SCORED | **Duration (s):** `0.5` |

![The settings of PIECE DETECTED](../pictures/trigger-settings.jpg)

When PIECE DETECTED has its subsystem, the **!** disappears. The buttons and the time already have a value, so the editor cannot know that you want another one.

PIECE DETECTED is true when the motor of INTAKE draws more than 20 amps. If your robot has a sensor for this, add it on the **Hardware** tab and use the trigger [Beam break](../reference/triggers.md) instead.

{% hint style="info" %}
The settings also open when you add a trigger, so next time you can set each one right away.
{% endhint %}
