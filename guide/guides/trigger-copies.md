# One trigger in several paths

Say that a robot picks up two kinds of game pieces: crystals and gemstones. INTAKE and GEMSTONE INTAKE both wait for the same trigger, PIECE DETECTED, and each goes on to its own state. With only one PIECE DETECTED node, any way in could take any way out. So give each path its own copy.

![Each path goes through its own copy of PIECE DETECTED](../pictures/trigger-copies.jpg)

1. Add the states `INTAKE`, `GEMSTONE INTAKE`, `STOW CRYSTAL` and `STOW GEMSTONE`.
2. Add a trigger **Current spike** called `PIECE DETECTED`.
3. Press **==>** next to PIECE DETECTED on the left. It is now on the board twice.
4. Drag the nodes so that each path has its own column.
5. Connect each path through its own copy: **INTAKE** → **PIECE DETECTED** → **STOW CRYSTAL**, and **GEMSTONE INTAKE** → **PIECE DETECTED** → **STOW GEMSTONE**.

You can also right-click a trigger on the board and choose **Add a copy**, or select it and press <kbd>Ctrl</kbd>+<kbd>D</kbd> (<kbd>Cmd</kbd>+<kbd>D</kbd> on a Mac) to copy it.

## What copies share

| Shared by all copies | Belongs to each copy |
|---|---|
| Name | Arrows |
| Settings, such as the threshold | NOT |

So a change of the threshold holds for both paths.

NOT belongs to each copy. For example, a button SCORE can be there twice. The first copy starts to score, and the second one, with NOT, goes back to DEFAULT when the driver lets go.

A state can be on the board only once.
