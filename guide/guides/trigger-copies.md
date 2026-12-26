# One trigger in several paths

Say the states L1, L2 and L3 all wait for the same SCORE button, and each goes on to its own state. With only one SCORE node, any way in could take any way out. So give each path its own copy.

![Each path goes through its own copy of SCORE](../pictures/trigger-copies.jpg)

1. Add the states `L1`, `L2`, `L3`, `SCORE L1`, `SCORE L2` and `SCORE L3`.
2. Add a trigger called `SCORE`.
3. Press **==>** next to SCORE on the left, twice. It is now on the board three times.
4. Drag the three SCORE L states to the right, one beside each copy.
5. Connect each path through its own copy: **L1** → **SCORE** → **SCORE L1**, and the same for L2 and L3.

You can also right-click a trigger on the board and choose **Add a copy**, or select it and press <kbd>Ctrl</kbd>+<kbd>D</kbd> (<kbd>Cmd</kbd>+<kbd>D</kbd> on a Mac) to copy it.

## What copies share

| Shared by all copies | Belongs to each copy |
|---|---|
| Name | Arrows |
| Settings, such as the button | NOT |

A state can be on the board only once.
