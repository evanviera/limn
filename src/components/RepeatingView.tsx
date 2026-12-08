import { useMemo, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { Board, Card } from "../types";
import { countLabel } from "../lib/format.js";
import { describeDue } from "../lib/dueDate.js";
import { recurrenceSummary, shortDate, skippedDueDate, weekdayDate } from "../lib/recurrence.js";
import type { RepeatingActions } from "../lib/useRepeatingActions";
import type { ContextMenuItem, OpenContextMenu } from "./contextMenu";
import { Icon } from "./icons.js";
import { NewCardDialog } from "./NewCardDialog.js";
import { CalendarTabs, type CalendarTab } from "./CalendarTabs.js";

interface RepeatingViewProps {
  cards: Card[];
  boards: Board[];
  defaultBoardId: string | null;
  actions: RepeatingActions;
  onOpenCard: (card: Card) => void;
  onEditCard: (card: Card) => void;
  onOpenContextMenu: OpenContextMenu;
  onSelectTab: (tab: CalendarTab) => void;
}

// The open occurrence of each series: the card that carries the rule and is
// still to do. Completed copies are history.
export function openRepeatingCards(cards: Card[]): Card[] {
  return cards.filter((card) => card.recurrence && !card.completed && !card.archived);
}

function lastDone(card: Card, byId: Map<string, Card>): string | null {
  const previous = card.recurrenceSourceId ? byId.get(card.recurrenceSourceId) : undefined;
  if (!previous) return null;
  const completed = [...previous.activity].reverse().find((item) => item.type === "completed");
  return (completed?.createdAt ?? previous.updatedAt).slice(0, 10);
}

function doneCount(card: Card, byId: Map<string, Card>): number {
  let count = 0;
  const seen = new Set<string>();
  for (let id = card.recurrenceSourceId; id && !seen.has(id); id = byId.get(id)?.recurrenceSourceId) {
    seen.add(id);
    if (byId.get(id)?.completed) count += 1;
  }
  return count;
}

export function RepeatingView(props: RepeatingViewProps) {
  const [boardId, setBoardId] = useState("");
  const [creating, setCreating] = useState(false);
  const byId = useMemo(() => new Map(props.cards.map((card) => [card.id, card])), [props.cards]);
  const boardsById = useMemo(() => new Map(props.boards.map((board) => [board.id, board])), [props.boards]);
  const series = useMemo(
    () => openRepeatingCards(props.cards).sort((left, right) => left.due.localeCompare(right.due) || left.title.localeCompare(right.title)),
    [props.cards]
  );
  const shown = boardId ? series.filter((card) => card.boardId === boardId) : series;
  const seriesBoards = props.boards.filter((board) => series.some((card) => card.boardId === board.id));

  function menuItems(card: Card): ContextMenuItem[] {
    const skipTo = skippedDueDate(card);
    return [
      { label: "Edit schedule…", icon: "edit", onSelect: () => props.onEditCard(card) },
      { label: skipTo ? `Skip ${shortDate(card.due)}` : "Skip next", icon: "refresh", disabled: !skipTo, onSelect: () => props.actions.skip(card) },
      { label: "Open card", icon: "chevron-up-right", onSelect: () => props.onOpenCard(card) },
      { type: "separator" },
      { label: "Stop repeating", icon: "x", onSelect: () => props.actions.stop(card) },
      { label: "Stop and archive", icon: "archive", danger: true, onSelect: () => props.actions.stopAndArchive(card) }
    ];
  }

  function openMenu(event: ReactMouseEvent<HTMLElement>, card: Card) {
    event.preventDefault();
    props.onOpenContextMenu(event, menuItems(card), card.title);
  }

  return (
    <section className="repeating-view" data-testid="repeating-view">
      <header className="content-header">
        <div>
          <p className="eyebrow">Calendar</p>
          <h1>Repeating</h1>
          <p className="meta-line" data-testid="repeating-count">
            {series.length === 0 ? "No repeating cards yet" : `${countLabel(series.length, "repeating card")} · the next one appears when you finish each`}
          </p>
        </div>
        <div className="header-actions">
          {seriesBoards.length > 1 && (
            <label>
              <span className="sr-only">Board</span>
              <select data-testid="repeating-board" value={boardId} onChange={(event) => setBoardId(event.target.value)}>
                <option value="">All boards</option>
                {seriesBoards.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}
              </select>
            </label>
          )}
          <CalendarTabs active="repeating" repeatingCount={series.length} onSelect={props.onSelectTab} />
          <button className="primary" data-testid="repeating-new" disabled={props.boards.length === 0} onClick={() => setCreating(true)}>
            <Icon name="plus" /> New repeating card
          </button>
        </div>
      </header>

      {shown.length === 0 ? (
        <div className="empty-state" data-testid="repeating-empty">
          <Icon name="refresh" />
          <h2>No repeating cards</h2>
          <p>Make a card repeat from its Repeat setting, or start one here with New repeating card.</p>
        </div>
      ) : (
        <table className="repeating-table">
          <thead>
            <tr><th>Card</th><th>Repeats</th><th>Next due</th><th>Last done</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {shown.map((card) => {
              const board = boardsById.get(card.boardId);
              const list = board?.lists.find((item) => item.id === card.listId);
              const due = describeDue(card.due);
              const done = lastDone(card, byId);
              const total = doneCount(card, byId);
              return (
                <tr key={card.id} data-testid={`repeating-row-${card.id}`} onContextMenu={(event) => openMenu(event, card)}>
                  <td>
                    <button className="repeating-title" type="button" onClick={() => props.onOpenCard(card)}>
                      <strong>{card.title}</strong>
                      <span>{board?.name ?? "Unknown board"} › {list?.name ?? "Unknown list"}</span>
                    </button>
                  </td>
                  <td data-testid="repeating-rule">{recurrenceSummary(card.recurrence!, card.due)}</td>
                  <td>
                    <span className={`repeating-due due-${due.status}`} data-testid="repeating-due">
                      <span className="status-dot" aria-hidden="true" />
                      {due.status === "overdue" || due.status === "today" ? due.label : weekdayDate(card.due)}
                    </span>
                  </td>
                  <td className="repeating-muted">{done ? `${shortDate(done)}${total > 1 ? ` · ${total} done` : ""}` : "Not yet"}</td>
                  <td>
                    <div className="repeating-actions">
                      <button type="button" data-testid="repeating-skip" disabled={!skippedDueDate(card)} onClick={() => props.actions.skip(card)}>Skip next</button>
                      <button type="button" data-testid="repeating-edit" onClick={() => props.onEditCard(card)}>Edit</button>
                      <button type="button" aria-label={`More for ${card.title}`} data-testid="repeating-more" className="icon-button" onClick={(event) => openMenu(event, card)}>
                        <Icon name="more-horizontal" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {creating && (
        <NewCardDialog
          title="New repeating card"
          defaultRepeat="weekly"
          boards={props.boards}
          defaultBoardId={props.defaultBoardId}
          onCancel={() => setCreating(false)}
          onCreate={async (input) => {
            setCreating(false);
            await props.actions.create(input);
          }}
        />
      )}
    </section>
  );
}
