import type { Card, RecurrenceRule, RecurrenceUnit, Subtask } from "../types";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UNITS: RecurrenceUnit[] = ["day", "week", "month", "year"];
const MS_PER_DAY = 24 * 60 * 60 * 1000;
// Monday-first, matching how the editor and calendar lay out a week.
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WORKDAYS = [1, 2, 3, 4, 5];

export function parseLocalDate(value: string): { year: number; month: number; day: number } | null {
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? { year, month, day }
    : null;
}

function formatDate(date: Date): string {
  return `${date.getFullYear().toString().padStart(4, "0")}-${(date.getMonth() + 1).toString().padStart(2, "0")}-${date.getDate().toString().padStart(2, "0")}`;
}

function toDate(value: string): Date {
  const parsed = parseLocalDate(value)!;
  return new Date(parsed.year, parsed.month - 1, parsed.day);
}

export function addDays(value: string, days: number): string {
  const date = toDate(value);
  date.setDate(date.getDate() + days);
  return formatDate(date);
}

export function weekdayOf(value: string): number {
  return toDate(value).getDay();
}

// Monday of the week holding `value`, as a day number for week arithmetic.
function weekIndex(value: string): number {
  const date = toDate(value);
  const offset = (date.getDay() + 6) % 7;
  const monday = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() - offset);
  return Math.round(monday / MS_PER_DAY / 7);
}

export function ruleWeekdays(rule: RecurrenceRule, due: string): number[] {
  if (rule.weekdays) return [...rule.weekdays].sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b));
  return parseLocalDate(due) ? [weekdayOf(due)] : [];
}

function addMonths(value: string, months: number, anchorDay: number | undefined): string {
  const parsed = parseLocalDate(value)!;
  const targetMonth = parsed.month - 1 + months;
  const targetYear = parsed.year + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  return formatDate(new Date(targetYear, normalizedMonth, Math.min(anchorDay ?? parsed.day, lastDay)));
}

// The next date strictly after `from` that the rule allows, treating `from`
// itself as an occurrence.
function step(from: string, rule: RecurrenceRule): string {
  if (!parseLocalDate(from)) return from;
  if (rule.unit === "day") return addDays(from, rule.interval);
  if (rule.unit === "month") return addMonths(from, rule.interval, rule.anchorDay);
  if (rule.unit === "year") return addMonths(from, rule.interval * 12, rule.anchorDay);
  const days = rule.weekdays && rule.weekdays.length > 0 ? rule.weekdays : null;
  if (!days) return addDays(from, rule.interval * 7);
  const startWeek = weekIndex(from);
  for (let offset = 1; offset <= rule.interval * 7 + 7; offset += 1) {
    const candidate = addDays(from, offset);
    if (!days.includes(weekdayOf(candidate))) continue;
    if ((weekIndex(candidate) - startWeek) % rule.interval === 0) return candidate;
  }
  return addDays(from, rule.interval * 7);
}

function withinEnd(date: string, rule: RecurrenceRule): boolean {
  return !rule.until || date <= rule.until;
}

export function recurrenceValidation(rule: RecurrenceRule | undefined, due: string): string | null {
  if (!rule) return null;
  if (!Number.isInteger(rule.interval) || rule.interval <= 0) return "Interval must be a positive whole number.";
  if (!UNITS.includes(rule.unit)) return "Choose days, weeks, months, or years.";
  if (rule.weekdays && (rule.weekdays.length === 0 || rule.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6))) {
    return "Pick at least one day of the week.";
  }
  if (!parseLocalDate(due)) return "A repeating card needs a due date.";
  if (rule.until !== undefined && !parseLocalDate(rule.until)) return "Choose a valid end date.";
  if (rule.until && rule.until < due) return "The end date is before the due date.";
  return null;
}

export function normalizeRecurrence(value: unknown, due: string): RecurrenceRule | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const weekdays = Array.isArray(raw.weekdays)
    ? [...new Set(raw.weekdays.filter((day): day is number => typeof day === "number"))]
    : undefined;
  const rule: RecurrenceRule = {
    interval: typeof raw.interval === "number" ? raw.interval : Number.NaN,
    unit: raw.unit as RecurrenceUnit,
    ...(typeof raw.anchorDay === "number" ? { anchorDay: raw.anchorDay } : {}),
    ...(raw.unit === "week" && weekdays && weekdays.length > 0 ? { weekdays } : {}),
    ...(typeof raw.until === "string" && raw.until ? { until: raw.until } : {}),
    ...(raw.from === "done" ? { from: "done" as const } : {})
  };
  if (recurrenceValidation(rule, due)) return undefined;
  if ((rule.unit === "month" || rule.unit === "year") && rule.anchorDay === undefined) {
    return { ...rule, anchorDay: parseLocalDate(due)!.day };
  }
  return rule;
}

// The due date of the occurrence that follows `due`, given the card is being
// completed on `today`. Null when the series has ended.
export function nextRecurrenceDate(due: string, rule: RecurrenceRule, today: string): string | null {
  let next: string;
  if (rule.from === "done") {
    next = step(today, rule);
  } else {
    next = step(due, rule);
    while (next <= today) next = step(next, rule);
  }
  return withinEnd(next, rule) ? next : null;
}

// The scheduled dates after `due`, at most `count` of them and none past
// `through` (inclusive). Used for previews and the calendar's upcoming repeats.
export function upcomingDates(due: string, rule: RecurrenceRule, count: number, through?: string): string[] {
  if (recurrenceValidation(rule, due)) return [];
  const dates: string[] = [];
  let current = due;
  while (dates.length < count) {
    current = step(current, rule);
    if (!withinEnd(current, rule) || (through && current > through)) break;
    dates.push(current);
  }
  return dates;
}

// Skipping moves the open occurrence to its next scheduled date without
// completing it. Null when there is no later date in the series.
export function skippedDueDate(card: Card): string | null {
  if (!card.recurrence || recurrenceValidation(card.recurrence, card.due)) return null;
  const next = step(card.due, card.recurrence);
  return withinEnd(next, card.recurrence) ? next : null;
}

export function ordinal(day: number): string {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10] ?? "th";
  return `${day}${suffix}`;
}

export function shortDate(value: string, withYear = false): string {
  const parsed = parseLocalDate(value);
  if (!parsed) return value;
  return `${MONTH_SHORT[parsed.month - 1]} ${parsed.day}${withYear ? `, ${parsed.year}` : ""}`;
}

export function weekdayDate(value: string): string {
  const parsed = parseLocalDate(value);
  return parsed ? `${WEEKDAY_SHORT[weekdayOf(value)]}, ${shortDate(value)}` : value;
}

function sameDays(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((day) => right.includes(day));
}

function scheduleText(rule: RecurrenceRule, due: string): string {
  const every = (unit: string) => (rule.interval === 1 ? `Every ${unit}` : `Every ${rule.interval} ${unit}s`);
  const parsed = parseLocalDate(due);
  const day = rule.anchorDay ?? parsed?.day;
  if (rule.unit === "day") return every("day");
  if (rule.unit === "week") {
    const days = ruleWeekdays(rule, due);
    if (rule.interval === 1 && sameDays(days, WORKDAYS)) return "Every weekday";
    if (rule.interval === 1 && days.length === 7) return "Every day";
    if (days.length === 0) return every("week");
    const names = days.length === 1 ? WEEKDAY_LONG[days[0]] : days.map((item) => WEEKDAY_SHORT[item]).join(", ");
    return `${every("week")} on ${names}`;
  }
  if (rule.unit === "month") return day ? `${every("month")} on the ${ordinal(day)}` : every("month");
  if (parsed) return `${every("year")} on ${MONTH_SHORT[parsed.month - 1]} ${day}`;
  return every("year");
}

export function recurrenceSummary(rule: RecurrenceRule, due = ""): string {
  const parts = [scheduleText(rule, due)];
  if (rule.from === "done") parts.push("after I finish");
  if (rule.until) parts.push(`until ${shortDate(rule.until, true)}`);
  return parts.join(", ");
}

export interface RecurrencePreset {
  id: string;
  label: string;
  rule: RecurrenceRule;
}

// One-click schedules, worded around the card's due date (or today).
export function recurrencePresets(due: string): RecurrencePreset[] {
  const base = parseLocalDate(due) ? due : localToday();
  const parsed = parseLocalDate(base)!;
  const weekday = weekdayOf(base);
  return [
    { id: "daily", label: "Every day", rule: { interval: 1, unit: "day" } },
    { id: "weekdays", label: "Every weekday (Mon–Fri)", rule: { interval: 1, unit: "week", weekdays: [...WORKDAYS] } },
    { id: "weekly", label: `Every week on ${WEEKDAY_LONG[weekday]}`, rule: { interval: 1, unit: "week", weekdays: [weekday] } },
    { id: "monthly", label: `Every month on the ${ordinal(parsed.day)}`, rule: { interval: 1, unit: "month", anchorDay: parsed.day } },
    { id: "yearly", label: `Every year on ${MONTH_SHORT[parsed.month - 1]} ${parsed.day}`, rule: { interval: 1, unit: "year", anchorDay: parsed.day } }
  ];
}

// Which preset a rule is, if any. Rules with an end date or "after I finish"
// are always custom so the extra settings stay visible.
export function matchPreset(rule: RecurrenceRule, due: string): string {
  if (rule.until || rule.from) return "custom";
  const days = rule.unit === "week" ? ruleWeekdays(rule, due) : [];
  const preset = recurrencePresets(due).find((item) => {
    if (item.rule.unit !== rule.unit || item.rule.interval !== rule.interval) return false;
    if (rule.unit === "week") return sameDays(days, item.rule.weekdays ?? []);
    if (rule.unit === "month" || rule.unit === "year") return (rule.anchorDay ?? parseLocalDate(due)?.day) === item.rule.anchorDay;
    return true;
  });
  return preset?.id ?? "custom";
}

function resetSubtasks(subtasks: Subtask[]): Subtask[] {
  return subtasks.map((subtask) => ({ ...subtask, completed: false, items: subtask.items.map((item) => ({ ...item })) }));
}

// Whether completing `card` today should create another occurrence.
export function repeatsAgain(card: Card, today: string): boolean {
  return Boolean(card.recurrence && !recurrenceValidation(card.recurrence, card.due) && nextRecurrenceDate(card.due, card.recurrence, today));
}

export function buildRecurringSuccessor(source: Card, today: string, now: string): Card | null {
  if (!source.recurrence || !source.recurrenceNextId || recurrenceValidation(source.recurrence, source.due)) return null;
  const due = nextRecurrenceDate(source.due, source.recurrence, today);
  if (!due) return null;
  const id = source.recurrenceNextId;
  return {
    id,
    title: source.title,
    boardId: source.boardId,
    listId: source.listId,
    assignees: [...source.assignees],
    labels: [...source.labels],
    due,
    recurrence: { ...source.recurrence, ...(source.recurrence.weekdays ? { weekdays: [...source.recurrence.weekdays] } : {}) },
    recurrenceSourceId: source.id,
    order: source.order,
    completed: false,
    archived: false,
    createdAt: now,
    updatedAt: now,
    activity: [{ id: `activity_${id}`, type: "created", message: "Created recurring card", createdAt: now }],
    subtasks: resetSubtasks(source.subtasks),
    attachments: [],
    comments: [],
    body: source.body,
    fileName: `${id}.md`
  };
}

export function localToday(date = new Date()): string {
  return formatDate(date);
}

// When the due date moves, a rule that was a preset for the old date follows
// the new one ("every week on Tuesday" becomes "on Wednesday"). Custom rules
// are left alone.
export function retargetRecurrence(rule: RecurrenceRule | undefined, oldDue: string, newDue: string): RecurrenceRule | undefined {
  if (!rule || !parseLocalDate(newDue)) return rule;
  // A rule picked while the date was empty was worded around today.
  const preset = matchPreset(rule, parseLocalDate(oldDue) ? oldDue : localToday());
  if (preset === "custom" || preset === "daily" || preset === "weekdays") return rule;
  return recurrencePresets(newDue).find((item) => item.id === preset)?.rule ?? rule;
}
