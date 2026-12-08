import type { MutableRefObject } from "react";
import type { Card, RecurrenceRule } from "../types";
import type { SaveOutcome } from "../storage";
import type { ArchiveToastState } from "../components/ArchiveView";
import { addActivity, createCard, timestamp } from "./workspaceFactory.js";
import { nextOrderForList } from "./ordering.js";
import { retargetRecurrence, skippedDueDate, weekdayDate } from "./recurrence.js";

interface RepeatingActionOptions {
  cards: MutableRefObject<Card[]>;
  persistCard: (next: Card, previous?: Card) => Promise<SaveOutcome | null>;
  archiveCard: (card: Card, showFeedback?: boolean) => Promise<void>;
  setToast: (toast: ArchiveToastState | null) => void;
  setError: (message: string) => void;
  onCreatedCard: (card: Card) => void;
}

// Series-level actions for repeating cards: skip the next date, stop
// repeating, stop and archive, and start a new repeating card. Each works on
// the open occurrence (the card that carries the rule) and offers Undo.
export function useRepeatingActions(options: RepeatingActionOptions) {
  const live = (card: Card) => options.cards.current.find((item) => item.id === card.id) ?? card;

  async function write(next: Card, previous: Card): Promise<boolean> {
    const outcome = await options.persistCard(next, previous);
    return Boolean(outcome && outcome.status !== "conflict");
  }

  async function skip(card: Card) {
    const current = live(card);
    const due = skippedDueDate(current);
    if (!due) {
      options.setError("This is the last date in the series, so there is nothing to skip to.");
      return;
    }
    const next = addActivity({ ...current, due, updatedAt: timestamp() }, "updated", `Skipped ${weekdayDate(current.due)}`);
    if (!(await write(next, current))) return;
    options.setToast({
      message: `Skipped ${weekdayDate(current.due)}. Next is ${weekdayDate(due)}.`,
      actionLabel: "Undo",
      onAction: async () => {
        options.setToast(null);
        const latest = live(next);
        await write(addActivity({ ...latest, due: current.due, updatedAt: timestamp() }, "updated", "Undid skip"), latest);
      }
    });
  }

  async function restoreRule(card: Card, rule: RecurrenceRule) {
    const latest = live(card);
    await write(addActivity({ ...latest, recurrence: rule, updatedAt: timestamp() }, "updated", "Repeats again"), latest);
  }

  async function stop(card: Card) {
    const current = live(card);
    const rule = current.recurrence;
    if (!rule) return;
    const next = addActivity({ ...current, recurrence: undefined, recurrenceNextId: undefined, updatedAt: timestamp() }, "updated", "Stopped repeating");
    if (!(await write(next, current))) return;
    options.setToast({
      message: `“${current.title}” no longer repeats.`,
      actionLabel: "Undo",
      onAction: async () => {
        options.setToast(null);
        await restoreRule(next, rule);
      }
    });
  }

  async function stopAndArchive(card: Card) {
    const current = live(card);
    const next = addActivity({ ...current, recurrence: undefined, recurrenceNextId: undefined, updatedAt: timestamp() }, "updated", "Stopped repeating");
    if (!(await write(next, current))) return;
    await options.archiveCard(next);
  }

  // Calendar drag: change the due date. A preset repeat follows the new day.
  async function moveDue(card: Card, due: string) {
    const current = live(card);
    if (current.due === due) return;
    const next = addActivity(
      { ...current, due, recurrence: retargetRecurrence(current.recurrence, current.due, due), updatedAt: timestamp() },
      "updated",
      `Due date moved to ${weekdayDate(due)}`
    );
    await write(next, current);
  }

  async function create(input: { title: string; boardId: string; listId: string; due: string; rule?: RecurrenceRule }) {
    const listCards = options.cards.current.filter((item) => item.boardId === input.boardId && item.listId === input.listId && !item.archived);
    const card: Card = {
      ...createCard(input.boardId, input.listId, input.title),
      order: nextOrderForList(listCards),
      due: input.due,
      ...(input.rule ? { recurrence: input.rule } : {})
    };
    const outcome = await options.persistCard(card);
    if (outcome && outcome.status !== "conflict") options.onCreatedCard(card);
  }

  return { skip, stop, stopAndArchive, moveDue, create };
}

export type RepeatingActions = ReturnType<typeof useRepeatingActions>;
