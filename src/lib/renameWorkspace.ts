import { loadWorkspaceMeta, saveSettings } from "../storage.js";
import { timestamp } from "./workspaceFactory.js";

// Rename a workspace that isn't the active one, for everyone who shares its
// folder. The folder keeps its own name. Goes through the same version-checked
// save as Settings, so a teammate's change at the same moment isn't lost.
export async function renameClosedWorkspace(path: string, name: string): Promise<void> {
  const { settings, diagnostics } = await loadWorkspaceMeta(path);
  // Defaults stand in for a settings file that can't be read; never save those over it.
  if (diagnostics.some((line) => line.startsWith(".workspace/settings.json"))) {
    throw new Error("Couldn’t read this workspace’s settings. Check that the folder is still synced.");
  }
  const outcome = await saveSettings(path, { ...settings, workspaceName: name, updatedAt: timestamp() }, settings);
  if (outcome.status === "conflict") {
    throw new Error("Someone else changed this workspace’s settings just now. Try again.");
  }
}
