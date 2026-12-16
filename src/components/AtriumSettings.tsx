import { useEffect, useState } from "react";
import type { WorkspaceSettings } from "../types";
import { makeId, readPairingCard } from "../storage.js";
import { parseAtriumCard, type AtriumWorkspace } from "../lib/atrium.js";

// "Post updates to Atrium": pick the channel this workspace's card updates go
// to. Atrium's workspaces and channels come from its pairing card on this
// computer (docs/forme-pairing.md). The choice is saved in settings.json, so
// everyone who shares the workspace posts there through their own Atrium.
export function AtriumSettings({ draft, onChange }: { draft: WorkspaceSettings; onChange: (next: WorkspaceSettings) => void }) {
  const [workspaces, setWorkspaces] = useState<AtriumWorkspace[] | null>(null);

  useEffect(() => {
    let live = true;
    readPairingCard("atrium")
      .then((text) => live && setWorkspaces(parseAtriumCard(text)))
      .catch(() => live && setWorkspaces([]));
    return () => {
      live = false;
    };
  }, []);

  const link = draft.atrium;
  const value = link ? `${link.workspaceId}\n${link.channelId}` : "";
  const options = (workspaces ?? []).flatMap((workspace) =>
    workspace.channels.map((channel) => ({ value: `${workspace.id}\n${channel.id}`, label: `${workspace.name} · #${channel.name}`, workspace, channel }))
  );
  const savedMissing = link && !options.some((option) => option.value === value);

  function choose(next: string) {
    const option = options.find((item) => item.value === next);
    if (!option) {
      onChange({ ...draft, atrium: null });
      return;
    }
    onChange({
      ...draft,
      // The workspace gets a stable id the first time it's linked.
      workspaceId: draft.workspaceId || makeId("workspace"),
      atrium: { workspaceId: option.workspace.id, workspaceName: option.workspace.name, channelId: option.channel.id, channelName: option.channel.name }
    });
  }

  return (
    <section className="settings-section" aria-labelledby="atrium-settings-heading">
      <div className="settings-section-header">
        <p className="eyebrow">Atrium</p>
        <h2 id="atrium-settings-heading">Card updates</h2>
      </div>
      <div className="settings-fields">
        <label>
          Post updates to
          <select data-testid="atrium-channel-select" value={value} onChange={(event) => choose(event.target.value)} disabled={workspaces === null}>
            <option value="">Off</option>
            {savedMissing && <option value={value}>{`${link.workspaceName || "Atrium"} · #${link.channelName}`}</option>}
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="settings-field-hint" data-testid="atrium-hint">
            {workspaces !== null && options.length === 0 && !link
              ? "Open Atrium on this computer to pick a channel."
              : "Everyone who shares this workspace posts there through their own Atrium, as themselves, with assignees and @mentions tagged. Uses the same update switches as Slack."}
          </span>
        </label>
      </div>
    </section>
  );
}
