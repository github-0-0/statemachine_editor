# Driver and auto choices

The same state machine can work in teleop and in auto. The graph says what it waits for. Robot code gives the answer, from a button in teleop or from the routine in auto.

- A **decision** is a choice that stays until it is changed, such as TARGET LEVEL with the options L3 and L4.
- A **request** is a one-time "go", such as CONFIRM SCORE.

## Example: choose a level, then confirm

### Add the inputs

1. In **Hardware & Subsystems**, find **Driver & Auto Inputs**.
2. Choose **Request**, type `CONFIRM SCORE` and press <kbd>Enter</kbd>.
3. Choose **Decision**, type `TARGET LEVEL` and press <kbd>Enter</kbd>.
4. Press **+ Add option** twice, and name the options `L3` and `L4`.

![The decision TARGET LEVEL with its options](../pictures/decision.jpg)

If the robot should begin with one of them chosen, set it as **Starting option**.

### Use them in the graph

1. In **FSM Editor**, add the states `READY`, `SCORE L3` and `SCORE L4`.
2. Add two triggers with the preset **Decision is**: `WANT L3` and `WANT L4`. Select each one, and choose TARGET LEVEL and its option.
3. Add a trigger with the preset **Requested**: `CONFIRM`. Select it and choose CONFIRM SCORE. Press `==>` in its row for a [second copy](trigger-copies.md).
4. Connect **READY** → **WANT L3** → **CONFIRM** → **SCORE L3**.
5. Connect **READY** → **WANT L4** → the other **CONFIRM** → **SCORE L4**.

In READY, the driver picks a level and presses confirm. In auto, the routine does the same two things.

## Early presses

- A press before the robot is in READY is ignored.
- Changing the decision clears an earlier press.
- **Remember early press** matters if a path also waits for something else, such as a sensor. When it is on, the press is kept until that is true too.

{% hint style="info" %}
The editor does not store which button does what. That is set in robot code.
{% endhint %}
