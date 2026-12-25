# Fix problems

The button at the top right shows what is wrong or missing, on every tab. When it is not there, everything the editor can check is fine.

- **Red, "⚠ 1 problem":** two things do not fit together.
- **Orange, "2 to finish":** something is not there yet.
- **"⚠ 3 to fix":** both.

![Two subsystems have the same CAN ID](../pictures/problems.jpg)

1. Press the button to see the list.
2. Press a line. The editor goes to the place where you can fix it.

States and triggers in the list also have a **!** on the board and in the list on the left. Point at it to read why.

## Problems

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

## To finish

| Missing | How to finish it |
|---|---|
| A trigger has no sensor, subsystem or state machine | Choose one in its settings |
| A trigger uses a button that does not exist | Choose one from the list |
| A state or trigger leads nowhere | Drag an arrow from its green dot |
| A trigger or state has no way in | Lead an arrow to it, or delete it |
| A state cannot be reached from the start | Add the missing arrows |
| A machine has no default state | Select the state it starts in and press **Start here** |
| A NOT block is not on a trigger | Drag it onto one, or delete it |

{% hint style="warning" %}
The editor cannot know whether a number, a button or a time is the one that you want.
{% endhint %}

## Messages at the bottom

A red message, such as for a name that is already taken, stays until you close it with × or <kbd>Escape</kbd>, or until the next try works.
