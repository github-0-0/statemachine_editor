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

## Tidy the last arrow

The arrow from SCORED back to IDLE runs behind the other triggers. Lead it around them with two waypoints:

1. Click the slanted part of the arrow to select it. Click it again in the same place to add a waypoint.
2. Drag the waypoint to the right of **SCORED**.
3. Click the empty board. Then click the long part on the right twice, for a second waypoint.
4. Drag that one up, to the right of the top of **IDLE**.

![The last arrow leads around the triggers](../pictures/loop.jpg)

You can also drag the nodes to other places. This changes only the drawing, not what the robot does.
