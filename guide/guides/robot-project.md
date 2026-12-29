# Save into your robot project

In Chrome and Edge, the editor can work inside the folder of your robot project. Saving then writes the project, its Java files and its 3D robot there, so git keeps them together with your robot code.

1. In **Saves & Export**, press **Open robot project** and choose the folder that has `build.gradle` in it. Allow the editor to change files there.
2. Save with <kbd>Ctrl</kbd>+<kbd>S</kbd>. The first time, the editor asks whether to add this project to the folder.

For juan, the folder then has:

| What | Where |
|---|---|
| The project | `monophonic/juan.mono` |
| Its [3D robot](robot-model.md) | `assets/Robot_juan/` |
| Which 3D robot it has, and what its parts sit on | `monophonic/juan.robot.json` |
| Changed [paths of PathPlanner](paths.md) | `src/main/deploy/pathplanner/paths/` |
| Its Java, see [Export Java](java-export.md) | `src/main/java/org/redtierobotics/generated/juan/` |

The project is also saved in this browser, as before.

## Open a project from the folder

The projects in the folder are listed under **Robot project**. Press **Load** to open one, for example after `git pull`. **Changed outside this browser** means that the file is newer than what you last opened or saved here.

## Use the robot in AdvantageScope

If you loaded your robot as the `.zip` from FRCShaper, AdvantageScope can use the same files. Choose **Use Custom Assets Folder** in its menu, and then the `assets` folder of your robot project.

## What happens to your files

- The editor changes only its own files, and the paths that you change on the **Paths** tab. If one of them was changed by someone else, it asks before it replaces it.
- If you delete a subsystem, saving deletes its Java file.
- The 3D robot is written only when it changed. If the project gets another robot, or none, the old one stays in `assets`. Delete it yourself if nothing uses it.
- If something is missing for the Java, the project is still saved and the old Java files stay. **Saves & Export** lists what is missing.

## After a reload

The editor remembers the folder. The browser can ask again for permission: press **Reconnect**, or save.

{% hint style="info" %}
Firefox and Safari do not let a page write into a folder. There, use **Export Java** and [export the project](saving.md).
{% endhint %}
