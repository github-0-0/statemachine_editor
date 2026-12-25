# Fix problems

When something does not fit, a red **⚠ problems** button appears at the top of the board.

![Two subsystems have the same CAN ID](../pictures/problems.jpg)

1. Press the button to see the list.
2. Press a problem. The editor opens the field where you can fix it.

The **Hardware & Subsystems** tab shows the same list in a red bar.

## What it finds

| Problem | How to fix it |
|---|---|
| Two devices have the same CAN ID or DIO port | Give one of them another number |
| A follower is on another CAN bus than its leader | Set the same bus for both |
| A state uses a deleted subsystem or substate | Choose another substate, or remove the assignment |
| A trigger uses something deleted | Choose something else in its settings |
| Several state machines use something at once | Let only one of them use it |
| A machine has no path to a state | Add the missing arrows on its board |
| A state machine contains itself | Choose "Unchanged" for one of them in a state |
| A trigger uses a sensor of the wrong type | Choose a sensor that fits |

{% hint style="warning" %}
The list shows only what the editor can check. It does not find a state that nothing leads to, or a trigger that you have not set up yet.
{% endhint %}

## Messages at the bottom

A red message, such as for a name that is already taken, stays until you close it with × or <kbd>Escape</kbd>, or until the next try works.
