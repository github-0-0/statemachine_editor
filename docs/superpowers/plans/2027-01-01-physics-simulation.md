# Physics based field simulation: plan

**Goal:** the field simulation moves everything by forces: arm, rollers, pieces, field. It counts the score, and another year's game is one more folder.

**Spec:** [the design](../specs/2027-01-01-physics-simulation-design.md)

**How it is done:** by one person in one session, as the user asked for no questions and is away. Each task ends with a run that shows that it works.

## Global constraints

- Code stays readable: small functions, comments in plain English, types instead of casts.
- `src/simulation` and `src/games` run in Node without a build, so that tests can step the world.
- CAD and project files of the example robot are private. Tests use a robot of boxes with the same measures.
- Projects made before this open without a change.

## Tasks

1. **Game interface and 2023** (`src/games/`). Interfaces in `game.ts`, all of 2023 in `2023/`, a list in `registry.ts`. Test: a tiny second game runs in the same world.
2. **Robot bodies** (`robot-bodies.ts`, `robot-masses.ts`). Arm, elevator and wrist as jointed bodies with motors as implicit velocity motors, with the inertia of the rotors. Test: an arm holds its place, falls without voltage, and stops at the floor.
3. **Rollers** (`rollers.ts`). Test: a gripper from above picks a standing cone up and holds it, loses it without torque, and lets it go over a pole, where it stays and scores.
4. **Match, referee, human players** (`match.ts`, `2023/referee.ts`, stations). Test: points of each row and period, links, docked and engaged, shelf and chute.
5. **Worker and session**. Messages for the game, human players, match and the places of parts.
6. **3D view** (`live-world.ts`, `solid-mesh.ts`, `colliders.ts`). Draws any game from its solids, and makes colliders and rollers from the robot model.
7. **Simulation tab**. Score counter, clock, human players, rollers chosen by a click, and arm positions without robot code.
8. **juan**. Positions, speeds and states for cones. Test: its real code picks up and scores in the simulator.
9. **Guide, architecture, full test run, pull requests.**

## What is most likely to go wrong

- A robot without a 3D model, or with a linkage: it has to run with its bumpers and default rollers.
- A project from before, whose intake is a box: it has to open.
- A roller that is squeezed deeply: its force has to stay finite, and the cone must not pass through it.
- Robot code that stops for a while: the world has to go on without a jump.
- The red alliance: its grid and stations are mirrored.
