# Use your own 3D robot

The 3D preview starts with simple shapes. You can show your own robot instead.

## What you need

- **One `.glb` file** with the whole robot. Many 3D tools, such as Blender, can export it.
- **A `robot-model.json`** that says which parts move, and how.

This file moves an elevator and an arm:

```json
{
  "format": "monophonic-robot-model",
  "version": 1,
  "joints": [
    { "name": "elevator", "node": "Elevator_Carriage", "motion": "linear", "axis": [0, 1, 0], "limits": [0, 1.2] },
    { "name": "arm", "node": "Arm", "motion": "rotational", "axis": [0, 0, 1], "pivot": [0, 0.8, 0], "limits": [-90, 90] }
  ]
}
```

| Key | Meaning |
|---|---|
| `name` | Your name for the joint |
| `node` | The name of the part in the `.glb`, with the same capitals |
| `motion` | `linear` slides, `rotational` turns |
| `axis` | The direction it slides in, or turns around |
| `pivot` | A point on the axis, in meters. Only for `rotational` |
| `limits` | The lowest and highest position, in meters or degrees. You can leave it out |

## Load it

1. In **3D Preview**, press **Load .glb + .json** and choose both files together.
2. Under **How each joint moves**, choose a joint for each subsystem.

## If it looks wrong

- **It lies on its side:** export it with Y up.
- **A part turns around the wrong point:** the pivot must be in meters, measured in the exported file.
- **The file is refused:** everything must be inside the `.glb`, without Draco, Meshopt or KTX2 compression.

{% hint style="info" %}
The model stays in this browser. It is not part of the project file.
{% endhint %}
