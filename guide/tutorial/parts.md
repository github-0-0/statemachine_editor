# 1. Add the robot's parts

First tell the editor what the robot is made of. Open the **Hardware & Subsystems** tab.

## Add the lift

1. Under **Subsystems**, type `LIFT` and press <kbd>Enter</kbd>.
2. Set **Unit basis** to `m`, so that you can give heights in meters.
3. Under **LIFT substates**, press **+ Add substate**. Name it `DOWN`.
4. Set its template to **Position (Motion Magic)**. Leave the setpoint at `0`.
5. Add another substate called `UP`, with the same template and the setpoint `1.2`.

![The lift with its two substates](../pictures/subsystem.jpg)

A substate is one thing that a subsystem can do. The small 3D view shows it while you type.

## Add the arm and the rollers

Do the same for the other two:

| Subsystem | Unit basis | Substate | Template | Setpoint |
|---|---|---|---|---|
| ARM | `deg` | IN | Position (Motion Magic) | 80 |
| | | OUT | Position (Motion Magic) | 0 |
| ROLLERS | `rot` | STOPPED | Neutral | |
| | | GRAB | Duty cycle | 0.6 |
| | | SPIT | Duty cycle | -0.6 |

{% hint style="info" %}
Each subsystem gets the next free CAN ID. On a real robot, set **Leader CAN ID** to the ID of your motor.
{% endhint %}

## Add the sensor

Under **Sensors**, choose `DIO_DIGITAL_INPUT`, type `PIECE SENSOR` and press <kbd>Enter</kbd>.

Your list should now look like this:

![Three subsystems and one sensor](../pictures/hardware-list.jpg)
