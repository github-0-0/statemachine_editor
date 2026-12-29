# Fix problems

The **Problems** tab at the top lists what is wrong or missing. The number beside its name says how many there are:

- **Red:** at least two things do not fit together.
- **Orange:** something is not there yet.
- **Dark yellow:** a motor setting is 0, which may be what you want. The number does not count these.
- **✓:** nothing is wrong or missing. There can still be warnings.

![Two subsystems have the same CAN ID](../pictures/problems.jpg)

1. Open the **Problems** tab.
2. Press a line. The editor goes to the place where you can fix it.

States and triggers in the list also have a **!** on the board and in the list on the left, and motors have it on their card. Point at it to read why.

## Problems

| Problem | How to fix it |
|---|---|
| Two devices have the same CAN ID or DIO port | Give one of them another number |
| A follower is on another CAN bus than its leader | Set the same bus for both |
| A motor is used several times | Choose another motor for all but one |
| A subsystem uses a deleted motor | Choose another motor |
| A state uses a deleted subsystem or substate | Choose another substate, or remove the assignment |
| A trigger uses something deleted | Choose something else in its settings |
| Several state machines use something at once | Let only one of them use it |
| A simulation has a minimum above its maximum | Swap the two |
| A simulated subsystem has a negative gear ratio | Enter a positive one on the card of its leader, and change **Positive direction** instead |
| A state machine contains itself | Choose "Unchanged" for one of them in a state |
| A trigger uses a sensor of the wrong type | Choose a sensor that fits |

## To finish

| Missing | How to finish it |
|---|---|
| A subsystem or follower has no motor | Choose one in the Subsystems tab |
| A simulation has no mass, radius or other constant | Enter it on the simulation card in the Subsystems tab, or choose **No simulation** |
| A trigger has no sensor, subsystem or state machine | Choose one in its settings |
| A trigger uses a button that does not exist | Choose one from the list |
| A state or trigger leads nowhere | Click it, then click the node it leads to |
| A trigger or state has no way in | Lead an arrow to it, or delete it |
| A state cannot be reached from DEFAULT | Add the missing arrows |
| A NOT block is not on a trigger | Drag it onto one, or delete it |

## Warnings

| Warning | What to do |
|---|---|
| The `kP` of a motor is 0 | Enter it on its card, or leave it if the motor needs no position or velocity control |
| A trapezoidal max velocity, acceleration or jerk is 0, but a substate uses it | Enter it on the card of the motor. A jerk of 0 means no limit, and so does a velocity of 0 for the exponential kinds |
| The robot stands still in a **Follow path** substate that a state uses | Nothing yet: it goes away when PathPlannerLib is out for WPILib 2027 beta |

A motor that only follows has no warnings, because it has the settings of its leader. On juan, that is PIVOT 2 and PIVOT 3, which follow PIVOT 1. Warnings do not stop the Java export.

{% hint style="warning" %}
The editor cannot know whether a number, a button or a time is the one that you want.
{% endhint %}

## Messages at the bottom

A red message, such as for a name that is already taken, stays until you close it with × or <kbd>Escape</kbd>, or until the next try works.
