# 4. Say what each state does

The robot knows when to change states. Now say what its parts do in each one. Open the **Substates** tab.

Each row is a state and each column is a subsystem. Fill in these three rows:

| State | LIFT | ARM | ROLLERS |
|---|---|---|---|
| DEFAULT | DOWN | IN | STOPPED |
| INTAKE | DOWN | OUT | GRAB |
| SCORE | UP | OUT | SPIT |

HOLD does the same as DEFAULT, so copy it: press **Copy from…** in the row of HOLD and choose **DEFAULT**.

![The finished table](../pictures/substates.jpg)

The 3D preview on the right shows the state whose row you used last.

If a substate is missing, press **+** next to the subsystem's name, which goes to the **Subsystems** tab to add it. A new state can be added in the last row.

**Unchanged** means that the subsystem keeps doing what it did in the state before.

{% hint style="info" %}
You can also select a state in **FSM Editor** and set its substates in the inspector.
{% endhint %}
