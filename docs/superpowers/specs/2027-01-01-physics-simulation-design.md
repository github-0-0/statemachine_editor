# Physics based field simulation: design

Asked for on 2026-12-31 (the user's date): "Make the simulation as realistic as possible [...] do what MoSim does: add colliders for everything and make it physics based. For example, the intake should work based on colliders and friction. Add human stations, a score counter, etc. Make it modular so that other years' games can be added easily." The example robot juan may be reprogrammed, and only scores cones.

The user is away while this is built, so open choices are marked **choice** and can be changed later.

## Goals

- Every part of the robot model has colliders, and the arm pushes, is pushed, and weighs something.
- Rollers pull pieces in by friction only. Nothing snaps to a holding point.
- Cones are hollow, so that they stand on the nodes because of their shape.
- Human players put pieces on the shelves and into the chutes. A referee counts the score from where pieces really are.
- Everything about 2023 is in one folder. The world, the worker, the view and the tab know only the interface `Game`.
- juan picks up cones from the floor and the shelf and scores them, with its own code.

Not goals: another year's game now, opponents, fouls, ranking points, soft parts other than rollers.

## Approaches

1. **Kinematic robot parts** that are placed each step. Simple, but the field would not stop an arm, and a piece would not load a motor.
2. **Everything in Rapier, also the rollers.** A rigid roller against a rigid cone has no defined grip, and gearing makes the motor constraints stiff.
3. **Parts as Rapier bodies with joints, rollers as own soft contacts** (chosen). A DC motor behind gears is exactly a velocity motor with damping, which Rapier solves implicitly. A roller is a row of soft wheels: a spring pushes and friction pulls, as `drive.ts` already does for the wheels on the floor.

## The parts

- `src/games/game.ts`: what a game is. Solids (box, cylinder, ball, hull, cone wall), pieces, fixed solids, moving field parts, human stations, match times, and a referee.
- `src/games/2023/`: field sizes, cones and cubes, grids, substations, charge stations, scoring. `src/games/registry.ts` lists the games.
- `src/simulation/solids.ts`: solids to Rapier colliders. `src/preview/solid-mesh.ts`: the same solids to Three.js.
- `src/simulation/robot-bodies.ts`: the frame and one body for each moving part, with joints, limits and motors. Masses come from the simulation cards.
- `src/simulation/rollers.ts`: the soft wheels of the intake.
- `src/simulation/match.ts`: the clock of a match.
- `src/preview/colliders.ts`: one convex hull for each CAD part that is larger than 4 cm.
- `src/core/intake.ts`: the intake is a list of rollers on a part, chosen by clicks on the 3D robot.

## Choices

- Rollers replace the box and holding point of the intake. Old projects open, and their old settings are ignored.
- Without chosen rollers, the robot gets two upright rollers in front of its bumpers, so that any project can pick something up.
- Linkages are not driven by Rapier. Their parts have colliders that follow the 3D view.
- Parts of the robot do not collide with each other.
- A piece that is half visible to the intake's sensor trips it: the sensor is a beam along the middle of the rollers.
- Practice has no clock and counts teleop points. A match has 15 s, a 3 s pause and 135 s.
- Human players give a piece when asked by a button or key, or by themselves as soon as a shelf is empty.
