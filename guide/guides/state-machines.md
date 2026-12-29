# Several state machines

A project can hold several state machines, each with its own board. A machine on top tells the one below which state to go to. For example:

- **ROBOT** moves the arm, lift and claw safely from state to state.
- **TELEOP** and one machine for each auto routine are on top. They tell ROBOT where to go. Only one of them runs at a time, so they can share it.

A new project has one state machine, called MAIN.

## Add a machine above or below

The **+** next to the machine's name, at the top left of **FSM Editor**, asks where the new machine goes:

- **Above** the open one: the new machine controls it.
- **Below** the open one: the new machine is controlled by it. An ARMLEVATOR below ROBOT is an example.
- **Not linked**: on its own, to be linked later.

The editor makes the link with the two DEFAULT states: while the upper machine is in its DEFAULT, the lower one goes to its own. You can change that like any other choice.

For example, to put TELEOP on top of ROBOT:

1. Open ROBOT, press **+** and choose **Above ROBOT**. A new, empty board opens. Type a name for it in the inspector.
2. Add its states, such as `DRIVE` and `PLACE`.
3. Right-click `PLACE` and choose **Inspect**. In the inspector, choose what the machine below should do, such as **ROBOT** → **SCORE**.

![The state PLACE of TELEOP chooses the state SCORE of ROBOT](../pictures/state-machines.jpg)

ROBOT does not jump to SCORE. It goes there along its own arrows, by the path with the fewest states.

## Duplicate a machine

Open the machine, press **+** and choose **Duplicate**, or press **Duplicate** in its settings (**⚙**). The copy has the same states, triggers and arrows, and chooses the same substates and states of other machines. So a copy of an auto routine is linked to the same ROBOT. Changing the copy does not change the original.

A copy of a machine that is below another one, such as ROBOT, runs the same subsystems as the original. Only machines on top can share, so the editor reports a problem until you delete one of the two or change what it runs.

## The machine tree

With two or more machines, the **Machine tree** at the top left shows which machine controls which. Each machine is under the ones that choose its states, with the subsystems it runs. The open one is marked.

- Click a machine to open it.
- A machine that several others share, such as ROBOT, is there once. A line leads to it from each machine that controls it.
- A new machine is **Not linked to another machine** until a state chooses one of its states, or one of its own states chooses a state of another machine.
- **×** deletes a machine with its states and triggers. The machines below it stay. **Undo** brings it back.

If states other than DEFAULT chose a state of the deleted machine, the [Problems tab](problems.md) lists them.

To change the links, change what the states choose.

## Settings of a machine

Press **⚙** next to the machine's name, or click the empty board. The inspector then shows the machine's name, **Duplicate** and **Delete**.

## Go from one machine to another

- The dropdown at the top left opens any machine. **Substates** and **3D Preview** have it too.
- The machine tree under it does too.
- The line below the tabs shows where you are, such as **AUTO › ROBOT**. Click a name there to go up. If several machines share ROBOT, it shows the one you came from, and **+1** says that there is one more.
- When a state is selected, **Open** in the inspector goes to the machine it uses.

## Wait until the machine below is there

Add a trigger with the preset **Arrived** and choose the machine. It is true when that machine has reached the chosen state, and that state is finished.

You rarely need it: a state that uses the machine below is finished only when that machine is there, and the robot [waits for that](#when-a-state-is-finished) anyway.

## When a state is finished

The robot leaves a state only when it is finished: when all its subsystems have done what it asks for. Every way out waits for this, also one with a button, sensor, timer or decision. So the robot never starts the next movement halfway through the last one.

- **Go on at once:** draw an arrow straight from one state to the next. Click the first state, then the second one, and choose the first entry, such as **SCORE is finished**.
- **Wait for more:** put a trigger between the states. The robot goes on when the state is finished and the trigger is true. A button must be pressed at that moment, so the driver may have to hold it.
- **Do not wait for a subsystem:** select the state and uncheck the subsystem under **Must be finished** in the inspector. If you uncheck all of them, a trigger can interrupt the state at any time.

{% hint style="warning" %}
A subsystem that never gets there keeps the robot in the state. A timer does not help, because it waits too. For example, a held piece can stop an intake roller from reaching its speed. Uncheck the roller there.
{% endhint %}

{% hint style="info" %}
Some substates have nothing to reach: a voltage, a duty cycle, a current, neutral and your own code. They count as finished at once. A state that only runs a roller at a voltage needs a sensor or a timer after it, not an arrow straight to the next state.
{% endhint %}

## Default state

Every machine has a state called **DEFAULT**. The machine starts in it. You can move it on the board and choose what it does, but not rename or delete it.

The machine also goes there when the robot changes from auto to teleop, for example.

## What the editor checks

- A subsystem belongs to one machine. If ROBOT runs the arm, a machine above it cannot use the arm too.
- If there is no path to the state that is chosen from above, the machine below stays where it is. This is not an error. The editor only names states that cannot be reached from DEFAULT.

What is wrong or missing is in the [Problems tab](problems.md).

{% hint style="info" %}
The editor draws and checks the machines. It does not write robot code yet.
{% endhint %}
