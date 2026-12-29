# 4. Say what each state does

The robot knows when to change states. Now say what its parts do in each one. Open the **Substates** tab.

Each row is a state and each column is a subsystem. Fill in these four rows:

| State | PIVOT | EXTENSION | WRIST | INTAKE |
|---|---|---|---|---|
| DEFAULT | START | START | START | IDLE |
| INTAKE | INTAKE | INTAKE | INTAKE | GRAB |
| L1 | CRYSTAL | L1 | CRYSTAL | IDLE |
| SCORE | Unchanged | Unchanged | Unchanged | EJECT |

**Unchanged** means that the subsystem keeps doing what it did in the state before. So in SCORE, the arm stays where it was in L1.

STOW CRYSTAL does the same as DEFAULT, so copy it: press **Copy from…** in the row of STOW CRYSTAL and choose **DEFAULT**.

![The finished table](../pictures/substates.jpg)

The 3D preview on the right shows the state whose row you used last.

If a substate is missing, press **+** next to the subsystem's name, which goes to the **Subsystems** tab to add it. A new state can be added in the last row.

{% hint style="info" %}
You can also select a state in **FSM Editor** and set its substates in the inspector.
{% endhint %}

## Do not wait for the rollers

The robot leaves a state only when it [is finished](../guides/state-machines.md#when-a-state-is-finished): when all its subsystems are where they should be. In INTAKE, that is a problem. A crystal holds the rollers back, so they never reach their speed, and the robot would stay there.

1. In **FSM Editor**, click the state **INTAKE**.
2. In the inspector, under **Must be finished**, uncheck **INTAKE**. This is the subsystem with the rollers.
3. Click the state **SCORE** and do the same there.

![In the state INTAKE, the robot does not wait for the rollers](../pictures/must-be-finished.jpg)

The robot still waits until the pivot, extension and wrist are there.
