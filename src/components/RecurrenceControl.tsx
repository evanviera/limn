import { useState, type Dispatch, type SetStateAction } from "react";
import type { Card, RecurrenceRule, RecurrenceUnit } from "../types";
import {
  WEEKDAY_ORDER, localToday, matchPreset, parseLocalDate, recurrencePresets, recurrenceValidation, ruleWeekdays,
  upcomingDates, weekdayDate, weekdayOf
} from "../lib/recurrence.js";

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const UNIT_LABELS: Record<RecurrenceUnit, string> = { day: "day(s)", week: "week(s)", month: "month(s)", year: "year(s)" };

// Repeat settings in the card editor: one-click presets worded around the due
// date, plus a Custom panel for intervals, weekdays, an end date and whether
// the next one counts from the schedule or from when the card is finished.
export function RecurrenceControl({ draft, setDraft }: { draft: Card; setDraft: Dispatch<SetStateAction<Card>> }) {
  const rule = draft.recurrence;
  const due = parseLocalDate(draft.due) ? draft.due : "";
  const [customOpen, setCustomOpen] = useState(() => Boolean(rule && matchPreset(rule, draft.due) === "custom"));
  const presets = recurrencePresets(due);
  const mode = !rule ? "none" : customOpen ? "custom" : matchPreset(rule, draft.due);
  const error = recurrenceValidation(rule, draft.due);

  // Choosing a repeat on a card with no date starts it today, so a repeat is
  // never blocked on filling in the due date first.
  function apply(next: RecurrenceRule | undefined) {
    setDraft((current) => {
      if (!next) return { ...current, recurrence: undefined, recurrenceNextId: undefined };
      return { ...current, recurrence: next, due: parseLocalDate(current.due) ? current.due : localToday() };
    });
  }

  function chooseMode(value: string) {
    if (value === "none") {
      setCustomOpen(false);
      apply(undefined);
      return;
    }
    if (value === "custom") {
      setCustomOpen(true);
      apply(rule ?? { interval: 1, unit: "week", weekdays: [weekdayOf(due || localToday())] });
      return;
    }
    setCustomOpen(false);
    apply(presets.find((preset) => preset.id === value)?.rule);
  }

  function update(patch: Partial<RecurrenceRule>) {
    if (!rule) return;
    const next: RecurrenceRule = { ...rule, ...patch };
    if (next.unit !== "week") delete next.weekdays;
    else if (!next.weekdays) next.weekdays = ruleWeekdays(rule, due || localToday());
    if (next.unit === "month" || next.unit === "year") next.anchorDay = next.anchorDay ?? parseLocalDate(due || localToday())!.day;
    else delete next.anchorDay;
    for (const key of Object.keys(next) as Array<keyof RecurrenceRule>) if (next[key] === undefined) delete next[key];
    apply(next);
  }

  function toggleDay(day: number) {
    if (!rule) return;
    const current = ruleWeekdays(rule, due);
    const next = current.includes(day) ? current.filter((item) => item !== day) : [...current, day];
    update({ weekdays: next });
  }

  const preview = rule && !error ? upcomingDates(draft.due, rule, 3) : [];

  return (
    <div className="recurrence-control" data-testid="recurrence-control">
      <label className="side-field side-field-select">
        <span>Repeat</span>
        <select data-testid="recurrence-mode" value={mode} onChange={(event) => chooseMode(event.target.value)}>
          <option value="none">Doesn’t repeat</option>
          {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
          <option value="custom">Custom…</option>
        </select>
      </label>
      {rule && mode === "custom" && (
        <div className="recurrence-custom" data-testid="recurrence-custom">
          <div className="recurrence-row">
            <span>Every</span>
            <input
              aria-label="Repeat interval"
              data-testid="recurrence-interval"
              min="1"
              step="1"
              type="number"
              value={Number.isNaN(rule.interval) ? "" : rule.interval}
              onChange={(event) => update({ interval: event.target.valueAsNumber })}
            />
            <select
              aria-label="Repeat unit"
              data-testid="recurrence-unit"
              value={rule.unit}
              onChange={(event) => update({ unit: event.target.value as RecurrenceUnit })}
            >
              {(Object.keys(UNIT_LABELS) as RecurrenceUnit[]).map((unit) => <option key={unit} value={unit}>{UNIT_LABELS[unit]}</option>)}
            </select>
          </div>
          {rule.unit === "week" && (
            <div className="recurrence-row">
              <span>On</span>
              <div className="recurrence-weekdays" role="group" aria-label="Repeat on">
                {WEEKDAY_ORDER.map((day) => {
                  const on = ruleWeekdays(rule, due).includes(day);
                  return (
                    <button
                      key={day}
                      aria-label={DAY_NAMES[day]}
                      aria-pressed={on}
                      className={on ? "on" : ""}
                      data-testid={`recurrence-day-${day}`}
                      type="button"
                      onClick={() => toggleDay(day)}
                    >
                      {DAY_LETTERS[day]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="recurrence-row">
            <span>Ends</span>
            <select
              aria-label="Repeat ends"
              data-testid="recurrence-ends"
              value={rule.until ? "date" : "never"}
              onChange={(event) => update({ until: event.target.value === "date" ? upcomingDates(draft.due, { ...rule, until: undefined }, 4).pop() ?? draft.due : undefined })}
            >
              <option value="never">Never</option>
              <option value="date">On a date</option>
            </select>
            {rule.until !== undefined && (
              <input
                aria-label="Repeat end date"
                data-testid="recurrence-until"
                type="date"
                value={rule.until}
                onChange={(event) => update({ until: event.target.value })}
              />
            )}
          </div>
          <div className="recurrence-row recurrence-from" role="radiogroup" aria-label="Next one is due">
            <span>Next one</span>
            <div className="recurrence-from-options">
            <label>
              <input type="radio" name={`recurrence-from-${draft.id}`} checked={rule.from !== "done"} data-testid="recurrence-from-schedule" onChange={() => update({ from: undefined })} />
              On schedule
            </label>
            <label>
              <input type="radio" name={`recurrence-from-${draft.id}`} checked={rule.from === "done"} data-testid="recurrence-from-done" onChange={() => update({ from: "done" })} />
              After I finish
            </label>
            </div>
          </div>
        </div>
      )}
      {rule && !error && (
        <p className="recurrence-help" data-testid="recurrence-preview">
          {preview.length > 0
            ? <>Next: <strong>{preview.map(weekdayDate).join(" · ")}</strong>{rule.from === "done" ? " (if finished on time)" : ""}. </>
            : <>This is the last one. </>}
          The next card appears when you finish this one.
        </p>
      )}
      {error && <p className="field-error" data-testid="recurrence-error" role="alert">{error}</p>}
    </div>
  );
}
