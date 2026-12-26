# 3. Set the triggers

Each trigger must know what to wait for. HAS PIECE has an orange **!**, and the header says **1 to finish**, because it has no sensor yet.

Click a trigger on the board or in the list on the left. Its settings appear in the inspector on the right.

| Trigger | Setting |
|---|---|
| INTAKE BTN | **Button:** Left bumper |
| HAS PIECE | **Sensor:** PIECE SENSOR |
| SCORE BTN | **Button:** Right bumper |
| SCORED | **Duration (s):** `0.5` |

![The settings of INTAKE BTN](../pictures/trigger-settings.jpg)

When HAS PIECE has its sensor, the **!** disappears. The buttons and the time already have a value, so the editor cannot know that you want another one.

{% hint style="info" %}
The settings also open when you add a trigger, so next time you can set each one right away.
{% endhint %}
