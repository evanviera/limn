import type { Card } from "../types";
import { addDays, parseLocalDate, upcomingDates, weekdayOf } from "./recurrence.js";

export type CalendarMode = "month" | "week";

export interface CalendarEntry {
  card: Card;
  date: string;
  // An upcoming repeat that doesn't exist as a card yet.
  ghost: boolean;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function startOfWeek(date: string): string {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function shiftMonth(date: string, months: number): string {
  const parsed = parseLocalDate(startOfMonth(date))!;
  const index = parsed.year * 12 + parsed.month - 1 + months;
  return `${Math.floor(index / 12).toString().padStart(4, "0")}-${((index % 12) + 1).toString().padStart(2, "0")}-01`;
}

// Monday-first weeks covering the month holding `date`.
export function monthWeeks(date: string): string[][] {
  const first = startOfMonth(date);
  const month = first.slice(0, 7);
  const weeks: string[][] = [];
  let cursor = startOfWeek(first);
  while (weeks.length === 0 || cursor.slice(0, 7) === month) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(cursor, index)));
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

export function weekDays(date: string): string[] {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function calendarTitle(mode: CalendarMode, date: string): string {
  const parsed = parseLocalDate(date)!;
  if (mode === "month") return `${MONTHS[parsed.month - 1]} ${parsed.year}`;
  const days = weekDays(date);
  const first = parseLocalDate(days[0])!;
  const last = parseLocalDate(days[6])!;
  if (first.month === last.month) return `${MONTH_SHORT[first.month - 1]} ${first.day} – ${last.day}, ${last.year}`;
  return `${MONTH_SHORT[first.month - 1]} ${first.day} – ${MONTH_SHORT[last.month - 1]} ${last.day}, ${last.year}`;
}

// Cards due in [start, end], plus upcoming repeats of open repeating cards,
// grouped by date. Unfinished cards sort before finished ones, then by title.
export function calendarEntries(
  cards: Card[],
  start: string,
  end: string,
  options: { showDone: boolean; boardId?: string }
): Map<string, CalendarEntry[]> {
  const byDate = new Map<string, CalendarEntry[]>();
  const add = (entry: CalendarEntry) => {
    const list = byDate.get(entry.date) ?? [];
    list.push(entry);
    byDate.set(entry.date, list);
  };
  for (const card of cards) {
    if (card.archived || !parseLocalDate(card.due)) continue;
    if (options.boardId && card.boardId !== options.boardId) continue;
    if (card.completed && !options.showDone) continue;
    if (card.due >= start && card.due <= end) add({ card, date: card.due, ghost: false });
    if (card.recurrence && !card.completed && card.due <= end) {
      for (const date of upcomingDates(card.due, card.recurrence, 400, end)) {
        if (date >= start) add({ card, date, ghost: true });
      }
    }
  }
  for (const list of byDate.values()) {
    list.sort((left, right) =>
      Number(left.ghost) - Number(right.ghost) ||
      Number(left.card.completed) - Number(right.card.completed) ||
      left.card.title.localeCompare(right.card.title));
  }
  return byDate;
}

// Open cards with no due date, for the "No due date" tray.
export function undatedCards(cards: Card[], boardId?: string): Card[] {
  return cards
    .filter((card) => !card.archived && !card.completed && !card.due && (!boardId || card.boardId === boardId))
    .sort((left, right) => left.title.localeCompare(right.title));
}
