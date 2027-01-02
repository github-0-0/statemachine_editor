# What you will build

In this tutorial you build a small version of **juan**, a real FRC robot. It picks up a crystal, holds it, and scores it on level 1 when the driver presses a button.

![juan reaches up to the high node](../pictures/juan.jpg)

## The robot

| Part | What it does |
|---|---|
| PIVOT | Tilts the long arm |
| EXTENSION | Slides the arm out and in |
| WRIST | Turns the end of the arm |
| INTAKE | Its rollers pull a crystal in, or push it out |

juan needs no sensor to see a crystal. When the rollers have one, they are held back, and their motor draws more current.

## Its states

1. **DEFAULT:** the arm is pulled in. The driver presses a button to start the intake.
2. **INTAKE:** the arm is down at the floor and the rollers pull. When they have a crystal, the robot goes on.
3. **STOW CRYSTAL:** pulled in again, with the crystal. The driver presses a button to go to level 1.
4. **L1:** the arm reaches out to level 1. The driver presses a button to score.
5. **SCORE:** the rollers push the crystal out. After half a second, the robot goes back to DEFAULT.

The real juan also has a swerve drive. It takes cones instead of crystals, from the floor and from a shelf, and places them at three heights. The guides show how to add more levels and a swerve drive.

## Before you start

[Start the editor](../README.md#start-the-editor). You begin with an empty board:

![The empty editor](../pictures/start.jpg)

The tabs at the top are the places you will visit: **FSM Editor**, **Substates**, **Hardware**, **Subsystems**, **Saves & Export**, **3D Preview** and **Problems**. You do not need **Paths** here. It is for a [swerve drive](../guides/paths.md).

{% hint style="success" %}
You cannot break anything. Press <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>Cmd</kbd>+<kbd>Z</kbd> on a Mac) to undo any step.
{% endhint %}
