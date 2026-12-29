# Words used here

| Word | Meaning |
|---|---|
| State machine | A set of states and the paths between them. One can [tell another](../guides/state-machines.md) where to go |
| State | What the robot does now. It is always in one state |
| Trigger | What has to happen before the robot goes to the next state |
| Subsystem | A part of the robot with one or more motors, such as juan's PIVOT |
| Substate | One thing a subsystem can do, such as INTAKE or START. A state chooses one for each subsystem |
| Setpoint | The position, speed or power that a substate asks for |
| Leader, follower | Two motors that do the same. The follower copies the leader. juan's PIVOT has one leader and two followers |
| Decision | Marks a path that is taken only on purpose. A trigger that is on when the way to the target leads through it |
| DEFAULT | The state in which a state machine starts, and to which it goes when nothing else is chosen. Every machine has it |
| NOT | Turns a trigger around: it waits until something is not true |
| Waypoint | A point that an arrow passes through |
| Copy | The same trigger in another place on the board |
