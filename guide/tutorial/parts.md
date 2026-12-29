# 1. Add the robot's parts

First tell the editor what the robot is made of: its motors and sensors, and then the subsystems that use them.

## Add the motors

1. Open the **Hardware** tab.
2. Under **Motors**, type `LIFT` and press <kbd>Enter</kbd>.
3. Type `ARM` and press <kbd>Enter</kbd>, then do the same with `ROLLERS`.

Each motor gets a card with its name, CAN ID, bus and settings.
The yellow **!** says that its gains are still 0. This tutorial does not need them.

{% hint style="info" %}
Each motor gets the next free CAN ID. On a real robot, set **CAN ID** to the ID of your motor.
{% endhint %}

## Add the sensor

Under **Sensors**, choose `DIO_DIGITAL_INPUT`, type `PIECE SENSOR` and press <kbd>Enter</kbd>.

Your parts should now look like this:

![Three motors and one sensor](../pictures/hardware.jpg)

## Add the lift

1. Open the **Subsystems** tab.
2. Type `LIFT` and press <kbd>Enter</kbd>. Its **Leader** is the motor `LIFT` already, because it has the same name.
3. Set **Unit basis** to `m`, so that you can give heights in meters.
4. Under **LIFT substates**, press **+ Add substate**. Name it `DOWN`.
5. Set its template to **Position voltage trapezoidal**. Leave the setpoint at `0`.
6. Add another substate called `UP`, with the same template and the setpoint `1.2`.

![The lift with its two substates](../pictures/subsystem.jpg)

A substate is one thing that a subsystem can do. The small 3D view shows it while you type.

## Add the arm and the rollers

Do the same for the other two:

| Subsystem | Unit basis | Substate | Template | Setpoint |
|---|---|---|---|---|
| ARM | `deg` | IN | Position voltage trapezoidal | 80 |
| | | OUT | Position voltage trapezoidal | 0 |
| ROLLERS | `rot` | STOPPED | Neutral | |
| | | GRAB | Duty cycle | 0.6 |
| | | SPIT | Duty cycle | -0.6 |

To see the parts together, choose a substate for the others under **Other subsystems**. This only changes the 3D view, not your project.
