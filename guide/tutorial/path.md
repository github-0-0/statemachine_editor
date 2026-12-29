# 2. Build the path

Go to the **FSM Editor** tab. You build the whole path on the board, from the first state to the last.

## Where the robot starts

The state **DEFAULT** is already on the board. The robot starts in it. In this tutorial, the arm is pulled in there.

## Say what comes next

1. Click **DEFAULT**. It pulses, because an arrow now waits there. Click an empty place below it, and a menu opens.
2. Choose **Controller button**: the robot waits for the driver.
3. Name it `INTAKE BTN` and press <kbd>Enter</kbd>.

![The menu offers what can come next](../pictures/menu.jpg)

A new arrow now waits at INTAKE BTN. Click an empty place below it, type `INTAKE` and press <kbd>Enter</kbd>. Go on like this. If there is no more room below, go on at the top, further to the right:

| Next | Choose | Name |
|---|---|---|
| Trigger | Current spike | `PIECE DETECTED` |
| State | | `STOW CRYSTAL` |
| Trigger | Controller button | `L1 BTN` |
| State | | `L1` |
| Trigger | Controller button | `SCORE BTN` |
| State | | `SCORE` |
| Trigger | Timer elapsed | `SCORED` |

Now click **DEFAULT**, because the robot starts again from there.

![Five states and five triggers in a loop](../pictures/connected.jpg)

Read it from the top: in DEFAULT, the robot waits for INTAKE BTN. When the driver presses it, the robot goes to INTAKE, and so on.

{% hint style="info" %}
If you connect a state to another state, the editor asks what the robot waits for. It always waits until the first state [is finished](../guides/state-machines.md#when-a-state-is-finished). Choose what else it waits for, or the first entry for nothing else.
{% endhint %}

{% hint style="info" %}
To connect two nodes that are already on the board, click one and then the other. If you clicked a node by mistake, press <kbd>Escape</kbd>.
{% endhint %}

{% hint style="info" %}
The same menu opens with a right-click on a node and **Add what comes next…**, or with the <kbd>N</kbd> key.
{% endhint %}

## Tidy up

Press **Organize** at the bottom right, or the <kbd>O</kbd> key.

![The organized graph](../pictures/loop.jpg)

Now the path goes straight down from DEFAULT, and the arrow from SCORED leads around it back to DEFAULT. If you liked it better before, press **Undo**.

You can also drag the nodes to other places. To lead an arrow another way, click it to select it, click it again to add a waypoint, and drag the waypoint. This changes only the drawing, not what the robot does.
