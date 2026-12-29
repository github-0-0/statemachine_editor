# 1. Add the robot's parts

First tell the editor what juan is made of: its motors, and then the subsystems that use them.

## Add the motors

1. Open the **Hardware** tab.
2. Under **Motors**, type `PIVOT` and press <kbd>Enter</kbd>.
3. Do the same with `EXTENSION`, `WRIST` and `ROLLER`.

![Four motors](../pictures/hardware.jpg)

Each motor gets a card with its name, CAN ID, bus and settings.
The yellow **!** says that its `kP` is still 0. This tutorial does not need it, but a [real robot does](../guides/problems.md#warnings).

{% hint style="info" %}
Each motor gets the next free CAN ID. On a real robot, set **CAN ID** to the ID of your motor. On juan, they start at 20.
{% endhint %}

## Add the pivot

1. Open the **Subsystems** tab.
2. Type `PIVOT` and press <kbd>Enter</kbd>. Its **Leader** is the motor `PIVOT` already, because it has the same name.
3. Set **Unit basis** to `deg`, so that you can give angles in degrees.
4. Set **Position tolerance** to `3`. The pivot has arrived when it is within 3 degrees of its target.
5. Under **PIVOT substates**, press **+ Add substate**. Name it `START`.
6. Set its template to **Position voltage trapezoidal**, and the setpoint to `-45`.
7. Add two more with the same template: `INTAKE` with the setpoint `-85`, and `CRYSTAL` with `-60`.

![The pivot with its substates](../pictures/subsystem.jpg)

A substate is one thing that a subsystem can do. The small 3D view shows it while you type.

{% hint style="info" %}
On juan, the arm points straight up at 0 degrees, and a negative angle tilts it to the front. The simple shapes in the 3D view do not know that. They point to the side at 0 degrees.
{% endhint %}

## Add the other three

Do the same for these:

| Subsystem | Unit basis | Tolerance | Substate | Template | Setpoint |
|---|---|---|---|---|---|
| EXTENSION | `in` | Position: 0.25 | START | Position voltage trapezoidal | 0 |
| | | | INTAKE | Position voltage trapezoidal | 5 |
| | | | L1 | Position voltage trapezoidal | 20 |
| WRIST | `deg` | Position: 3 | START | Position voltage trapezoidal | 180 |
| | | | INTAKE | Position voltage trapezoidal | 30 |
| | | | CRYSTAL | Position voltage trapezoidal | 30 |
| INTAKE | `rot` | Velocity: 1 | IDLE | Velocity current | 0 |
| | | | GRAB | Velocity current | 10 |
| | | | EJECT | Velocity current | -10 |

No motor is called INTAKE, so choose `ROLLER` as its **Leader** yourself.

To see the parts together, choose a substate for the others under **Other subsystems**. This only changes the 3D view, not your project.

{% hint style="info" %}
The real juan has three motors on the pivot and three on the extension. **+ Add follower** adds the [second and third one](../reference/hardware.md#subsystems).
{% endhint %}
