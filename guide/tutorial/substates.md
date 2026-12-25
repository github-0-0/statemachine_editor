# 4. Say what each state does

The robot knows when to change states. Now say what its parts do in each one. Open the **Substates** tab.

Each row is a state and each column is a subsystem. Fill in these three rows:

| State | LIFT | ARM | ROLLERS |
|---|---|---|---|
| IDLE | DOWN | IN | STOPPED |
| INTAKE | DOWN | OUT | GRAB |
| SCORE | UP | OUT | SPIT |

HOLD does the same as IDLE, so copy it: press **Copy from…** in the row of HOLD and choose **IDLE**.

![The finished table](../pictures/substates.jpg)

**Unchanged** means that the subsystem keeps doing what it did in the state before.

{% hint style="info" %}
You can also select a state in **FSM Editor** and set its substates in the inspector.
{% endhint %}
