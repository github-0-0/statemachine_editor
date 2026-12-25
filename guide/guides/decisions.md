# Decisions

Some paths should be taken only on purpose. From READY the robot could score on L3 or on L4, and no sensor can tell which one is wanted. A **decision** marks such a path.

A decision is a trigger that is on or off. The state machine turns it on when the way to its target leads through it, and off again when it does not. This is `SmDecision` in the robot library.

## Example: two levels

1. In **FSM Editor**, add the states `READY`, `SCORE L3` and `SCORE L4`.
2. Under **Preset Trigger**, choose **Decision**. Type `WANT L3` and press <kbd>Enter</kbd>, then do the same for `WANT L4`.
3. Connect **READY** → **WANT L3** → **SCORE L3**.
4. Connect **READY** → **WANT L4** → **SCORE L4**.

![READY leads to SCORE L3 through WANT L3, and to SCORE L4 through WANT L4](../pictures/decision.jpg)

When SCORE L4 is the target, WANT L4 is on and WANT L3 is off, so the robot goes from READY to SCORE L4.

To wait for a decision and a sensor, put two triggers in a row: **WANT L4** → **AT REEF** → **SCORE L4**.

## Who chooses the target

A [state machine on top](state-machines.md) does: one for teleop, which listens to the driver's buttons, and one for each auto routine. Robot code can also do it, with `setTarget`. The graph below stays the same.

To pick a level first and confirm it later, let the machine on top wait for both before it chooses SCORE L4.
