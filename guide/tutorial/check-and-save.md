# 5. Look, check and save

## Look at it

Open the **3D Preview** tab. Under **State**, choose **L1**, and the extension goes up. Try the other states too.

![The robot in the state L1](../pictures/preview.jpg)

These are simple shapes that stand in for your robot, side by side. You can [load your own model](../guides/robot-model.md) instead, as it was done for juan.

In **SCORE**, the preview shows the other parts at rest, because they are **Unchanged** there. On the robot, they stay where they were in L1.

## Check it

The **Problems** tab shows a ✓ if everything is fine. If it shows a red or orange number, open it and press a line to [go to the place where you can fix it](../guides/problems.md).

The dark yellow warnings below are about settings of the motors that are still 0, such as `kP`. You can leave them for this tutorial. Before a real robot runs, enter them on the **Hardware** tab.

## Save it

Type `juan` in the field at the top and press <kbd>Enter</kbd>. The **Unsaved** mark goes away.

![The project is saved](../pictures/saved.jpg)

From now on, <kbd>Ctrl</kbd>+<kbd>S</kbd> (<kbd>Cmd</kbd>+<kbd>S</kbd> on a Mac) saves from any tab.

{% hint style="warning" %}
The project is saved in this browser only. To keep a backup or use another computer, [export a file](../guides/saving.md#back-up-or-share-a-project).
{% endhint %}

## What next?

juan grew from here. Each step has its own guide:

- Pick up a second kind of game piece: [One trigger in several paths](../guides/trigger-copies.md).
- Score on more levels: [Decisions](../guides/decisions.md).
- Separate the driver's buttons from the movements, and add auto routines: [Several state machines](../guides/state-machines.md).
- Let it drive: [Add a swerve drive](../guides/swerve-drive.md).
- Write the robot code: [Export Java](../guides/java-export.md).
