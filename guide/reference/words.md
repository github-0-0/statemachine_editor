# Words used here

| Word | Meaning |
|---|---|
| State | What the robot does now. It is always in one state |
| Trigger | What has to happen before the robot goes to the next state |
| Subsystem | A part of the robot with one or more motors, such as an arm |
| Substate | One thing a subsystem can do, such as UP. A state chooses one for each subsystem |
| Setpoint | The position, speed or power that a substate asks for |
| Leader, follower | Two motors that do the same. The follower copies the leader |
| Decision | A choice that robot code makes and that stays until it changes |
| Request | A one-time "go" from robot code |
| NOT | Turns a trigger around: it waits until something is not true |
| Waypoint | A point that an arrow passes through |
| Copy | The same trigger in another place on the board |
