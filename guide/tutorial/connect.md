# 3. Connect them

Arrows say what comes after what. Every arrow starts at the green dot under a node.

## Draw the whole path at once

1. Click the green dot under **IDLE**.
2. Click the next nodes one by one: **INTAKE BTN**, **INTAKE**, **HAS PIECE**, **HOLD**, **SCORE BTN**, **SCORE**, **SCORED**, and **IDLE** again.
3. Press <kbd>Escape</kbd> to stop.

![The connected graph](../pictures/connected.jpg)

Read it from the top: in IDLE, the robot waits for INTAKE BTN. When the driver presses it, the robot goes to INTAKE, and so on.

{% hint style="info" %}
There must be a trigger between two states. The editor does not connect a state straight to another state.
{% endhint %}

## Tidy up

The nodes and arrows are all over the place. Press **Organize** at the bottom right, or the <kbd>O</kbd> key.

![The organized graph](../pictures/loop.jpg)

Now the path goes straight down from IDLE, and the arrow from SCORED leads around it back to IDLE. If you liked it better before, press **Undo**.

You can also drag the nodes to other places. To lead an arrow another way, click it to select it, click it again to add a waypoint, and drag the waypoint. This changes only the drawing, not what the robot does.
