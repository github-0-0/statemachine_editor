# Several state machines

A project can hold several state machines, each with its own board. A machine on top tells the one below which state to go to. For example:

- **ROBOT** moves the arm, lift and claw safely from state to state.
- **TELEOP** and one machine for each auto routine are on top. They tell ROBOT where to go. Only one of them runs at a time, so they can share it.

A new project has one state machine, called MAIN.

## Add a machine on top

1. At the top left of **FSM Editor**, press **+** next to the machine's name. A new, empty board opens. Type a name for it in the inspector.
2. Add its states, such as `DRIVE` and `PLACE`.
3. Select `PLACE`. In the inspector, choose what the machine below should do, such as **ROBOT** → **SCORE**.

![The state PLACE of TELEOP chooses the state SCORE of ROBOT](../pictures/state-machines.jpg)

ROBOT does not jump to SCORE. It goes there along its own arrows, by the path with the fewest states.

## Settings of a machine

Press **⚙** next to the machine's name, or click the empty board. The inspector then shows the machine's name and **Delete**.

## Go from one machine to another

- The dropdown at the top left opens any machine. **Substates** and **3D Preview** have it too.
- Under the dropdown, a button with **↓** goes down to a machine below. A button with **›** brings you back.
- When a state is selected, **Open** in the inspector goes to the machine it uses.

## Wait until the machine below is there

Add a trigger with the preset **Arrived** and choose the machine. It is true when that machine has reached the chosen state, and that state is finished.

A state is finished when all its subsystems have done what it asks for. If one of them does not matter, uncheck it under **Must be finished** in the inspector.

## Default state

Every machine has a state called **DEFAULT**, with a green **START** label. The machine starts in it. You can move it on the board and choose what it does, but not rename or delete it.

The machine also goes there when the robot changes from auto to teleop, for example.

## What the editor checks

- A subsystem belongs to one machine. If ROBOT runs the arm, a machine above it cannot use the arm too.
- If there is no path to the state that is chosen from above, the machine below stays where it is. This is not an error. The editor only names states that cannot be reached from DEFAULT.

What is wrong or missing is in the [list at the top right](problems.md).

{% hint style="info" %}
The editor draws and checks the machines. It does not write robot code yet.
{% endhint %}
