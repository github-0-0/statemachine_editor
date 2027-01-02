# Decisions

Some paths should be taken only on purpose. When juan holds a crystal, it can score it on level 1 or on level 2, and no sensor can tell which one is wanted. A **decision** marks such a path.

A decision is a trigger that is on or off. The state machine turns it on when the way to its target leads through it, and off again when it does not. This is `SmDecision` in the robot library.

## Example: two levels

1. In **FSM Editor**, add the states `STOW CRYSTAL`, `L1` and `L2`.
2. Press **+ Trigger** and choose **Decision**. Type `L1` and press <kbd>Enter</kbd>, then do the same for `L2`. A trigger can have the same name as a state.
3. Connect **STOW CRYSTAL** → the trigger **L1** → the state **L1**.
4. Connect **STOW CRYSTAL** → the trigger **L2** → the state **L2**.

![STOW CRYSTAL leads to the state L1 through the decision L1, and to L2 through the decision L2](../pictures/decision.jpg)

When the state L2 is the target, the decision L2 is on and L1 is off, so the robot goes from STOW CRYSTAL to L2.

To wait for a decision and a sensor, put two triggers in a row: the decision **L2** → **ALIGNED** → the state **L2**.

## All of juan

juan has a decision on almost every path: two ways to pick up a cone, three heights to place it, then PLACE or BACK. The machine only goes on by itself when it has a cone or has let go of one.

![The state machine MAIN of juan](../pictures/juan-main.jpg)

The machine takes the path with the fewest states. So each height has a state of its own for placing, such as PLACE HIGH. If there were only one state SCORE, any height could lead there, and the machine on top would have to choose a height first.

## Who chooses the target

A [state machine on top](state-machines.md) does: one for teleop, which listens to the driver's buttons, and one for each auto routine. Robot code can also do it, with `setTarget`. The graph below stays the same.

To pick a level first and confirm it later, let the machine on top wait for both before it chooses L2.
