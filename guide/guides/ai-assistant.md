# Let an AI assistant work on your project

An AI assistant such as Claude can read and change your project, if you connect it to the editor's MCP server.

MCP is a standard way to give an assistant new tools. An MCP server is a small program on your computer. The assistant starts it by itself, and asks it to do things such as "read the project juan" or "add this path". You only write what you want in the chat.

## What you need

- [Node](https://nodejs.org) 22.18 or newer, and the folder of this editor on your computer, after `npm install`. Run that again after each update.
- A project in [the folder of your robot project](robot-project.md). The assistant works with these files, not with what is only saved in the browser.
- An assistant that can start local MCP servers, such as Claude Code or Claude Desktop.

In the steps below, replace `/path/to/statemachine_editor` and `/path/to/robot` with the full paths of the two folders.

## Connect Claude Code

1. Open a terminal in the folder of your robot project, and run:

   ```bash
   claude mcp add monophonic -- node /path/to/statemachine_editor/mcp/server.ts /path/to/robot
   ```

2. Run `claude mcp list`. It should say that `monophonic` is connected.
3. Start `claude` in this folder.

## Connect Claude Desktop

1. In the menu of the app, open **Settings**, then **Developer**, and press **Edit Config**.
2. Add this to the file. On Windows, write each `\` in a path twice.

   ```json
   {
     "mcpServers": {
       "monophonic": {
         "command": "node",
         "args": ["/path/to/statemachine_editor/mcp/server.ts", "/path/to/robot"]
       }
     }
   }
   ```

3. Quit Claude Desktop completely and start it again.

## Work with it

1. Save in the editor first. Changes that you have not saved are not in the file.
2. Ask the assistant, for example:
   - "Explain what my project juan does, state by state."
   - "What is still missing in juan before I can export the Java?"
   - "Add a state CLIMB that puts the arm up and stops the roller. Go there from DEFAULT when I press Y."
   - "Rename the state SCORE to SCORE L4."
   - "Export the Java of juan, build it, and fix what is wrong."
3. In the editor, open **Saves & Export**. The project says **Changed outside this browser**. Press **Load** to see the changes.

## What to know

- An open editor does not show the changes by itself. Press **Load** each time.
- If you change the project in the editor and the assistant changes it too, one of the two gets lost. The editor asks before it replaces the file.
- There is no undo for what the assistant did. Commit your robot project with git before you begin, so you can go back.
- Check the CAN IDs, gains and setpoints before you run the robot. The assistant is told not to make them up, but it can be wrong.
- Of a swerve drive, it can change only the substates. Add the drive and change its settings in the editor. The same goes for the 3D robot, where its intake is, and PathPlanner's paths.
- It cannot be used with claude.ai in a browser, because that cannot start a program on your computer.
