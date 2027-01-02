# Edit PathPlanner paths

The **Paths** tab shows the field from above. You can draw the paths of [PathPlanner](https://pathplanner.dev) there, and set the points that the robot drives to. The files stay those of PathPlanner, so you can use both programs.

![A path on the field](../pictures/paths.jpg)

{% hint style="warning" %}
The robot cannot follow paths yet, because PathPlannerLib is not out for WPILib 2027 beta. You can already draw paths, but the robot stands still in a state with a path, and does not leave it by itself. Points work.
{% endhint %}

## Open your paths

In Chrome or Edge, open the folder of your [robot project](robot-project.md) in **Saves & Export**. The paths in `src/main/deploy/pathplanner/paths` are then listed on the left. You can add new ones there too.

## Change a path

- Drag a waypoint to move it. Drag the blue dots next to the chosen waypoint to bend the path.
- Drag the black dot at the front of a robot to turn it. Green is the start, red the end, and a dashed robot is a heading on the way.
- Double-click the field to add a waypoint at the end. **+ Insert after** adds one in the middle.
- Enter exact values on the right.
- **×** next to a waypoint deletes it. A path keeps at least two.

The size of the robot is that from the settings of PathPlanner. Waypoints that are linked in PathPlanner move in all paths that use them.

Undo works as everywhere. Changes are written into the files when you save with <kbd>Ctrl</kbd>+<kbd>S</kbd>.

{% hint style="info" %}
PathPlanner does not notice new files while it is open. Save here, then open the project in PathPlanner again, or it can write its older version over yours. If PathPlanner saved a path while you changed it here, the editor asks before it replaces that.
{% endhint %}

## Delete a path or a point

Press **×** next to it in the list on the left. A path takes its substates along, except those that a state still uses. **Problems** then names them, so you can choose something else there.

The file of a path is deleted when you save. Undo brings the path back, also after saving. A path that the editor cannot read has no **×**, so delete its file in the folder.

## Follow a path

Each path gets a substate of your [swerve drive](swerve-drive.md) by itself, such as `PATH A1S1` for juan's path A1S1. You can choose it for a state right away. This happens when you open the robot project, when you add a path here, and when PathPlanner has saved a new one.

You can rename these substates. If you delete one, it does not come back by itself. **+ Substate of DRIVETRAIN** adds it again.

On the **Subsystems** tab, a **Follow path** substate offers all paths of the robot project. If its path is missing there, for example because you renamed it in PathPlanner, **Problems** says so.

## Go to a point

Enter a name and press **+ Add point**. This adds a **Go to point** substate, such as `POINT L1`. Drag the robot to where it should go, and turn it by its front. This also works without a robot project, and in every browser.

## Default points

Choose the year of the field below the drawing: 2023, 2024, 2025 or 2026. **Default points** on the left then offers the useful places of that game, such as `POINT HUB` and `POINT OUTPOST` in 2026 or `POINT REEF A` in 2025. **+ Add all** adds all of them, and **+ Add** only the chosen one. One undo takes them back.

They are for the blue alliance. The front bumper of the robot touches the place, or the robot stands on it, such as on the charge station. The size of the robot comes from the settings of PathPlanner, or is 0.9 m by 0.9 m without a robot project. Your robot may need more distance or its other side there, so check each point, and move it as you like. Choosing another year later keeps the points that you have.

{% hint style="warning" %}
The exported Java code has the size of the 2026 field. On a field of another year, a real robot misses these points.
{% endhint %}

## What stays in PathPlanner

Speed limits, event markers, constraint zones, point towards zones and autos are changed in PathPlanner, and so are the names and links of waypoints and paths. The editor keeps all of them. It shows event markers as orange dots. The [3D preview](robot-model.md#see-it-on-the-field) plays a path and says about how long it takes.

## Use your own field

The tab starts with the field of the 2026 season. **Field** below the drawing has those of 2023 to 2025 too. To use another one, such as the field in your shop, press **+ Add field** below the drawing and choose a picture of it, seen from above. The blue alliance has to be on the left.

- **Field length** is the length from left to right. The width follows from the picture.
- **Room around it** is how much the picture shows beyond the edge of the field, on each side. X and Y start at the bottom left corner of the field, not of the picture.
- A picture that is named like the custom fields of PathPlanner, such as `Shop_200.png` with 200 pixels per meter, gets its size from its name.

The 3D preview shows your picture on the floor, and the drawings of 2023 to 2025 too. Your fields stay in this browser. They are not part of the project, and choosing another one does not move your paths and points.

## Light or dark background

The field is dark in dark mode. **Background** below the drawing makes it always light or always dark. A picture of your own shows it only where the picture is transparent. If its lines are black, choose the light background.

## The drawings of the fields

Those of 2023 to 2026 come from PathPlanner, Copyright (c) 2022 Michael Jansen, under the [MIT license](https://github.com/mjansen4857/pathplanner/blob/main/LICENSE).

The 3D field in the 3D preview comes from AdvantageScope, Copyright (c) 2021-2026 Littleton Robotics, under the [BSD license](https://github.com/Mechanical-Advantage/AdvantageScopeAssets/blob/main/LICENSE). It is simplified for the browser.
