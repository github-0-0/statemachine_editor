# 2. Add states and triggers

Go to the **FSM Editor** tab.

## Add the states

Under **States** on the left, type each name and press <kbd>Enter</kbd>:

1. `IDLE`
2. `INTAKE`
3. `HOLD`
4. `SCORE`

You do not need to click the field again. Each state lands in a free place on the board.

## Add the triggers

Under **Triggers & Logic**, choose a preset, type the name and press <kbd>Enter</kbd>:

| Preset | Name |
|---|---|
| Controller button | `INTAKE BTN` |
| Beam break | `HAS PIECE` |
| Controller button | `SCORE BTN` |
| Timer elapsed | `SCORED` |

![Four states and four triggers](../pictures/nodes.jpg)

## Set the triggers

Click a trigger on the board or in the list on the left. Its settings appear in the inspector on the right.

| Trigger | Setting |
|---|---|
| INTAKE BTN | **Button:** `leftBumper` |
| HAS PIECE | **Sensor:** PIECE SENSOR |
| SCORE BTN | **Button:** `rightBumper` |
| SCORED | **Duration (s):** `0.5` |

![The settings of INTAKE BTN](../pictures/trigger-settings.jpg)
