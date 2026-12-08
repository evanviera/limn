import type { RecurrenceRule } from "../types";
import { addDays, localToday, parseLocalDate, recurrenceSummary, weekdayDate, weekdayOf } from "./recurrence.js";

// Quick dates: a due date and/or repeat typed at the end of a new card's
// title, e.g. "Pay rent every month on the 1st", "Send cut tomorrow",
// "Team sync every Tuesday", "Renew domain Mar 14". Only phrases at the end
// of the title count, so words inside a title are left alone.

export interface QuickDateResult {
  title: string;
  due?: string;
  rule?: RecurrenceRule;
}

const DAYS: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6
};
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
};
const UNIT: Record<string, RecurrenceRule["unit"]> = { day: "day", days: "day", week: "week", weeks: "week", month: "month", months: "month", year: "year", years: "year" };
const FULL_DAY = "(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?";
const ANY_DAY = "(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?";
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const ORD = "(\\d{1,2})(?:st|nd|rd|th)?";

function iso(year: number, month: number, day: number): string | null {
  const value = `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
  return parseLocalDate(value) ? value : null;
}

function nextWeekday(today: string, day: number, allowToday: boolean): string {
  let offset = (day - weekdayOf(today) + 7) % 7;
  if (offset === 0 && !allowToday) offset = 7;
  return addDays(today, offset);
}

function nextDayOfMonth(today: string, day: number): string {
  const parsed = parseLocalDate(today)!;
  for (let step = 0; step < 14; step += 1) {
    const month = parsed.month - 1 + step;
    const year = parsed.year + Math.floor(month / 12);
    const m = (month % 12) + 1;
    const last = new Date(year, m, 0).getDate();
    const candidate = iso(year, m, Math.min(day, last))!;
    if (candidate >= today) return candidate;
  }
  return today;
}

function nextMonthDay(today: string, month: number, day: number): string | null {
  const year = parseLocalDate(today)!.year;
  const thisYear = iso(year, month, day);
  if (!thisYear) return iso(year + 1, month, day);
  return thisYear >= today ? thisYear : iso(year + 1, month, day);
}

function weekdayList(text: string): number[] {
  return [...new Set(text.split(/\s*(?:,|and|&)\s*/).map((part) => DAYS[part.replace(/s$/, "")] ?? DAYS[part]).filter((day) => day !== undefined))];
}

interface Phrase {
  pattern: RegExp;
  apply: (match: RegExpMatchArray, today: string) => { due?: string; rule?: RecurrenceRule } | null;
}

const REPEAT_PHRASES: Phrase[] = [
  { pattern: /\b(?:every ?day|daily)$/i, apply: () => ({ rule: { interval: 1, unit: "day" } }) },
  { pattern: /\bevery weekday$/i, apply: (_m, today) => ({ rule: { interval: 1, unit: "week", weekdays: [1, 2, 3, 4, 5] }, due: [0, 6].includes(weekdayOf(today)) ? nextWeekday(today, 1, false) : today }) },
  {
    pattern: new RegExp(`\\bevery (other )?(${ANY_DAY}(?:(?:\\s*,\\s*|\\s+and\\s+|\\s*&\\s*)${ANY_DAY})*)$`, "i"),
    apply: (match, today) => {
      const days = weekdayList(match[2].toLowerCase());
      if (days.length === 0) return null;
      const due = days.map((day) => nextWeekday(today, day, true)).sort()[0];
      return { rule: { interval: match[1] ? 2 : 1, unit: "week", weekdays: days }, due };
    }
  },
  { pattern: /\b(?:every week|weekly)$/i, apply: (_m, today) => ({ rule: { interval: 1, unit: "week", weekdays: [weekdayOf(today)] } }) },
  {
    pattern: new RegExp(`\\b(?:every month|monthly)(?: on the ${ORD})?$`, "i"),
    apply: (match, today) => {
      const day = match[1] ? Number(match[1]) : parseLocalDate(today)!.day;
      if (day < 1 || day > 31) return null;
      return { rule: { interval: 1, unit: "month", anchorDay: day }, due: nextDayOfMonth(today, day) };
    }
  },
  { pattern: /\b(?:every year|yearly|annually)$/i, apply: (_m, today) => ({ rule: { interval: 1, unit: "year", anchorDay: parseLocalDate(today)!.day } }) },
  {
    pattern: /\bevery (\d{1,3}) (days?|weeks?|months?|years?)$/i,
    apply: (match, today) => {
      const interval = Number(match[1]);
      const unit = UNIT[match[2].toLowerCase()];
      if (interval < 1) return null;
      if (unit === "week") return { rule: { interval, unit, weekdays: [weekdayOf(today)] } };
      if (unit === "month" || unit === "year") return { rule: { interval, unit, anchorDay: parseLocalDate(today)!.day } };
      return { rule: { interval, unit } };
    }
  }
];

const DATE_PHRASES: Phrase[] = [
  { pattern: /\b(?:due )?today$/i, apply: (_m, today) => ({ due: today }) },
  { pattern: /\b(?:due )?tomorrow$/i, apply: (_m, today) => ({ due: addDays(today, 1) }) },
  { pattern: /\bnext week$/i, apply: (_m, today) => ({ due: addDays(today, 7) }) },
  { pattern: /\bin (\d{1,3}) (days?|weeks?)$/i, apply: (match, today) => ({ due: addDays(today, Number(match[1]) * (match[2].toLowerCase().startsWith("week") ? 7 : 1)) }) },
  {
    pattern: new RegExp(`\\b(?:(?:due|on|by|this) ${ANY_DAY}|next ${ANY_DAY}|${FULL_DAY})$`, "i"),
    apply: (match, today) => {
      const word = (match[1] ?? match[2] ?? match[3]).toLowerCase().replace(/s$/, "");
      const day = DAYS[word] ?? DAYS[`${word}s`];
      if (day === undefined) return null;
      const next = /^next /i.test(match[0]);
      return { due: next ? nextWeekday(addDays(today, 7 - ((weekdayOf(today) + 6) % 7) - 1), day, false) : nextWeekday(today, day, true) };
    }
  },
  {
    pattern: new RegExp(`\\b(?:(?:due|on|by) )?(?:${MONTH} ${ORD}|${ORD} ${MONTH})$`, "i"),
    apply: (match, today) => {
      const month = MONTHS[(match[1] ?? match[4]).toLowerCase()];
      const day = Number(match[2] ?? match[3]);
      const due = month ? nextMonthDay(today, month, day) : null;
      return due ? { due } : null;
    }
  }
];

function stripPhrase(title: string, phrases: Phrase[], today: string): { title: string; due?: string; rule?: RecurrenceRule } | null {
  for (const phrase of phrases) {
    const match = title.match(phrase.pattern);
    if (!match || match.index === undefined) continue;
    const rest = title.slice(0, match.index).replace(/[\s,;–—-]+$/, "");
    if (!rest) continue;
    const applied = phrase.apply(match, today);
    if (applied) return { title: rest, ...applied };
  }
  return null;
}

export function parseQuickDate(input: string, today: string): QuickDateResult {
  let title = input.trim();
  let due: string | undefined;
  let rule: RecurrenceRule | undefined;
  // A date and a repeat may come in either order: "Pay rent every month on
  // the 1st", "Standup tomorrow every weekday".
  for (let pass = 0; pass < 2; pass += 1) {
    if (!rule) {
      const repeat = stripPhrase(title, REPEAT_PHRASES, today);
      if (repeat) {
        title = repeat.title;
        rule = repeat.rule;
        due = due ?? repeat.due;
        continue;
      }
    }
    if (!due) {
      const date = stripPhrase(title, DATE_PHRASES, today);
      if (date) {
        title = date.title;
        due = date.due;
        continue;
      }
    }
    break;
  }
  if (rule && !due) due = today;
  // A repeat anchored on a weekday or month day takes the explicit date's day.
  if (rule && due && rule.unit === "week" && rule.weekdays?.length === 1 && !input.match(/every (?:other )?\w*day/i)) rule = { ...rule, weekdays: [weekdayOf(due)] };
  if (rule && due && (rule.unit === "year" || (rule.unit === "month" && !/on the \d/i.test(input)))) rule = { ...rule, anchorDay: parseLocalDate(due)!.day };
  return { title, ...(due ? { due } : {}), ...(rule ? { rule } : {}) };
}

// "Due Fri, Dec 11 · Every week on Friday", shown live under the title field.
export function quickDateHint(input: string): string | null {
  const today = localToday();
  const parsed = parseQuickDate(input, today);
  if (!parsed.due) return null;
  const parts = [`Due ${weekdayDate(parsed.due)}`];
  if (parsed.rule) parts.push(recurrenceSummary(parsed.rule, parsed.due));
  return `${parts.join(" · ")}. Title: “${parsed.title}”`;
}
