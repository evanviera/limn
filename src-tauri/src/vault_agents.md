# Limn workspace: guide for AI agents

This folder is a Limn workspace (a Trello-style task board). You can read and change it by editing files directly. Limn watches the folder and reloads within a second, so edits show up live. Follow these rules so the app keeps working and looks right.

## Layout

```
.workspace/settings.json   workspace name, categories, saved views, Slack and Atrium settings
.workspace/members.json    people who can be assigned or @mentioned
boards/<boardId>.json      one board: its name, category and lists (columns)
cards/<cardId>.md          one card: frontmatter + Markdown notes
attachments/<cardId>/      files attached to a card
```

Never touch `.workspace/conflicts/`, `.workspace/damaged/`, files containing `_conflict_`, or dotfiles. They belong to Limn's sync safety.

## Every edit

- **Bump `updatedAt`** on the file you change to the current UTC time, `2026-01-31T14:05:09.123Z` format. It is the version Limn uses to merge your edit with the user's. An edit without a new `updatedAt` can be overwritten.
- Read the file just before writing and change only what you mean to. Keep every other field and unknown field.
- New ids: `<prefix>_<base36 ms timestamp><6 random [a-z0-9]>`, e.g. `card_mbx2k9q1a7f3kd`. Prefixes: `board`, `list`, `card`, `activity`, `subtask`, `subtask-item`, `comment`, `group`, `view`, `att`. Ids are never reused or changed.
- Dates in `due` are local `YYYY-MM-DD` or `""`. Timestamps are ISO UTC as above.
- Names (boards, lists, categories) are at most 80 characters. List names are unique within a board; board names are unique within a category (case-insensitive).
- Do not create or edit `.json`/`.md` files elsewhere in the folder; other files are ignored or misread.

## Boards (`boards/<id>.json`)

Pretty-printed JSON (2 spaces, trailing newline). File name is `<id>.json`.

```json
{
  "schemaVersion": 1,
  "id": "board_mbx2k9q1a7f3kd",
  "name": "Website",
  "groupId": "group_mbx2k0aa9d1c2e",
  "order": 0,
  "lists": [
    { "id": "todo", "name": "To Do" },
    { "id": "in-progress", "name": "In Progress" },
    { "id": "done", "name": "Done", "collapsed": true }
  ],
  "createdAt": "2026-01-31T14:05:09.123Z",
  "updatedAt": "2026-01-31T14:05:09.123Z"
}
```

- New boards get the three lists above (ids `todo`, `in-progress`, `done`). New lists use `list_…` ids. Array order is the column order.
- `groupId` is optional: the category, from `settings.json` `boardGroups`. Omit it for Ungrouped.
- `order` sorts boards in the sidebar within a category (ascending; all `0` = creation order). To place a board, use a number between its neighbours' or the max + 1000.
- `collapsed: true` shows a list as a narrow rail; omit it otherwise.
- Delete a list: remove it from `lists` and archive its cards (see Archive). Delete a board: delete the board file and all its card files (and their attachment folders). Confirm with the user before deleting.

## Cards (`cards/<id>.md`)

File name is `<id>.md`. Exact format: a `---` line, one `key: value` per line in this order, a `---` line, then the notes. Every value fits on one line: strings are JSON strings (`"…"`, escape `\n` and `"`), numbers and booleans are bare, arrays and objects are single-line JSON. Optional keys are left out entirely when unused.

```
---
id: "card_mbx2k9q1a7f3kd"
title: "Write launch post"
boardId: "board_mbx2k9q1a7f3kd"
listId: "todo"
assignees: ["evan"]
labels: ["Marketing"]
due: "2026-02-14"
order: 2000
completed: false
archived: false
createdAt: "2026-01-31T14:05:09.123Z"
updatedAt: "2026-01-31T14:05:09.123Z"
activity: [{"id":"activity_mbx2k9q1b2c3d4","type":"created","message":"Created card","createdAt":"2026-01-31T14:05:09.123Z"}]
subtasks: [{"id":"subtask_mbx2k9q1c3d4e5","title":"Draft","completed":true,"url":"","items":[]},{"id":"subtask_mbx2k9q1d4e5f6","title":"Review","completed":false,"url":"","items":[{"id":"subtask-item_mbx2k9q1e5f6g7","text":"Check links","url":""}]}]
attachments: []
comments: []
---
Notes in Markdown. Limn renders **bold**, *italic*, [links](https://example.com) and bare URLs.
```

Optional keys, in their place in the order: `recurrence` after `due`, then `recurrenceNextId`, `recurrenceSourceId`; `archivedAt` after `archived`.

- `boardId`/`listId` must name an existing board and one of its lists.
- `assignees` are member ids from `members.json`. `labels` are free text; reuse existing label spellings.
- **Steps** (`subtasks`) are the card's checklist; each needs `id`, `title`, `completed`, `url` (`""` if none) and `items` (a plain sub-list of `{id, text, url}`, usually `[]`). Don't save steps with an empty title.
- **Order within a list**: cards sort by `order` ascending; ties (including all `0`) sort by due date, completed cards last. If every card in the list has `order: 0`, give a new card `0`; otherwise use the list's max + 1000 to append, or a value between two neighbours to insert.
- **Activity** is the card's history, newest first. Prepend one event per meaningful change: `{"id":"activity_…","type":T,"message":M,"createdAt":<now>}`. Types and the app's messages: `created` "Created card", `completed` "Marked complete", `updated` "Marked incomplete", `moved` "Moved from To Do to Done" (or "Moved from Board / List to Board / List"), `assigned` "Assigned to Ada, Bo", `archived` "Archived card", `restored` "Restored to Board / List". Plain edits to title, notes, labels or steps need no event.
- **Comments**: append `{"id":"comment_…","authorId":<member id>,"authorName":<member name>,"body":"…","createdAt":<now>}`. `@name` mentions a member (`@ada` matches id, first name or full name without spaces). Add `editedAt` only when editing an existing comment. Don't post as a person without being asked; if needed, sign the body instead.

## Common tasks

- **Create a card**: new id, file `cards/<id>.md`, `assignees`/`labels`/`subtasks`/`attachments`/`comments` as `[]`, `due: ""` if none, `completed`/`archived` false, `createdAt` = `updatedAt` = now, one `created` activity event.
- **Mark done**: `completed: true` plus a `completed` event. Completion is a checkbox; it does not move the card. Move it to a "Done" list too only if that is how the board is used. Undo: `completed: false` plus an `updated` "Marked incomplete" event.
- **Repeat** (`recurrence`): needs a `due` date. Keys: `interval` (whole number ≥ 1) and `unit` (`day`, `week`, `month`, `year`). Optional: `weekdays` (week only; days it may land on, `0` Sunday … `6` Saturday, e.g. `[1,3,5]`), `anchorDay` (month/year; the day of the month, set it to the due date's day), `until` (`"YYYY-MM-DD"`, last allowed date), `from: "done"` (next one counts from the day it's finished instead of the due date). Examples: every weekday `{"interval":1,"unit":"week","weekdays":[1,2,3,4,5]}`; every month on the 1st `{"interval":1,"unit":"month","anchorDay":1}`. Only the open (not completed) card of a series should be edited; completed ones are history. When completing a repeating card, also set `recurrenceNextId` to a new `card_…` id; Limn creates the next occurrence with that id. Don't create it yourself. **Skip** one: move the open card's `due` to the next scheduled date and add an `updated` "Skipped <date>" event. **Stop repeating**: remove `recurrence` (and `recurrenceNextId`) from the open card.
- **Move**: change `listId` (and `boardId` across boards), set `order` for the new spot, add a `moved` event.
- **Archive** (Limn's normal "delete"): `archived: true`, `archivedAt: <now>`, an `archived` event. Restore: `archived: false`, remove `archivedAt`, a `restored` event, and a list that still exists. Permanent delete: remove the card file and `attachments/<id>/`, only when asked.
- **Attach a file**: copy it to `attachments/<cardId>/<attachmentId>-<name with characters outside A-Za-z0-9._- replaced by _>`, append `{"id":<attachmentId>,"name":<original name>,"storedName":<that file name>,"size":<bytes>,"addedAt":<now>}`, and add an `updated` "Attached <name>" event.

## Workspace files

`settings.json` and `members.json` are pretty-printed JSON with their own `updatedAt`; bump it when you change them.

- Categories: `boardGroups`: `[{"id":"group_…","name":"Clients","createdAt":…,"updatedAt":…}]`. Array order is sidebar order. Deleting a category moves its boards to Ungrouped (remove their `groupId`).
- Members: `members`: `[{"id":"ada","name":"Ada Lovelace","color":"#2563eb","slackHandle":"U012AB3CD"}]`. The id is the lowercased name with non-alphanumerics as `-`. Colors cycle through `#2563eb #0f766e #b45309 #be123c #7c3aed #4d7c0f`. `slackHandle` and `email` are optional (`"email":"ada@example.com"` matches the member to their Atrium sign-in).
- Leave `slackWebhookUrl`, saved views and `schemaVersion` alone unless asked.

When unsure, create one item in the Limn app and copy its shape.
