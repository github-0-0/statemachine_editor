# Decisions

Some paths should be taken only on purpose. From READY the robot could score on L3 or on L4, and no sensor can tell which one is wanted. A **decision** marks such a path.

A decision is on or off. The state machine turns it on when the chosen target lies behind it, and off again when another target is chosen. This is `Decision` in the robot library.

## Example: two levels

### Add the decisions

1. In **Hardware & Subsystems**, find **Decisions**.
2. Type `WANT L3` and press <kbd>Enter</kbd>.
3. Type `WANT L4` and press <kbd>Enter</kbd>.

![The decisions WANT L3 and WANT L4](../pictures/decision.jpg)

### Use them in the graph

1. In **FSM Editor**, add the states `READY`, `SCORE L3` and `SCORE L4`.
2. Add two triggers with the preset **Decision**: `GO L3` and `GO L4`. Select each one, and choose its decision.
3. Connect **READY** → **GO L3** → **SCORE L3**.
4. Connect **READY** → **GO L4** → **SCORE L4**.

When SCORE L4 is the target, WANT L4 is on and WANT L3 is off, so the robot goes from READY to SCORE L4.

## Who chooses the target

Robot code does, with `setTarget`: from a button in teleop, or from the routine in auto. Both use the same graph.

To pick a level first and confirm it later, let robot code remember the level, and call `setTarget` when confirm is pressed.

{% hint style="info" %}
The editor does not store which button does what. That is set in robot code.
{% endhint %}
