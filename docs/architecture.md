# Architecture & code organization

Limn is a Tauri + React (TypeScript) desktop app. This document maps the codebase
and records the conventions that keep files focused. **Read the "Keeping files
focused" section before adding code to an existing large file.**

## Frontend (`src/`)

| Path | Responsibility |
| --- | --- |
| `main.tsx` | Entry point. Mounts `<App>` and imports the stylesheet. |
| `App.tsx` | **Root component only.** App state, workspace lifecycle (including the open-workspace **tabs** — see below), IPC wiring, view routing, and the global context-menu / dialog / banner plumbing. It should host the `App` component and a couple of module-level helpers — nothing else. |
| `components/` | Presentational & interactive React components, each fully driven by props. |
| `lib/` | Pure logic, formatting, and hooks (no component JSX). |
| `storage.ts` | Workspace persistence + serialization: IPC wrappers, model factories, and card/workspace parse/serialize. |
| `ipc.ts`, `types.ts`, `updater.ts`, `testHarness.ts` | IPC shim, shared types, updater client, and the E2E test harness bridge. |

### `src/components/`

- `icons.tsx` — `Icon`, `Spinner`, `LinkIcon`, and the `IconName` union.
- `contextMenu.tsx` — `ContextMenu` component, its item/state types, and the
  text-input context-menu helpers (`isEditableTextControl`, `textControlContextItems`, …).
- `dialogs.tsx` — `EmptyState`, `TextDialog`, `ConfirmDialog` and their state types.
- `RichNoteText.tsx` — renders card note text (inline links / bold / italic).
- `BoardView.tsx` — shared board controls, list rails, card rendering and context menus. Used standalone and embedded in Overview; pointer interactions live in `useBoardInteraction`.
- `TaskCard.tsx`, `TaskCardChecklist.tsx` — board previews show all unfinished steps by default, with completed steps folded below. The device-local Compact steps option defaults previews to one step plus “+ more steps”; changing it resets per-card preview overrides. Title clicks open the full card; chevrons expand or collapse the preview. Preview state never changes workspace files.
- `DueReminder.tsx` — the live personal due count and Filter shortcut in board and Overview headers; separate from diagnostics banners.
- `OverviewView.tsx` — all boards stacked in sidebar order with category and board folds stored per workspace on this device. Embeds the full `BoardView` so card/list authoring and dragging behave the same in both views; shares board-qualified card drop targets across the stack.
- `BoardNameDialog.tsx` — create/rename board dialog with category selection on creation and category-local name validation.
- `MoveCardDialog.tsx` — the card context menu’s cross-board location chooser, with board/list selection and validation.
- `CardAttachments.tsx` — the card editor's attachments section (list / add / open / remove), fully prop-driven.
- `RecurrenceControl.tsx` — the compact, progressively disclosed interval editor beside card due-date controls.
- `AttachmentImagePreview.tsx` — the inline image thumbnail shown for image attachments (loads bytes via `useAttachmentObjectUrl`).
- `AttachmentLightbox.tsx` — the full-screen image viewer opened by clicking an image attachment; arrow keys / chevrons flip through the card's image attachments.
- `CardComments.tsx` — the card editor's discussion section: threaded comments, composer, @mention highlighting, and the "who are you?" identity prompt, fully prop-driven.
- `FilterView.tsx` — the cross-board Filter view: free-text box, facet controls (board / assignee / label / due / status / archive / sort), preset + saved-view chips, due reminder entry point, calendar export, and the results list. Filter state is local; the engine lives in `lib/filter.ts`.
- `ArchiveView.tsx` — the workspace-wide archive browser plus restore-location dialog. It searches/sorts archived cards, restores to a surviving original list in one click, asks for a new board/list when the original list was deleted, and exposes permanent deletion through the shared context menu and a confirmed Empty archive action.
- `ConflictReview.tsx` — the in-app conflict review surface: a prop-driven modal
  (reachable from the persistent conflict banner) that lists preserved conflict
  copies, compares each against the current on-disk entity field by field, and
  offers keep-mine / use-merged / keep-current (discard) resolutions. Pure UI; the
  enumerating/parsing/merging lives in `lib/conflicts.ts` and the IO in `App.tsx`.
- `useWorkspaceFolders.tsx` — every way into a workspace looks at the folder first (`check_folder`): one that isn't set up gets `SetupSheet.tsx` and nothing is written until someone presses Set up; a missing one is never made again. Also the recent workspaces (`RecentList.tsx`, localStorage `limn:recent`), shown on the welcome screen, in File › Open Recent and in the Workspaces sheet (`SwitchSheet.tsx`, the same file as in Locus: click the workspace's name at the top left to switch or rename). Renaming the active workspace is a settings save; any other goes through `lib/renameWorkspace.ts`. `SetupSheet.tsx`, `RecentList.tsx`, `lib/folders.ts` and `src-tauri/src/folders.rs` are the same files in the Locus and Cerno repos; change them together. Limn's commands are in `src-tauri/src/setup.rs`.
- `WorkspaceTabs.tsx` — the strip of open-workspace tabs across the top of the
  window. Purely presentational (prop-driven): it renders one tab per open
  workspace, a close (×) button per tab, and a + button to open another. All
  state, loading, and persistence live in `App.tsx`.
- `MembersView.tsx`, `SettingsView.tsx`, `CardEditor.tsx`, `WindowsTitlebar.tsx` — the remaining views.

### Multiple workspaces (tabs)

The user can have several workspaces open at once, shown as tabs. Only the
**active** workspace (`workspacePath`) is loaded into App state at a time;
`openWorkspaces` holds the list of open tabs (`{ path, name }`). Switching a tab
tears down the current file watcher and reloads the target from disk (so a
background tab picks up external edits when re-activated). `openWorkspace` adds
or focuses a tab, `switchWorkspace` re-loads an existing tab, and
`closeWorkspace` drops a tab (falling back to a neighbour, or the welcome screen
when the last one closes). The open list + active path persist via the
`save_open_workspaces` / `get_open_workspaces` commands (stored in
`last-workspace.json`, which migrates forward from the old single-`path` shape).

### `src/lib/`

- `constants.ts` — shared constants and small shared types (`memberColors`, `MAX_NAME_LENGTH`, `ThemeMode`, `SlackNotificationKey`, …).
- `format.ts` — formatting/util helpers (`countLabel`, `initials`, `slackTag`, `compareCardsByDueDate`, `upsertById`, `readStoredThemeMode`, …).
- `identity.ts` — the device-local "active member" (who *you* are for comment attribution). Stored in `localStorage` keyed by workspace path, **never** in the synced workspace files, so each person on a shared folder keeps their own identity.
- `slack.ts` — pure Slack message helpers: mrkdwn escaping, the "Open in Limn" link (`https://limn.forme.md/open/card/<id>`, a limn-website page that forwards to `limn://card/<id>`), comment-mention detection, and the test message.
- `atrium.ts` + `useAtriumPairing.ts` — Forme pairing with Atrium ([forme-pairing.md](forme-pairing.md)): Limn's card in the shared `Forme/` folder (open workspaces, who you are, which are linked to an Atrium channel) and the notes Limn leaves for Atrium on card updates. Atrium posts them as you. Settings UI: `components/AtriumSettings.tsx`; Rust: `src-tauri/src/pairing.rs`.
- `cernoNotes.ts` + `useCernoNotes.ts` — Forme pairing with Cerno, the review app: every few seconds Limn looks for notes Cerno left on this computer, and makes a card from each (first list of the chosen board, the frame attached, a web link to the shot), then clears the note. A note for a workspace that isn't open waits. The card's id comes from the note's name, so it's never made twice.
- `mentions.ts` — pure @mention matching (`matchMention`, `MENTION_SPLIT_PATTERN`, `mentionToken`) used to highlight member references in comments.
- `filter.ts` — the pure card-filter engine: `filterCards`, `collectLabels`, `filterIsActive`, `matchesDue`, the `EMPTY_FILTER` default, and the built-in `FILTER_PRESETS`. Drives `FilterView`; saved views persist in `WorkspaceSettings.savedViews`.
- `boardNames.ts` — category-local board name checks, relocation collision checks, and qualified display names for cross-board views.
- `cardMove.ts` — chooses the default destination list for a cross-board move by matching the source list name, falling back to the first destination list.
- `useCardBoardMoves.ts` — cross-board card move persistence, activity, duplicate-submit prevention, and chooser/drag-target state.
- `useBoardInteraction.ts` — shared mouse/pen card and list dragging, previews, insertion feedback, and synchronized device-local display controls. List drop targets include both board and list IDs; Overview can drop into an exact position on another board.
- `useBoardListActions.ts` — board-scoped card creation and list add/rename/collapse/reorder/archive/delete actions, extracted from App. Each action names its board rather than relying on the selected board.
- `boardWriteBarrier.ts` — keeps workspace refreshes from overwriting optimistic board edits with stale disk snapshots; waits for pending board saves and retries reads overtaken by a write.
- `boardFiles.ts` — resolves duplicate board IDs on full and progressive loads, preferring the canonical writable filename and reporting preserved copies without displaying duplicate boards.
- `boardViewProps.ts` — binds the shared board and list callbacks to a specific board for both standalone and embedded `BoardView` instances.
- `archive.ts` — pure archive projections: legacy-aware archive timestamps/reasons, location availability, sorting, and relative-date labels for `ArchiveView`.
- `useEmptyArchive.ts` — confirmed workspace-wide archive deletion in bounded batches, with progress, version-checked deletes, and partial-failure reporting. Search filters do not limit the captured deletion scope.
- `noteFormat.ts` — note markdown parse/serialize + contenteditable DOM helpers.
- `updateMessages.ts` — updater banner/settings message builders and `UpdateStatus`.
- `useModalKeys.ts` — modal focus-trap / Escape hook and the modal stack.
- `useAttachmentObjectUrl.ts` — loads an image attachment's bytes into an object URL (with cleanup), shared by the thumbnail and the lightbox.
- `viewPreferences.ts` — device-local persistence for board display modes, collapsed board categories, and the card-editor column width.
- Overview folds use separate keys in `viewPreferences.ts` so they stay independent of the sidebar's category folds.
- `attachments.ts` — image-extension detection helpers (`isImageAttachment`, `latestImageAttachment`, `attachmentFileExtension`).
- `recurrence.ts` — pure local-calendar recurrence validation/date math and successor-card construction. Monthly rules retain an anchor day so a clamped February occurrence can return to the intended day in March.
- `merge.ts` — the reusable, typed **three-way merge engine** (base/ours/theirs). Field-level policies (`threeWayScalar`, `threeWayStringSet`, `threeWayListById`) compose into per-entity mergers (`mergeCard`, `mergeBoard`, `mergeSettings`, `mergeMembers`). Structured data (labels, assignees, comments, activity, subtasks, board lists, groups, saved views, members) merges automatically; only free text both sides rewrote (a card's title/body, a board's name) is a hard conflict. Pure, no IO.
- `mergeWrite.ts` — the generic, IO-injected conflict-write orchestrator (`resolveConflictWrite`): optimistic compare-and-swap → three-way merge → bounded retry, falling back to a preserved conflict copy for hard conflicts and restoring on a remote delete. Returns a `SaveOutcome` (`written` / `merged` / `conflict` / `restored`).
- `conflicts.ts` — pure logic for the in-app conflict review. Turns raw conflict artifacts (from the `list_conflicts` command) into typed, reviewable `ReviewConflict`s: classifies each by its `_conflict_` file name, parses it, pairs it with the current on-disk entity, builds a field-by-field comparison, and proposes a lossless auto-merge via the `merge.ts` engine (disk text wins; both sides' structured data unions). No IO — the caller writes resolutions back through the normal conflict-aware save path.

## Styles (`src/styles.css` → `src/styles/`)

`src/styles.css` is a thin `@import` **barrel** — it only lists the partials in
cascade order. Never add rules to it. Rules live in `src/styles/`:

`tokens.css` (design tokens) → `base.css` (element resets, buttons, inputs) →
`shell.css` (titlebar, sidebar, header) → `board.css` → `task-card.css` → `overview.css` → `filter.css` → `archive.css`
(cross-board filter) → `feedback.css` (banners/empty states) → `settings.css` →
`dialogs.css` → `conflicts.css` (conflict review surface) → `card-editor.css` →
`comments.css` (card discussion + @mentions) → `responsive.css` (media queries).

Order matters: the barrel concatenates these, so keep cascade-sensitive rules in
order and add new partials to the barrel at the right position.

## Backend (`src-tauri/src/`)

- `lib.rs` — Tauri bootstrap `run()`, the `#[tauri::command]` IPC handlers, and
  the workspace/filesystem helpers + data structs. **Loading is progressive and
  cloud-aware:** `load_workspace_meta` returns the small files (settings, members,
  board columns) plus the card count and a `cloud_storage_hint` so the UI paints
  the board shell instantly, then `load_workspace_cards` streams the card files —
  read in parallel with a per-file timeout (`read_files_parallel`) and emitting
  `workspace-load-progress` — so a cloud-synced vault of "online-only" placeholders
  hydrates concurrently instead of blocking on one slow download. `load_workspace`
  (the combined form) backs the watch-driven refresh; `read_workspace_files` backs
  the incremental refresh. The `watch_workspace` event now carries the changed
  workspace-relative `paths` so the frontend can reload just what changed. See
  [cloud-sync.md](cloud-sync.md). Attachments are copied into
  `attachments/<cardId>/` in the workspace and referenced from each card's
  frontmatter; the folder is removed only when its card is actually deleted. The
  `delete_card_file` / `delete_board_file` commands are version-checked (they take
  the expected `updatedAt`), and `list_conflicts` / `delete_conflict_file` back the
  in-app conflict review.
- `persist.rs` — the format-agnostic conflict-aware persistence primitives shared
  by every workspace write/delete: `conditional_write` (optimistic compare-and-swap
  keyed on each entity's `updatedAt`, returning disk content on a version mismatch
  so the frontend can three-way-merge), `conditional_delete` (the same CAS for
  deletes — refuses and preserves the disk copy when the version has moved on),
  `write_conflict_copy`, and the conflict-artifact enumeration/removal
  (`list_conflicts` / `delete_conflict`). Card write-conflict copies land beside the
  card in `cards/`; delete-conflict copies and all other entities in
  `.workspace/conflicts/`.
- `card_repair.rs` — lossless auto-repair for card files cut off on this computer
  (typically by a sync client). Every intact card read or written is snapshotted
  to the app data folder (`card-snapshots/`, never synced). On load, a card with
  unclosed frontmatter is restored only when it is a byte-for-byte prefix of its
  snapshot that already includes the full `updatedAt` line — proof it is the same
  version — with the damaged original kept in `.workspace/damaged/`. Anything it
  can't prove is left untouched and reported.
- `agents_file.rs` + `vault_agents.md` — the `AGENTS.md` guide written into every workspace on open (plus a `CLAUDE.md` pointer when missing) so AI agents can edit the vault files safely. Limn owns only the marked section, refreshes it when a newer app version opens the vault, never downgrades it, and writes only when the content changes. Keep `vault_agents.md` in step with the card/board format; `tests/storage.test.mjs` checks its examples round-trip.
- `menu.rs` — the native application menu (`build_app_menu` + `item`).
- `tests.rs` — `#[cfg(test)]` integration tests (workspace round-trips, Slack posts).

## End-to-end tests (`tests/e2e/`)

- `harness.ts` — shared Playwright page helpers.
- Feature specs: `board.spec.ts`, `board-cards.spec.ts`, `overview.spec.ts`, `archive.spec.ts`, `card-editor.spec.ts`, `notes.spec.ts`,
  `discussion.spec.ts`, `filter.spec.ts`, `integrations.spec.ts` (Slack +
  updater), `conflicts.spec.ts` (conflict review + version-checked deletes), plus
  `qa-sweep.spec.ts`.

## Keeping files focused

Files grow silently; splitting them later is tedious, so split **before** a file
gets unwieldy:

- **Soft cap ≈ 600 lines** for a source file; a single genuinely-cohesive
  component/module may reach ≈ 900. When a file approaches that, split it before
  adding more.
- `App.tsx` stays the orchestration root. New UI → `src/components/`; new pure
  logic or hooks → `src/lib/`. Sub-components should take everything via props so
  they move out mechanically.
- **CSS:** add rules to the matching `src/styles/*.css` partial, or create a new
  partial and wire it into the `styles.css` barrel in cascade order.
- **Rust:** keep `lib.rs` for `run()` + commands; give any new cohesive subsystem
  (like the menu) its own module; keep tests in `tests.rs`.
- **E2E:** add a test to the matching feature spec, or create a new `*.spec.ts`.
  Do not rebuild a monolithic `smoke.spec.ts`.
- **`storage.ts` is intentionally one module** — its factory and parsing halves
  call each other, so a naive split creates an import cycle. If it must grow,
  first extract the shared low-level helpers (id/timestamp generation) into their
  own module so the two halves depend on that instead of each other.

Prefer **mechanical extraction** (move a self-contained function/component to a
new file and import it back) over restructuring logic — it's the safe way to
shed lines without changing behavior.

## Verifying changes

Run the checks relevant to what you touched (all four before a release):

```sh
npm run build:web        # tsc typecheck + vite production build
npm run test:storage     # storage/serialization unit tests (Node)
(cd src-tauri && cargo test)   # Rust command + integration tests
npx playwright test      # end-to-end smoke suite
```
