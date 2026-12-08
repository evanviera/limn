import { useRef, useState } from "react";
import type { Board, RecurrenceRule } from "../types";
import { localToday, recurrencePresets } from "../lib/recurrence.js";
import { useModalKeys } from "../lib/useModalKeys.js";
import { Icon } from "./icons.js";

export interface NewCardInput {
  title: string;
  boardId: string;
  listId: string;
  due: string;
  rule?: RecurrenceRule;
}

// Add a card with a due date (and optionally a repeat) from a workspace view
// such as Calendar or Repeating, where there is no list to add it to.
export function NewCardDialog({
  title: heading,
  boards,
  defaultBoardId,
  defaultDue,
  defaultRepeat = "none",
  onCancel,
  onCreate
}: {
  title: string;
  boards: Board[];
  defaultBoardId: string | null;
  defaultDue?: string;
  defaultRepeat?: string;
  onCancel: () => void;
  onCreate: (input: NewCardInput) => Promise<void>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  useModalKeys(formRef, onCancel);
  const initialBoard = boards.find((board) => board.id === defaultBoardId) ?? boards[0];
  const [title, setTitle] = useState("");
  const [boardId, setBoardId] = useState(initialBoard?.id ?? "");
  const board = boards.find((item) => item.id === boardId);
  const [listId, setListId] = useState(initialBoard?.lists[0]?.id ?? "");
  const [due, setDue] = useState(defaultDue ?? localToday());
  const presets = recurrencePresets(due);
  const [presetId, setPresetId] = useState(defaultRepeat);
  const rule = presets.find((preset) => preset.id === presetId)?.rule;
  const ready = Boolean(title.trim() && board && listId && due);

  return (
    <div className="dialog-backdrop" onMouseDown={onCancel}>
      <form
        aria-labelledby="new-card-dialog-title"
        aria-modal="true"
        className="text-dialog new-card-dialog"
        data-testid="new-card-dialog"
        ref={formRef}
        role="dialog"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) void onCreate({ title: title.trim(), boardId, listId, due, ...(rule ? { rule } : {}) });
        }}
      >
        <header>
          <h2 id="new-card-dialog-title">{heading}</h2>
          <button aria-label="Close dialog" className="icon-button" type="button" onClick={onCancel}><Icon name="x" /></button>
        </header>
        <label>
          Card title
          <input autoFocus data-testid="new-card-title" value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <div className="new-card-dialog-row">
          <label>
            Board
            <select data-testid="new-card-board" value={boardId} onChange={(event) => {
              const next = boards.find((item) => item.id === event.target.value);
              setBoardId(event.target.value);
              setListId(next?.lists[0]?.id ?? "");
            }}>
              {boards.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>
            List
            <select data-testid="new-card-list" value={listId} onChange={(event) => setListId(event.target.value)}>
              {board?.lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
            </select>
          </label>
        </div>
        <div className="new-card-dialog-row">
          <label>
            Due
            <input data-testid="new-card-due" type="date" value={due} onChange={(event) => setDue(event.target.value)} />
          </label>
          <label>
            Repeat
            <select data-testid="new-card-repeat" value={presetId} onChange={(event) => setPresetId(event.target.value)}>
              <option value="none">Doesn’t repeat</option>
              {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
            </select>
          </label>
        </div>
        <p className="new-card-dialog-hint">Add steps, notes and a custom schedule on the card next.</p>
        <footer>
          <button type="button" onClick={onCancel}>Cancel</button>
          <button className="primary" data-testid="new-card-submit" disabled={!ready} type="submit">Create card</button>
        </footer>
      </form>
    </div>
  );
}
