# Welcome

Monophonic is a visual editor for the state machine of an FRC robot. You draw what the robot does and when it goes on to the next thing.

![The editor with a finished state machine](pictures/loop.jpg)

- **Blue** nodes are states: what the robot does now, such as INTAKE.
- **Yellow** nodes are triggers: what has to happen before it goes on, such as a button press.
- **Arrows** show the order.

## The example

The examples in this guide come from **juan**, a real FRC robot with a swerve drive, an arm that tilts and extends, a wrist and an intake. You build a small version of it in the tutorial.

![juan in the 3D preview](pictures/juan.jpg)

## Start the editor

The editor runs in your browser. It needs a small local server, which comes with it, and [Node](https://nodejs.org) 22.18 or newer.

1. Open a terminal in the project folder.
2. The first time, install what the server needs:

   ```bash
   npm install
   ```

3. Start the server:

   ```bash
   npm run dev
   ```

4. The editor opens by itself. If it does not, open <http://localhost:8000/idx.html>.

## Where to go next

- **New here?** Follow the [tutorial](tutorial/overview.md). It takes about 20 minutes.
- **Looking for one thing?** The guides each explain one task, and the reference lists [every trigger](reference/triggers.md) and [every shortcut](reference/shortcuts.md).

{% hint style="info" %}
The editor saves your robot as a project file, and [writes the Java](guides/java-export.md) for its subsystems and state machines.
{% endhint %}
