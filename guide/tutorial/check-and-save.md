# 5. Look, check and save

## Look at it

Open the **3D Preview** tab. Under **State**, choose **SCORE**, and the lift goes up. Try the other states too.

![The robot in the state SCORE](../pictures/preview.jpg)

These are simple shapes that stand in for your robot. You can [load your own model](../guides/robot-model.md) instead.

The rollers say "position unknown". That is fine: a duty cycle makes them turn, but does not say where they stop.

## Check it

Go back to **FSM Editor**. If something does not fit, a red **⚠ problems** button is at the top of the board. Press it, then press a problem to [go to the field where you can fix it](../guides/problems.md).

No red button? Then the editor found no problems.

## Save it

Type `My First Robot` in the field at the top and press <kbd>Enter</kbd>. The **Unsaved** mark goes away.

![The project is saved](../pictures/saved.jpg)

From now on, <kbd>Ctrl</kbd>+<kbd>S</kbd> (<kbd>Cmd</kbd>+<kbd>S</kbd> on a Mac) saves from any tab.

{% hint style="warning" %}
The project is saved in this browser only. To keep a backup or use another computer, [export a file](../guides/saving.md#back-up-or-share-a-project).
{% endhint %}

## What next?

- Score on different levels: [One trigger in several paths](../guides/trigger-copies.md).
- Let the driver choose, and use the same graph in auto: [Driver and auto choices](../guides/decisions-and-requests.md).
