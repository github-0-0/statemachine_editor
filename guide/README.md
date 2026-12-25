# Welcome

Monophonic is a visual editor for the state machine of an FRC robot. You draw what the robot does and when it goes on to the next thing.

![The editor with a finished state machine](pictures/loop.jpg)

- **Blue** nodes are states: what the robot does now, such as INTAKE.
- **Yellow** nodes are triggers: what has to happen before it goes on, such as a button press.
- **Arrows** show the order.

## Start the editor

The editor runs in your browser. It needs a small local server, because browsers do not load its files straight from a folder.

1. Open a terminal in the project folder.
2. Start the server:

   ```bash
   python3 -m http.server 8000
   ```

3. Open <http://localhost:8000/idx.html>.

On Windows, type `py` instead of `python3`.

## Where to go next

- **New here?** Follow the [tutorial](tutorial/overview.md). It takes about 15 minutes.
- **Looking for one thing?** The guides each explain one task, and the reference lists [every trigger](reference/triggers.md) and [every shortcut](reference/shortcuts.md).

{% hint style="info" %}
The editor does not write robot code yet. It describes the state machine, and saves it as a project file.
{% endhint %}
