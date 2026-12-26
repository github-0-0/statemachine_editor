# What you will build

In this tutorial you build the state machine of a small robot. It picks up a game piece, holds it, and scores it when the driver presses a button.

## The robot

| Part | What it does |
|---|---|
| LIFT | Moves up and down |
| ARM | Swings in and out |
| ROLLERS | Pull a game piece in, or push it out |
| PIECE SENSOR | Sees if the robot has a piece |

## Its states

1. **DEFAULT:** everything is tucked in. The driver presses a button to start the intake.
2. **INTAKE:** the arm is out and the rollers pull. When the sensor sees a piece, the robot goes on.
3. **HOLD:** tucked in again, with the piece.
4. **SCORE:** the lift goes up and the rollers push the piece out. After half a second, the robot goes back to DEFAULT.

## Before you start

[Start the editor](../README.md#start-the-editor). You begin with an empty board:

![The empty editor](../pictures/start.jpg)

The tabs at the top are the places you will visit: **FSM Editor**, **Substates**, **Hardware**, **Subsystems**, **Saves & Export**, **3D Preview** and **Problems**.

{% hint style="success" %}
You cannot break anything. Press <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>Cmd</kbd>+<kbd>Z</kbd> on a Mac) to undo any step.
{% endhint %}
