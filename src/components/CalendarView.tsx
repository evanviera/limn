import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import type { Board, Card } from "../types";
import { calendarEntries, calendarTitle, monthWeeks, shiftMonth, undatedCards, weekDays, type CalendarEntry, type CalendarMode } from "../lib/calendar.js";
import { describeDue } from "../lib/dueDate.js";
import { addDays, localToday, recurrenceSummary } from "../lib/recurrence.js";
import { readCalendarShowDone, writeCalendarShowDone } from "../lib/viewPreferences.js";
import type { RepeatingActions } from "../lib/useRepeatingActions";
import { CalendarTabs, type CalendarTab } from "./CalendarTabs.js";
import { Icon } from "./icons.js";
import { NewCardDialog } from "./NewCardDialog.js";

interface CalendarViewProps {
  cards: Card[];
  boards: Board[];
  mode: CalendarMode;
  defaultBoardId: string | null;
  repeatingCount: number;
  actions: RepeatingActions;
  onSelectTab: (tab: CalendarTab) => void;
  onOpenCard: (card: Card) => void;
}

const MONTH_VISIBLE = 4;
const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface DragState {
  card: Card;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  overDate: string | null;
}

export function CalendarView(props: CalendarViewProps) {
  const today = localToday();
  const [cursor, setCursor] = useState(today);
  const [boardId, setBoardId] = useState("");
  const [showDone, setShowDone] = useState(readCalendarShowDone);
  const [addingOn, setAddingOn] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  const weeks = useMemo(() => (props.mode === "month" ? monthWeeks(cursor) : [weekDays(cursor)]), [props.mode, cursor]);
  const start = weeks[0][0];
  const end = weeks[weeks.length - 1][6];
  const entries = useMemo(
    () => calendarEntries(props.cards, start, end, { showDone, boardId: boardId || undefined }),
    [props.cards, start, end, showDone, boardId]
  );
  const undated = useMemo(() => undatedCards(props.cards, boardId || undefined), [props.cards, boardId]);
  const boardsById = useMemo(() => new Map(props.boards.map((board) => [board.id, board])), [props.boards]);
  const month = cursor.slice(0, 7);

  function move(step: number) {
    setCursor((current) => (props.mode === "month" ? shiftMonth(current, step) : addDays(current, step * 7)));
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector("[role='dialog']")) return;
      if (target && (target.closest("input, textarea, select, [contenteditable='true']"))) return;
      if (event.key === "t" || event.key === "T") setCursor(localToday());
      else if (event.key === "ArrowLeft") move(-1);
      else if (event.key === "ArrowRight") move(1);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function location(card: Card): string {
    const board = boardsById.get(card.boardId);
    const list = board?.lists.find((item) => item.id === card.listId);
    return `${board?.name ?? "Unknown board"} · ${list?.name ?? "Unknown list"}`;
  }

  // Pointer drag (not HTML drag and drop, which the desktop shell reserves for
  // files): press a card, move a few pixels, drop it on a day.
  function startDrag(event: ReactPointerEvent<HTMLElement>, card: Card) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ card, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, active: false, overDate: null });
  }

  function dragMove(event: ReactPointerEvent<HTMLElement>) {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const active = current.active || Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > 4;
    const over = active ? document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-calendar-date]") : null;
    setDrag({ ...current, x: event.clientX, y: event.clientY, active, overDate: over?.dataset.calendarDate ?? null });
  }

  function dragEnd(event: ReactPointerEvent<HTMLElement>) {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    setDrag(null);
    if (!current.active) {
      props.onOpenCard(current.card);
      return;
    }
    if (current.overDate) void props.actions.moveDue(current.card, current.overDate);
  }

  const dragHandlers = (card: Card) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => startDrag(event, card),
    onPointerMove: dragMove,
    onPointerUp: dragEnd,
    onPointerCancel: () => setDrag(null),
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        props.onOpenCard(card);
      }
    }
  });

  function renderChip(entry: CalendarEntry) {
    const { card, ghost } = entry;
    const due = describeDue(card.due);
    const status = card.completed ? "complete" : ghost ? "upcoming" : due.status;
    const label = `${card.title}, ${location(card)}${card.recurrence ? `, ${recurrenceSummary(card.recurrence, card.due)}` : ""}${ghost ? " (upcoming repeat)" : ""}`;
    const dragging = drag?.active && drag.card.id === card.id && !ghost;
    return (
      <button
        key={`${card.id}-${entry.date}`}
        type="button"
        className={`calendar-chip due-${status}${ghost ? " ghost" : ""}${card.completed ? " done" : ""}${dragging ? " dragging" : ""}`}
        data-testid={ghost ? `calendar-ghost-${card.id}` : `calendar-card-${card.id}`}
        title={label}
        aria-label={label}
        {...(ghost
          ? { onClick: () => props.onOpenCard(card) }
          : dragHandlers(card))}
      >
        <span className="status-dot" aria-hidden="true" />
        <span className="calendar-chip-text">
          <span className="calendar-chip-title">{card.title}</span>
          {props.mode === "week" && <span className="calendar-chip-meta">{location(card)}</span>}
        </span>
        {card.recurrence && <Icon name="refresh" />}
      </button>
    );
  }

  function renderDay(date: string) {
    const list = entries.get(date) ?? [];
    const outside = props.mode === "month" && date.slice(0, 7) !== month;
    const limit = props.mode === "month" ? MONTH_VISIBLE : Infinity;
    const visible = list.length > limit ? list.slice(0, limit - 1) : list;
    const hidden = list.length - visible.length;
    const dropping = drag?.active && drag.overDate === date;
    const day = Number(date.slice(8, 10));
    return (
      <div
        key={date}
        className={`calendar-day${outside ? " outside" : ""}${date === today ? " today" : ""}${dropping ? " drop" : ""}`}
        data-calendar-date={date}
        data-testid={`calendar-day-${date}`}
      >
        <div className="calendar-day-head">
          <span className="calendar-day-number">{day}</span>
          <button
            type="button"
            className="calendar-day-add"
            aria-label={`Add card on ${date}`}
            data-testid={`calendar-add-${date}`}
            onClick={() => setAddingOn(date)}
          >
            <Icon name="plus" />
          </button>
        </div>
        <div className="calendar-day-cards">
          {visible.map(renderChip)}
          {hidden > 0 && (
            <button type="button" className="calendar-more" data-testid={`calendar-more-${date}`} onClick={() => { setCursor(date); props.onSelectTab("week"); }}>
              +{hidden} more
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className={`calendar-view calendar-${props.mode}`} data-testid="calendar-view">
      <div className="calendar-main">
        <header className="content-header calendar-header">
          <div className="calendar-heading">
            <h1 data-testid="calendar-title">{calendarTitle(props.mode, cursor)}</h1>
            <div className="calendar-nav">
              <button type="button" className="icon-button" aria-label="Previous" data-testid="calendar-prev" onClick={() => move(-1)}><Icon name="chevron-left" /></button>
              <button type="button" data-testid="calendar-today" onClick={() => setCursor(localToday())}>Today</button>
              <button type="button" className="icon-button" aria-label="Next" data-testid="calendar-next" onClick={() => move(1)}><Icon name="chevron-right" /></button>
            </div>
          </div>
          <div className="header-actions">
            {props.boards.length > 1 && (
              <label>
                <span className="sr-only">Board</span>
                <select data-testid="calendar-board" value={boardId} onChange={(event) => setBoardId(event.target.value)}>
                  <option value="">All boards</option>
                  {props.boards.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}
                </select>
              </label>
            )}
            <button
              type="button"
              aria-pressed={showDone}
              className={showDone ? "active" : ""}
              data-testid="calendar-show-done"
              onClick={() => { setShowDone(!showDone); writeCalendarShowDone(!showDone); }}
            >
              <Icon name="check" /> Show done
            </button>
            <CalendarTabs active={props.mode} repeatingCount={props.repeatingCount} onSelect={props.onSelectTab} />
          </div>
        </header>
        <div className="calendar-grid-wrap">
          <div className="calendar-weekdays" aria-hidden="true">
            {WEEKDAY_NAMES.map((name) => <span key={name}>{name}</span>)}
          </div>
          <div className="calendar-grid" style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
            {weeks.flat().map(renderDay)}
          </div>
        </div>
      </div>
      <aside className="calendar-tray" aria-label="Cards with no due date" data-testid="calendar-tray">
        <h2>No due date</h2>
        <p>{undated.length === 0 ? "Every open card has a date." : "Drag a card onto a day to schedule it."}</p>
        <div className="calendar-tray-cards">
          {undated.map((card) => (
            <button
              key={card.id}
              type="button"
              className={`calendar-tray-card${drag?.active && drag.card.id === card.id ? " dragging" : ""}`}
              data-testid={`calendar-undated-${card.id}`}
              {...dragHandlers(card)}
            >
              <strong>{card.title}</strong>
              <span>{location(card)}</span>
            </button>
          ))}
        </div>
      </aside>
      {drag?.active && (
        <div className="calendar-drag-preview" style={{ left: drag.x + 8, top: drag.y + 8 }} aria-hidden="true">
          {drag.card.title}
        </div>
      )}
      {addingOn && (
        <NewCardDialog
          title="Add card"
          boards={props.boards}
          defaultBoardId={boardId || props.defaultBoardId}
          defaultDue={addingOn}
          onCancel={() => setAddingOn(null)}
          onCreate={async (input) => {
            setAddingOn(null);
            await props.actions.create(input);
          }}
        />
      )}
    </section>
  );
}
